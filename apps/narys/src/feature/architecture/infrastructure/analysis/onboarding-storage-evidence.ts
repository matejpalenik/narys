import ts from 'typescript';
import { posix } from 'node:path';
import { z } from 'zod';
import type { OnboardingHandoff, OnboardingLocator, RouteEntry } from './onboarding-evidence';
import type { OnboardingProgram, SourceCall, SourceFrame, SourceValue } from './onboarding-program';

interface StorageBinding {
  readonly table: ts.Declaration;
  readonly label: string;
  readonly declaration: ts.CallExpression;
  readonly database: ts.ClassDeclaration;
  readonly pathKey: string;
  readonly connection: ts.CallExpression;
  readonly driver: ts.CallExpression;
  readonly columns: ts.ObjectLiteralExpression;
}

interface TransactionSite {
  readonly path: readonly SourceCall[];
  readonly call: SourceCall;
  readonly callback: ts.ArrowFunction | ts.FunctionExpression;
  readonly transaction: ts.ParameterDeclaration;
  readonly handle: Omit<StorageBinding, 'table' | 'label' | 'declaration' | 'columns'>;
}

interface QueuedWrite {
  readonly route: RouteEntry;
  readonly storage: StorageBinding;
  readonly statement: ts.CallExpression;
  readonly site: TransactionSite;
  readonly guard: ts.Expression;
  readonly branch: ts.Expression;
  readonly revision: ts.Expression;
  readonly due: ts.Expression;
  readonly workspaceValue: ts.Declaration;
}

interface DeliveryReceipt {
  readonly storage: StorageBinding;
  readonly insert: ts.CallExpression;
  readonly handoffs: readonly OnboardingHandoff[];
}

export interface SqliteTableDetail {
  readonly kind: 'column' | 'constraint' | 'index';
  readonly name: string;
  readonly anchor: OnboardingLocator;
}

type Locator = (node: ts.Node, end?: number) => OnboardingLocator;

const scriptManifest = z.object({ scripts: z.record(z.string(), z.string()) });

function propertyCall(
  node: ts.CallExpression,
  name: string,
): ts.PropertyAccessExpression | undefined {
  return ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === name
    ? node.expression
    : undefined;
}

function leaf(
  node: ts.Expression | undefined,
  names: readonly string[],
): ts.Expression | undefined {
  let target = node;
  for (const name of names.toReversed()) {
    if (!target || !ts.isPropertyAccessExpression(target) || target.name.text !== name)
      return undefined;
    target = target.expression;
  }
  return target;
}

/** Matches a mounted invocation to the Drizzle transaction and its concrete writer or worker. */
export class OnboardingStorageEvidence {
  constructor(
    private readonly program: OnboardingProgram,
    private readonly locate: Locator,
  ) {}

  /** Reads the shape of the exact table bound by an already checked write or claim. */
  tableDetails(anchor: OnboardingLocator): readonly SqliteTableDetail[] {
    const file = this.program.files.find(
      (candidate) => this.program.path(candidate) === anchor.path,
    );
    if (!file) return [];
    const core = 'drizzle-orm/sqlite-core';
    const table = this.program.nodes(file, ts.isCallExpression).find((call) => {
      const [name] = call.arguments;
      return (
        name &&
        this.program.imported(call.expression, core, 'sqliteTable') &&
        this.locate(call, name.end).startByte === anchor.startByte
      );
    });
    const columns = table?.arguments[1];
    if (
      !columns ||
      !ts.isObjectLiteralExpression(columns) ||
      columns.properties.some(ts.isSpreadAssignment)
    )
      return [];
    const details: SqliteTableDetail[] = [];
    const checkedColumns = new Set<string>();
    for (const column of columns.properties) {
      if (!ts.isPropertyAssignment(column) || !ts.isIdentifier(column.name)) continue;
      const name = column.name.text;
      if (this.program.property(columns, name) !== column.initializer) continue;
      const constraints: { readonly title: string; readonly call: ts.CallExpression }[] = [];
      let builder = column.initializer;
      while (ts.isCallExpression(builder) && ts.isPropertyAccessExpression(builder.expression)) {
        const method = builder.expression.name.text;
        if (method === 'primaryKey' || method === 'unique' || method === 'notNull') {
          const label =
            method === 'primaryKey' ? 'Primary key' : method === 'unique' ? 'Unique' : 'Not null';
          constraints.push({ title: label, call: builder });
        }
        builder = builder.expression.expression;
      }
      if (
        !ts.isCallExpression(builder) ||
        !['integer', 'text', 'real', 'blob', 'numeric'].some(
          (type) =>
            ts.isCallExpression(builder) && this.program.imported(builder.expression, core, type),
        )
      )
        continue;
      const [declaredName] = builder.arguments;
      const identifier =
        declaredName && ts.isStringLiteral(declaredName) ? declaredName.text : name;
      checkedColumns.add(name);
      details.push({ kind: 'column', name: identifier, anchor: this.locate(column) });
      for (const { title, call } of constraints)
        details.push({
          kind: 'constraint',
          name: `${title} on ${identifier}`,
          anchor: this.locate(call),
        });
    }
    const indexes = table?.arguments[2];
    if (!indexes || !ts.isArrowFunction(indexes) || !ts.isArrayLiteralExpression(indexes.body))
      return details;
    const binding = indexes.parameters[0];
    if (!binding || !ts.isIdentifier(binding.name)) return details;
    for (const index of indexes.body.elements) {
      if (
        !ts.isCallExpression(index) ||
        !ts.isPropertyAccessExpression(index.expression) ||
        index.expression.name.text !== 'on' ||
        !ts.isCallExpression(index.expression.expression)
      )
        continue;
      const definition = index.expression.expression;
      if (
        !['index', 'uniqueIndex'].some((kind) =>
          this.program.imported(definition.expression, core, kind),
        )
      )
        continue;
      const [name] = definition.arguments;
      if (
        !name ||
        !ts.isStringLiteral(name) ||
        !index.arguments.length ||
        !index.arguments.every(
          (column) =>
            ts.isPropertyAccessExpression(column) &&
            this.program.declaration(column.expression) === binding &&
            checkedColumns.has(column.name.text),
        )
      )
        continue;
      details.push({ kind: 'index', name: name.text, anchor: this.locate(index) });
    }
    return details;
  }

  /** Reports source-supported writes, work claims and the worker's separate GitHub credential. */
  handoffs(
    routes: readonly RouteEntry[],
    workers: readonly SourceCall[],
    backgroundEvents = false,
    migrationContext?: { readonly root: string; readonly manifest: string },
  ): readonly OnboardingHandoff[] {
    const writes = routes.flatMap((route) => this.writes(route));
    const facts: OnboardingHandoff[] = writes.map((write) => {
      const registration =
        migrationContext &&
        this.migrationRegistration(write.storage, migrationContext.root, migrationContext.manifest);
      return { ...this.writeFact(write), ...(registration && { sqliteMigration: registration }) };
    });
    const workerPaths = this.program.trace(workers);
    if (backgroundEvents) {
      const receipts = routes.flatMap((route) => this.deliveryReceipts(route));
      for (const receipt of receipts) facts.push(...receipt.handoffs);
      for (const site of this.transactions(workerPaths))
        facts.push(...this.scanHandoffs(site, receipts));
    }
    for (const site of this.transactions(workerPaths)) {
      for (const write of writes) {
        if (
          site.handle.database !== write.storage.database ||
          site.handle.pathKey !== write.storage.pathKey
        )
          continue;
        const claim = this.claims(site, write);
        const entry = site.path[0];
        const invoked = site.path.at(-2);
        if (!claim || !entry || !invoked) continue;
        const worker = {
          role: 'Worker' as const,
          label: 'Claim ' + write.storage.label,
          anchor: this.locate(claim.update, claim.update.end),
        };
        facts.push({
          kind: 'sqlite-worker',
          source: this.tableEndpoint(write.storage),
          target: worker,
          evidence: [
            this.evidence('queued-write', write.statement),
            this.evidence(
              'table-binding',
              write.storage.declaration,
              this.tablePrefix(write.storage),
            ),
            this.evidence('read-connection', site.handle.connection),
            this.evidence('write-connection', write.storage.connection),
            this.evidence('worker-entry', entry.node),
            this.evidence('worker-invocation', invoked.node),
            this.evidence('eligible-rows', claim.condition),
            this.evidence('eligible-rows', claim.clock),
            this.evidence('eligible-rows', claim.guard),
            this.evidence('queued-write', write.due),
            this.evidence('workspace-and-revision', claim.configuration),
            this.evidence('workspace-and-revision', claim.join),
            this.evidence('claim-update', claim.update),
          ],
        });
        const github = this.github(site.path, worker);
        if (github)
          facts.push({
            ...github,
            evidence: [...github.evidence, this.evidence('worker-context', claim.update)],
          });
      }
    }
    return facts;
  }

  private migrationRegistration(storage: StorageBinding, root: string, text: string) {
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      return undefined;
    }
    const manifest = scriptManifest.safeParse(value);
    if (!manifest.success) return undefined;
    const migrator = 'drizzle-orm/better-sqlite3/migrator';
    const byImportedFile = new Map<ts.SourceFile, ts.SourceFile[]>();
    const linked = new Set<ts.SourceFile>();
    for (const file of this.program.files) {
      for (const statement of file.statements) {
        if (
          !ts.isImportDeclaration(statement) ||
          !ts.isStringLiteral(statement.moduleSpecifier) ||
          statement.importClause?.isTypeOnly
        )
          continue;
        if (statement.moduleSpecifier.text === migrator) linked.add(file);
        const declaration = this.program.checker.getSymbolAtLocation(statement.moduleSpecifier)
          ?.declarations?.[0];
        if (declaration && ts.isSourceFile(declaration)) {
          const dependents = byImportedFile.get(declaration) ?? [];
          dependents.push(file);
          byImportedFile.set(declaration, dependents);
        }
      }
    }
    for (const file of linked)
      for (const dependent of byImportedFile.get(file) ?? []) linked.add(dependent);
    const prefix = root === '.' ? '' : `${root}/`;
    const files = new Set(
      Object.values(manifest.data.scripts).flatMap((script) => {
        const path = /^(?:tsx|node --import tsx) (?:\.\/)?([\w./-]+\.ts)$/.exec(script)?.[1];
        return path && path.split('/').every((part) => part && part !== '..' && part !== '.')
          ? [prefix + path]
          : [];
      }),
    );
    const found = new Map<string, NonNullable<OnboardingHandoff['sqliteMigration']>>();
    for (const body of this.program.files) {
      if (!linked.has(body) || !files.has(this.program.path(body))) continue;
      for (const path of this.program.trace(this.program.calls({ body }))) {
        const call = path.at(-1);
        const first = path[0];
        if (!call || !first || !this.program.imported(call.node.expression, migrator, 'migrate'))
          continue;
        const [database, settings] = call.node.arguments;
        if (!database || !settings || !ts.isObjectLiteralExpression(settings)) continue;
        const handle = this.handle(call.frame, database);
        if (!handle || handle.database !== storage.database || handle.pathKey !== storage.pathKey)
          continue;
        const folder = this.program.property(settings, 'migrationsFolder');
        if (
          !folder ||
          !ts.isCallExpression(folder) ||
          !this.program.imported(folder.expression, 'node:url', 'fileURLToPath')
        )
          continue;
        const [url] = folder.arguments;
        if (
          !url ||
          !ts.isNewExpression(url) ||
          url.expression.getText() !== 'URL' ||
          this.program.declaration(url.expression)
        )
          continue;
        const [relative, base] = url.arguments ?? [];
        if (
          !relative ||
          !ts.isStringLiteral(relative) ||
          !/^\.\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\/?$/.test(relative.text) ||
          base?.getText() !== 'import.meta.url'
        )
          continue;
        const directory = posix
          .join(posix.dirname(this.program.path(call.node)), relative.text)
          .replace(/\/$/, '');
        if (!directory.startsWith(prefix)) continue;
        const invocation = this.locate(call.node);
        found.set(JSON.stringify([invocation, directory]), {
          directory,
          invocation,
          command: this.locate(first.node),
        });
      }
    }
    return found.size === 1 ? found.values().next().value : undefined;
  }

  private evidence(role: string, node: ts.Node, end?: number) {
    return { role, ...this.locate(node, end) };
  }

  /** Checks the scan's persisted scope, eligibility and guarded lease independently of a queued job. */
  private scanHandoffs(
    site: TransactionSite,
    receipts: readonly DeliveryReceipt[],
  ): OnboardingHandoff[] {
    const body = site.callback.body;
    const method = site.call.frame.body;
    const invocation = site.call.frame.caller;
    if (!ts.isBlock(body) || ts.isSourceFile(method) || !invocation) return [];
    const [scope, clock] = method.parameters;
    const transactionOptions = site.call.node.arguments[1];
    if (
      !scope ||
      !clock ||
      !transactionOptions ||
      !ts.isObjectLiteralExpression(transactionOptions) ||
      this.literal(this.program.property(transactionOptions, 'behavior')) !== 'immediate'
    )
      return [];
    if (!ts.isVariableDeclaration(invocation.node.parent)) return [];
    const lease = invocation.node.parent;
    const dispatchBody = invocation.frame.body;
    const simpleGuard = (node: ts.IfStatement) => {
      const guard = node.expression;
      return (
        ts.isBinaryExpression(guard) &&
        guard.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken &&
        this.program.declaration(guard.left) === lease &&
        guard.right.getText() === 'undefined'
      );
    };
    const dispatch =
      !ts.isSourceFile(dispatchBody) &&
      dispatchBody.body &&
      this.program
        .reachableNodes(dispatchBody.body, ts.isIfStatement)
        .filter(simpleGuard)
        .flatMap(({ thenStatement }) =>
          this.program.reachableNodes(thenStatement, ts.isCallExpression),
        )
        .find(
          (call) =>
            call.arguments[0] &&
            this.program.declaration(call.arguments[0]) === lease &&
            this.program.target({ node: call, frame: invocation.frame }),
        );
    if (!dispatch) return [];
    const calls = this.program.reachableNodes(body, ts.isCallExpression);
    const guardStatements = body.statements
      .filter(ts.isIfStatement)
      .filter(
        ({ thenStatement, elseStatement }) =>
          !elseStatement &&
          ts.isReturnStatement(thenStatement) &&
          (thenStatement.expression === undefined ||
            thenStatement.expression.getText() === 'undefined'),
      );
    const scopeFilter = (expression: ts.Expression | undefined, table: StorageBinding) => {
      if (
        !expression ||
        !ts.isCallExpression(expression) ||
        !this.program.imported(expression.expression, 'drizzle-orm', 'eq')
      )
        return false;
      const [column, input] = expression.arguments;
      return (
        this.column(column, table.table) === 'workspaceId' &&
        input &&
        this.program.declaration(input) === scope
      );
    };
    for (const lookup of calls) {
      const [, from, where] =
        this.chain(lookup, ['select', 'from', 'where', 'get'], site.transaction) ?? [];
      const argument = from?.arguments[0];
      const row = lookup.parent;
      const storage = argument && this.table(argument, site.handle);
      if (
        !storage ||
        !ts.isVariableDeclaration(row) ||
        !scopeFilter(where?.arguments[0], storage) ||
        !['watermark', 'frontier', 'nextScanAt', 'leaseToken', 'leaseExpiresAt'].every((column) =>
          this.program.property(storage.columns, column),
        )
      )
        continue;
      const field = (expression: ts.Expression | undefined, name: string) => {
        const owner = leaf(expression, [name]);
        return owner && this.program.declaration(owner) === row;
      };
      const leaseGuard = guardStatements.find(({ expression }) => {
        if (
          !ts.isBinaryExpression(expression) ||
          expression.operatorToken.kind !== ts.SyntaxKind.BarBarToken ||
          !ts.isBinaryExpression(expression.left) ||
          expression.left.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken ||
          this.program.declaration(expression.left.left) !== row ||
          expression.left.right.getText() !== 'undefined'
        )
          return false;
        const conjunction = ts.isParenthesizedExpression(expression.right)
          ? expression.right.expression
          : expression.right;
        return (
          ts.isBinaryExpression(conjunction) &&
          conjunction.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
          ts.isBinaryExpression(conjunction.left) &&
          conjunction.left.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken &&
          field(conjunction.left.left, 'leaseExpiresAt') &&
          conjunction.left.right.kind === ts.SyntaxKind.NullKeyword &&
          ts.isBinaryExpression(conjunction.right) &&
          conjunction.right.operatorToken.kind === ts.SyntaxKind.GreaterThanToken &&
          field(conjunction.right.left, 'leaseExpiresAt') &&
          this.program.declaration(conjunction.right.right) === clock
        );
      });
      if (!leaseGuard) continue;
      for (const pendingRead of calls) {
        const [, pendingFrom, pendingWhere] =
          this.chain(
            pendingRead,
            ['select', 'from', 'where', 'orderBy', 'limit', 'all'],
            site.transaction,
          ) ?? [];
        const pendingTable =
          pendingFrom?.arguments[0] && this.table(pendingFrom.arguments[0], site.handle);
        const pendingRow = pendingRead.parent;
        const filters = pendingWhere?.arguments[0];
        if (
          !pendingTable ||
          pendingTable.table === storage.table ||
          !ts.isVariableDeclaration(pendingRow) ||
          !filters ||
          !ts.isCallExpression(filters) ||
          !this.program.imported(filters.expression, 'drizzle-orm', 'and') ||
          filters.arguments.length !== 2
        )
          continue;
        const [receivedScope, sequence] = filters.arguments;
        if (
          !scopeFilter(receivedScope, pendingTable) ||
          !sequence ||
          !ts.isCallExpression(sequence) ||
          !this.program.imported(sequence.expression, 'drizzle-orm', 'gt') ||
          this.column(sequence.arguments[0], pendingTable.table) !== 'sequence' ||
          !field(sequence.arguments[1], 'watermark')
        )
          continue;
        const due = guardStatements.find(({ expression }) => {
          if (
            !ts.isBinaryExpression(expression) ||
            expression.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken
          )
            return false;
          const { left, right } = expression;
          if (
            !ts.isBinaryExpression(left) ||
            left.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken ||
            !ts.isBinaryExpression(right) ||
            right.operatorToken.kind !== ts.SyntaxKind.GreaterThanToken
          )
            return false;
          const rows = leaf(left.left, ['length']);
          return (
            rows &&
            this.program.declaration(rows) === pendingRow &&
            left.right.getText() === '0' &&
            field(right.left, 'nextScanAt') &&
            this.program.declaration(right.right) === clock
          );
        });
        if (
          !due ||
          !(
            lookup.end < leaseGuard.getStart() &&
            leaseGuard.end < pendingRead.getStart() &&
            pendingRead.end < due.getStart()
          )
        )
          continue;
        const update = calls.find((node) => {
          const [table, set, filter] =
            this.chain(node, ['update', 'set', 'where', 'run'], site.transaction) ?? [];
          const changes = set?.arguments[0];
          return (
            node.getStart() > due.end &&
            table?.arguments[0] &&
            this.program.declaration(table.arguments[0]) === storage.table &&
            scopeFilter(filter?.arguments[0], storage) &&
            changes &&
            ts.isObjectLiteralExpression(changes) &&
            this.createsLease(changes, clock, true)
          );
        });
        if (!update) continue;
        const returned = body.statements.find(
          (statement): statement is ts.ReturnStatement =>
            ts.isReturnStatement(statement) && statement.getStart() > update.end,
        );
        const contents = returned?.expression;
        const set = this.chain(update, ['update', 'set', 'where', 'run'], site.transaction)?.[1]
          ?.arguments[0];
        if (
          !contents ||
          !ts.isObjectLiteralExpression(contents) ||
          !set ||
          !ts.isObjectLiteralExpression(set)
        )
          continue;
        const returnedScope = this.program.property(contents, 'workspaceId');
        const token = this.program.property(contents, 'token');
        const setToken = this.program.property(set, 'leaseToken');
        if (
          !returnedScope ||
          this.program.declaration(returnedScope) !== scope ||
          !token ||
          !setToken ||
          this.program.declaration(token) !== this.program.declaration(setToken) ||
          !this.program.declaration(token) ||
          !field(this.program.property(contents, 'frontier'), 'frontier')
        )
          continue;
        const state = this.tableEndpoint(storage);
        const condition = {
          role: 'Worker' as const,
          label: 'Check pending or due scan work',
          anchor: this.locate(due.expression),
        };
        const guards = [
          this.evidence('pending-watermark-read', pendingRead),
          this.evidence('eligible-lease', leaseGuard),
          this.evidence('scan-scope', lookup),
          this.evidence('scan-dispatch', dispatch),
          this.evidence('scan-connection', storage.connection),
        ];
        const facts: OnboardingHandoff[] = [
          {
            kind: 'merge-scan-attempt',
            source: {
              role: 'Worker',
              label: 'Acquire and dispatch the scan lease',
              anchor: this.locate(update),
            },
            target: state,
            evidence: [
              ...guards,
              this.evidence('scan-lease-claim', update),
              { role: 'scan-lease-state', ...state.anchor },
              this.evidence('eligible-work', due.expression),
              this.evidence('returned-lease', contents),
            ],
          },
          {
            kind: 'trigger-eligibility',
            source: condition,
            target: state,
            evidence: [
              ...guards,
              this.evidence('eligibility-guard', due.expression),
              { role: 'scan-work-state', ...state.anchor },
            ],
          },
        ];
        for (const receipt of receipts) {
          if (
            receipt.storage.table !== pendingTable.table ||
            receipt.storage.database !== storage.database ||
            receipt.storage.pathKey !== storage.pathKey
          )
            continue;
          facts.push({
            kind: 'receipt-trigger',
            source: {
              role: 'SQLite',
              label: 'Store a scoped delivery receipt',
              anchor: this.locate(receipt.insert),
            },
            target: condition,
            evidence: [
              ...guards,
              this.evidence('durable-receipt', receipt.insert),
              this.evidence('pending-watermark-read-and-guards', due.expression),
              this.evidence('receipt-connection', receipt.storage.connection),
            ],
          });
        }
        return facts;
      }
    }
    return [];
  }

  /** Traces the mounted receiver's accepted signal through a scoped, deduplicated write. */
  private deliveryReceipts(route: RouteEntry): DeliveryReceipt[] {
    if (route.method !== 'POST') return [];
    const [request] = route.declaration.parameters;
    if (!request) return [];
    const paths = this.program.trace(this.program.calls({ body: route.declaration }));
    return paths.flatMap((path) => {
      const last = path.at(-1);
      if (!last || ts.isSourceFile(last.frame.body)) return [];
      const [signal] = last.frame.body.parameters;
      const [insert, values, conflict, run] = this.operationChain(last.node, [
        'insert',
        'values',
        'onConflictDoNothing',
        'run',
      ]);
      const operation = insert && propertyCall(insert, 'insert');
      const handle = operation && this.handle(last.frame, operation.expression);
      const table = handle && insert?.arguments[0] && this.table(insert.arguments[0], handle);
      const fields = values?.arguments[0];
      if (
        !signal ||
        !insert ||
        !table ||
        !conflict ||
        conflict.arguments.length !== 0 ||
        !run ||
        run.arguments.length !== 0 ||
        !fields ||
        !ts.isObjectLiteralExpression(fields)
      )
        return [];
      const keys = ['workspaceId', 'deliveryId'];
      const retainedSignal = this.program.property(fields, 'signal');
      if (
        !retainedSignal ||
        this.program.declaration(retainedSignal) !== signal ||
        keys.some((key) => {
          const value = leaf(this.program.property(fields, key), [key]);
          return !value || this.program.declaration(value) !== signal;
        })
      )
        return [];
      const indexes = table.declaration.arguments[2];
      if (!indexes || !ts.isArrowFunction(indexes) || !ts.isArrayLiteralExpression(indexes.body))
        return [];
      const keyParameter = indexes.parameters[0];
      const unique = indexes.body.elements.find((node) => {
        if (!keyParameter || !ts.isCallExpression(node)) return false;
        const [index, on] = this.operationChain(node, ['uniqueIndex', 'on']);
        // The root uniqueIndex invocation is a plain imported identifier.
        return (
          Boolean(index && on) &&
          on?.arguments.length === keys.length &&
          keys.every((key, position) => {
            const value = leaf(on.arguments[position], [key]);
            return value && this.program.declaration(value) === keyParameter;
          })
        );
      });
      if (!unique) return [];
      const mounted = path.find((call) => {
        const candidate = this.program.target(call);
        const supplied = call.node.arguments[0];
        return (
          call.frame.body === route.declaration &&
          supplied &&
          this.program.declaration(supplied) === request &&
          candidate?.body &&
          ts.isMethodDeclaration(candidate.body) &&
          this.program
            .calls(candidate)
            .some(({ node }) => this.headerRead(node, candidate.body, 'x-github-delivery'))
        );
      });
      const receiver = mounted && this.program.target(mounted);
      const receiverBody = receiver?.body;
      if (!mounted || !receiverBody || !ts.isMethodDeclaration(receiverBody) || !receiverBody.body)
        return [];
      const response = mounted.node.parent;
      const responseStatus = ts.isAwaitExpression(response) && response.parent;
      if (
        !responseStatus ||
        !ts.isPropertyAssignment(responseStatus) ||
        responseStatus.name.getText() !== 'status' ||
        !ts.isObjectLiteralExpression(responseStatus.parent) ||
        !ts.isNewExpression(responseStatus.parent.parent) ||
        responseStatus.parent.parent.expression.getText() !== 'Response' ||
        !ts.isReturnStatement(responseStatus.parent.parent.parent)
      )
        return [];
      const callback = path.find(
        (call) => call.frame.body === receiverBody && call.node.arguments.length === 1,
      );
      const payload = callback?.node.arguments[0];
      const deliveredValue = this.program.declaration(payload ?? receiverBody);
      if (!callback || !payload || !deliveredValue || !ts.isVariableDeclaration(deliveredValue))
        return [];
      const branch = callback.node.parent.parent;
      const acknowledgment =
        ts.isBlock(branch) && branch.parent && ts.isTryStatement(branch.parent)
          ? branch.statements[branch.statements.indexOf(callback.node.parent as ts.Statement) + 1]
          : undefined;
      const writeCall = last.frame.caller;
      const forwarded = writeCall?.node.arguments[0];
      const boundSignal =
        forwarded &&
        writeCall &&
        this.program.argument({ expression: forwarded, frame: writeCall.frame }).expression;
      if (
        !acknowledgment ||
        !ts.isReturnStatement(acknowledgment) ||
        acknowledgment.expression?.getText() !== '202' ||
        !boundSignal ||
        this.program.declaration(boundSignal) !== deliveredValue
      )
        return [];
      const headers = this.program.reachableNodes(receiverBody.body, ts.isCallExpression);
      const delivery = headers.find((node) =>
        this.headerRead(node, receiverBody, 'x-github-delivery'),
      );
      const event = headers.find((node) => this.headerRead(node, receiverBody, 'x-github-event'));
      if (
        !delivery ||
        !event ||
        !ts.isVariableDeclaration(delivery.parent) ||
        !ts.isVariableDeclaration(event.parent)
      )
        return [];
      const deliveryIdentity = this.program
        .reachableNodes(receiverBody.body, ts.isObjectLiteralExpression)
        .find((object) => {
          const id = this.explicitProperty(object, 'deliveryId');
          return id && this.program.declaration(id) === delivery.parent;
        });
      if (!deliveryIdentity || !ts.isVariableDeclaration(deliveryIdentity.parent)) return [];
      const parts = deliveryIdentity.properties.filter(ts.isSpreadAssignment);
      const scope = parts.length === 1 && parts[0] && this.program.declaration(parts[0].expression);
      const target =
        scope &&
        ts.isBindingElement(scope) &&
        scope.dotDotDotToken &&
        ts.isVariableDeclaration(scope.parent.parent) &&
        scope.parent.parent.initializer;
      const targetBinding = target && this.program.declaration(target);
      if (!targetBinding) return [];
      const guardList = receiverBody.body.statements
        .filter(ts.isIfStatement)
        .filter(
          ({ thenStatement, elseStatement }) =>
            !elseStatement &&
            (ts.isReturnStatement(thenStatement) ||
              (ts.isBlock(thenStatement) &&
                thenStatement.statements.length === 1 &&
                thenStatement.statements[0] &&
                ts.isReturnStatement(thenStatement.statements[0]))),
        );
      const scoped = guardList.find(({ expression }) => {
        const terms = (test: ts.Expression): readonly ts.Expression[] =>
          ts.isBinaryExpression(test) && test.operatorToken.kind === ts.SyntaxKind.BarBarToken
            ? [...terms(test.left), ...terms(test.right)]
            : [test];
        const checks = terms(expression).filter(ts.isBinaryExpression);
        const selected = (field: string) =>
          checks.find(
            (node) =>
              node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken &&
              ts.isPropertyAccessExpression(node.right) &&
              node.right.name.text === field &&
              this.program.declaration(node.right.expression) === targetBinding,
          );
        const install = selected('installationId')?.left;
        const repo = selected('repositoryId')?.left;
        const installationId =
          install &&
          ts.isCallExpression(install) &&
          install.expression.getText() === 'String' &&
          !this.program.declaration(install.expression) &&
          install.arguments[0];
        const repositoryName =
          repo && ts.isCallExpression(repo) && propertyCall(repo, 'toLowerCase')?.expression;
        const installation = installationId && leaf(installationId, ['id']);
        const repository = repositoryName && leaf(repositoryName, ['full_name']);
        const installationPart = installation && this.program.declaration(installation);
        const repositoryPart = repository && this.program.declaration(repository);
        return (
          installationPart &&
          repositoryPart &&
          ts.isBindingElement(installationPart) &&
          ts.isBindingElement(repositoryPart) &&
          installationPart.parent === repositoryPart.parent &&
          (installationPart.propertyName ?? installationPart.name).getText() === 'installation' &&
          (repositoryPart.propertyName ?? repositoryPart.name).getText() === 'repository'
        );
      });
      if (!scoped || scoped.end > deliveryIdentity.getStart()) return [];
      const supportedTypes = guardList.find(({ expression }) => {
        if (
          !ts.isBinaryExpression(expression) ||
          expression.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken
        )
          return false;
        const isRejected = (test: ts.Expression, kind: string) =>
          ts.isBinaryExpression(test) &&
          test.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken &&
          this.program.declaration(test.left) === event.parent &&
          this.literal(test.right) === kind;
        return isRejected(expression.left, 'push') && isRejected(expression.right, 'pull_request');
      });
      if (!supportedTypes) return [];
      const decoded = new Map([
        ['push', { kind: 'branch-push', field: 'revisions' }],
        ['pull_request', { kind: 'merged-pr', field: 'number' }],
      ]);
      const switchPoint = this.program
        .reachableNodes(receiverBody.body, ts.isIfStatement)
        .find((statement) => {
          const condition = statement.expression;
          return (
            ts.isBinaryExpression(condition) &&
            condition.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
            this.program.declaration(condition.left) === event.parent &&
            ts.isStringLiteral(condition.right) &&
            condition.right.text === 'push' &&
            statement.elseStatement
          );
        });
      if (!switchPoint?.elseStatement) return [];
      const branches = [
        ['push', switchPoint.thenStatement],
        ['pull_request', switchPoint.elseStatement],
      ] as const;
      const eventFacts = branches.flatMap(([kind, body]): OnboardingHandoff[] => {
        const expected = decoded.get(kind);
        const assignment = this.program
          .reachableNodes(body, ts.isBinaryExpression)
          .find(
            (node) =>
              node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
              this.program.declaration(node.left) === deliveredValue &&
              ts.isObjectLiteralExpression(node.right),
          );
        if (
          !expected ||
          !assignment ||
          !ts.isObjectLiteralExpression(assignment.right) ||
          !assignment.right.properties.some(
            (entry) =>
              ts.isSpreadAssignment(entry) &&
              this.program.declaration(entry.expression) === deliveryIdentity.parent,
          ) ||
          !this.explicitProperty(assignment.right, expected.field)
        )
          return [];
        const printedKind = this.explicitProperty(assignment.right, 'kind');
        const occurrence = this.explicitProperty(assignment.right, expected.field);
        const fields =
          occurrence && ts.isObjectLiteralExpression(occurrence)
            ? [
                this.program.property(occurrence, 'before'),
                this.program.property(occurrence, 'after'),
              ]
            : [occurrence];
        const parts = fields.map((expr) => expr && this.program.declaration(expr));
        if (
          !printedKind ||
          this.signalKind(printedKind) !== expected.kind ||
          !parts.every((part) => part && ts.isBindingElement(part)) ||
          parts.some((part) => part?.parent !== parts[0]?.parent)
        )
          return [];
        const occurrenceBinding = parts[0]?.parent.parent;
        const parsedData =
          occurrenceBinding &&
          ts.isVariableDeclaration(occurrenceBinding) &&
          leaf(occurrenceBinding.initializer, ['data']);
        const parsed = parsedData && this.program.declaration(parsedData);
        const parser = parsed && ts.isVariableDeclaration(parsed) && parsed.initializer;
        if (
          !parsed ||
          !parser ||
          !ts.isCallExpression(parser) ||
          !propertyCall(parser, 'safeParse')
        )
          return [];
        const branchStatements = ts.isBlock(body) ? body.statements : [];
        const parseGate = branchStatements.find((statement): statement is ts.IfStatement => {
          if (
            !ts.isIfStatement(statement) ||
            !ts.isReturnStatement(statement.thenStatement) ||
            statement.elseStatement ||
            !ts.isPrefixUnaryExpression(statement.expression) ||
            statement.expression.operator !== ts.SyntaxKind.ExclamationToken
          )
            return false;
          const result = leaf(statement.expression.operand, ['success']);
          return Boolean(result && this.program.declaration(result) === parsed);
        });
        if (!parseGate || parseGate.end >= assignment.getStart()) return [];
        return [
          {
            kind: 'webhook-event',
            source: {
              role: 'Web server',
              label: 'Decode webhook event',
              anchor: this.locate(event),
            },
            target: {
              role: 'Web server',
              label: 'Construct ' + kind + ' signal',
              anchor: this.locate(printedKind),
            },
            evidence: [
              this.evidence('decoded-event-type', event),
              this.evidence('delivery-occurrence', delivery),
              this.evidence('signal-kind', printedKind),
              this.evidence('signal-identity', deliveryIdentity),
              this.evidence('decoded-payload', parser),
              this.evidence('decoded-payload', parseGate),
              this.evidence('decode-branch', switchPoint.expression),
              this.evidence('qualified-signal', assignment),
              this.evidence('accepted-event-types', supportedTypes.expression),
              this.evidence('delivery-scope', scoped.expression),
              this.evidence('mounted-receiver', mounted.node),
            ],
          },
        ];
      });
      if (eventFacts.length !== 2) return [];
      const written = {
        role: 'SQLite' as const,
        label: 'Store delivery receipt once',
        anchor: this.locate(last.node),
      };
      return [
        {
          storage: table,
          insert: last.node,
          handoffs: [
            ...eventFacts,
            {
              kind: 'webhook-receipt',
              source: written,
              target: {
                role: 'Web server',
                label: 'Accept the qualifying delivery',
                anchor: this.locate(callback.node),
              },
              evidence: [
                this.evidence('durable-write-and-dedupe', last.node),
                this.evidence('dedupe-scope', unique),
                this.evidence('delivery-occurrence', delivery),
                this.evidence('receiver-acceptance', callback.node),
                this.evidence('accepted-after-write', acknowledgment),
                this.evidence('delivery-scope', scoped.expression),
                this.evidence('receipt-table', table.declaration, this.tablePrefix(table)),
                this.evidence('receipt-connection', table.connection),
                this.evidence('mounted-receiver', mounted.node),
              ],
            },
          ],
        },
      ];
    });
  }

  private explicitProperty(
    object: ts.ObjectLiteralExpression,
    key: string,
  ): ts.Expression | undefined {
    for (const prop of object.properties.toReversed()) {
      if (ts.isSpreadAssignment(prop)) {
        const spread = ts.isParenthesizedExpression(prop.expression)
          ? prop.expression.expression
          : prop.expression;
        const producesOnlyOtherFields = (value: ts.Expression) =>
          ts.isObjectLiteralExpression(value) &&
          value.properties.every(
            (field) => field.name && ts.isIdentifier(field.name) && field.name.text !== key,
          );
        if (
          ts.isConditionalExpression(spread) &&
          producesOnlyOtherFields(spread.whenTrue) &&
          producesOnlyOtherFields(spread.whenFalse)
        )
          continue;
        return undefined;
      }
      if (prop.name && ts.isComputedPropertyName(prop.name)) return undefined;
      if (!prop.name || !ts.isIdentifier(prop.name) || prop.name.text !== key) continue;
      if (ts.isPropertyAssignment(prop)) return prop.initializer;
      return ts.isShorthandPropertyAssignment(prop) ? prop.name : undefined;
    }
    return undefined;
  }

  private signalKind(expression: ts.Expression) {
    const literal = this.literal(expression);
    if (literal || !ts.isPropertyAccessExpression(expression)) return literal;
    const declaration = this.program.declaration(expression.expression);
    const frozen = declaration && ts.isVariableDeclaration(declaration) && declaration.initializer;
    if (
      !frozen ||
      !ts.isCallExpression(frozen) ||
      !ts.isPropertyAccessExpression(frozen.expression) ||
      frozen.expression.name.text !== 'freeze' ||
      frozen.expression.expression.getText() !== 'Object' ||
      this.program.declaration(frozen.expression.expression)
    )
      return undefined;
    const arg = frozen.arguments[0];
    const object = arg && ts.isAsExpression(arg) ? arg.expression : arg;
    return object && ts.isObjectLiteralExpression(object)
      ? this.literal(this.program.property(object, expression.name.text))
      : undefined;
  }

  private headerRead(node: ts.CallExpression, receiver: SourceFrame['body'], header: string) {
    const call = propertyCall(node, 'get');
    const request = call && leaf(call.expression, ['headers']);
    return (
      !ts.isSourceFile(receiver) &&
      request &&
      this.program.declaration(request) === receiver.parameters[0] &&
      this.literal(node.arguments[0]) === header
    );
  }

  private operationChain(
    node: ts.CallExpression,
    names: readonly string[],
  ): readonly ts.CallExpression[] {
    const calls: ts.CallExpression[] = [];
    let iter: ts.Expression = node;
    for (const name of names.toReversed()) {
      if (!ts.isCallExpression(iter)) return [];
      const member = propertyCall(iter, name);
      if (!member) {
        if (
          name !== 'uniqueIndex' ||
          !this.program.imported(iter.expression, 'drizzle-orm/sqlite-core', 'uniqueIndex')
        )
          return [];
      }
      calls.unshift(iter);
      if (member) iter = member.expression;
    }
    return calls;
  }

  private transactions(paths: readonly (readonly SourceCall[])[]): TransactionSite[] {
    return paths.flatMap((path) => {
      const call = path.at(-1);
      const transactionCall = call && propertyCall(call.node, 'transaction');
      const callback = call?.node.arguments[0];
      if (
        !call ||
        !transactionCall ||
        !callback ||
        (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback))
      )
        return [];
      const [transaction] = callback.parameters;
      if (!transaction || !ts.isIdentifier(transaction.name)) return [];
      const handle = this.handle(call.frame, transactionCall.expression);
      return handle ? [{ path, call, callback, transaction, handle }] : [];
    });
  }

  private handle(
    frame: SourceFrame,
    receiver: ts.Expression,
  ): TransactionSite['handle'] | undefined {
    const value = this.program.access({ expression: receiver, frame });
    if (!ts.isPropertyAccessExpression(value.expression)) return undefined;
    const db = value.expression;
    const connection = this.program.access(
      { expression: db.expression, frame: value.frame },
      0,
      false,
    ).expression;
    if (!ts.isCallExpression(connection) || !ts.isPropertyAccessExpression(connection.expression))
      return undefined;
    const database = this.program.declaration(connection.expression.expression);
    if (!database || !ts.isClassDeclaration(database)) return undefined;
    const origin = this.program.access({ expression: connection, frame: value.frame });
    if (
      !ts.isNewExpression(origin.expression) ||
      this.program.declaration(origin.expression.expression) !== database
    )
      return undefined;
    const allocated = origin.expression.arguments?.[0];
    const driverValue =
      allocated && this.program.access({ expression: allocated, frame: origin.frame });
    const native = driverValue?.expression;
    if (
      !native ||
      !ts.isNewExpression(native) ||
      !this.program.imported(native.expression, 'better-sqlite3', 'default')
    )
      return undefined;
    const nativePath = native.arguments?.[0];
    const input = connection.arguments[0];
    if (
      !nativePath ||
      !input ||
      this.program.argument({ expression: nativePath, frame: driverValue?.frame }).expression !==
        this.program.argument({ expression: input, frame: value.frame }).expression
    )
      return undefined;
    const constructor = database.members.find(ts.isConstructorDeclaration);
    const assignments =
      constructor &&
      this.program
        .nodes(constructor, ts.isBinaryExpression)
        .filter(
          (node) =>
            node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
            ts.isPropertyAccessExpression(node.left) &&
            node.left.expression.kind === ts.SyntaxKind.ThisKeyword &&
            node.left.name.text === db.name.text,
        );
    const driver = assignments?.length === 1 ? assignments[0]?.right : undefined;
    const parameter = constructor?.parameters[0];
    const driverParameter = driver && ts.isCallExpression(driver) ? driver.arguments[0] : undefined;
    if (
      !driver ||
      !ts.isCallExpression(driver) ||
      !this.program.imported(driver.expression, 'drizzle-orm/better-sqlite3', 'drizzle') ||
      !driverParameter ||
      this.program.declaration(driverParameter) !== parameter
    )
      return undefined;
    const pathKey = this.storagePath(input, value.frame);
    return pathKey ? { database, pathKey, connection, driver } : undefined;
  }

  private storagePath(input: ts.Expression, frame?: SourceFrame): string | undefined {
    const resolved = this.program.argument({ expression: input, frame });
    let path = resolved.expression;
    const caller = resolved.frame;
    if (
      ts.isCallExpression(path) &&
      this.program.imported(path.expression, 'node:path', 'resolve')
    ) {
      const [cwd, variable] = path.arguments;
      if (
        !cwd ||
        !variable ||
        path.arguments.length !== 2 ||
        !ts.isCallExpression(cwd) ||
        cwd.expression.getText() !== 'process.cwd' ||
        cwd.arguments.length
      )
        return undefined;
      path = this.program.argument({ expression: variable, frame: caller }).expression;
    }
    if (!ts.isPropertyAccessExpression(path)) return undefined;
    let environment = this.program.access(
      { expression: path.expression, frame: caller },
      0,
      false,
    ).expression;
    // The executable path uses the default when the caller provides no environment override.
    if (
      ts.isBinaryExpression(environment) &&
      environment.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
    )
      environment = environment.right;
    if (
      !ts.isCallExpression(environment) ||
      environment.arguments.length !== 1 ||
      environment.arguments[0]?.getText() !== 'process.env' ||
      !ts.isPropertyAccessExpression(environment.expression)
    )
      return undefined;
    const parser = this.program.declaration(environment.expression.expression);
    if (!parser) return undefined;
    const envKey = path.name.text;
    const schema = this.program
      .nodes(parser.getSourceFile(), ts.isPropertyAssignment)
      .find(
        (property) =>
          property.name.getText() === envKey &&
          /^z\.string\(\)\.trim\(\)\.min\(1\)$/.test(property.initializer.getText()),
      );
    return schema ? envKey : undefined;
  }

  private chain(
    node: ts.CallExpression,
    names: readonly string[],
    root: ts.ParameterDeclaration,
  ): readonly ts.CallExpression[] | undefined {
    const calls: ts.CallExpression[] = [];
    let iter: ts.Expression = node;
    for (const name of names.toReversed()) {
      if (!ts.isCallExpression(iter)) return undefined;
      const member = propertyCall(iter, name);
      if (!member) return undefined;
      calls.unshift(iter);
      iter = member.expression;
    }
    return this.program.declaration(iter) === root ? calls : undefined;
  }

  private writes(route: RouteEntry): QueuedWrite[] {
    const found: QueuedWrite[] = [];
    const paths = this.program.trace(this.program.calls({ body: route.declaration }));
    for (const site of this.transactions(paths)) {
      const saved = site.path.at(-2);
      const input = saved?.node.arguments[0];
      if (!saved || !input || !ts.isObjectLiteralExpression(input)) continue;
      const aggregate = this.program.property(input, 'aggregate');
      if (!aggregate) continue;
      const origin = this.program.access(
        { expression: aggregate, frame: saved.frame },
        0,
        false,
      ).expression;
      if (
        !ts.isCallExpression(origin) ||
        !this.program.target({ node: origin, frame: saved.frame })
      )
        continue;
      const configuration = origin.arguments[0];
      if (!configuration || !ts.isObjectLiteralExpression(configuration)) continue;
      const branch = this.program.property(configuration, 'trackedBranch');
      const revision = this.program.property(configuration, 'initialRevision');
      if (
        !branch ||
        !revision ||
        [branch, revision].some((value) =>
          ['undefined', 'null'].includes(
            this.program
              .access({ expression: value, frame: saved.frame }, 0, false)
              .expression.getText(),
          ),
        )
      )
        continue;
      for (const statement of this.program.reachableNodes(
        site.callback.body,
        ts.isCallExpression,
      )) {
        const [insert, values] =
          this.chain(statement, ['insert', 'values', 'run'], site.transaction) ?? [];
        const table = insert?.arguments[0];
        const row = values?.arguments[0];
        if (!table || !row || !ts.isObjectLiteralExpression(row)) continue;
        const storage = this.table(table, site.handle);
        const workspace = leaf(this.program.property(row, 'workspaceId'), ['state', 'id']);
        const commit = leaf(this.program.property(row, 'commit'), ['state', 'initialRevision']);
        const phase = this.program.property(row, 'phase');
        const status = this.program.property(row, 'status');
        const due = this.program.property(row, 'nextAttemptAt');
        const workspaceValue = workspace && this.program.declaration(workspace);
        if (
          !storage ||
          !due ||
          !['workspaceId', 'commit', 'status', 'phase', 'nextAttemptAt'].every((field) =>
            this.program.property(storage.columns, field),
          ) ||
          !workspace ||
          !commit ||
          !workspaceValue ||
          workspaceValue !== this.program.declaration(commit) ||
          this.literal(status) !== 'queued' ||
          this.literal(phase) !== 'inventory'
        )
          continue;
        const ifStatement = ts.findAncestor(statement, ts.isIfStatement);
        const guard = ifStatement?.expression;
        if (
          !guard ||
          !ts.isBinaryExpression(guard) ||
          guard.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken ||
          guard.right.getText() !== 'undefined'
        )
          continue;
        const selection = leaf(guard.left, ['state', 'trackedBranch']);
        if (
          !selection ||
          this.program.declaration(selection) !== this.program.declaration(workspace) ||
          (ifStatement?.elseStatement && statement.pos >= ifStatement.elseStatement.pos)
        )
          continue;
        found.push({
          route,
          storage,
          statement,
          site,
          guard,
          branch,
          revision,
          due,
          workspaceValue,
        });
      }
    }
    return found;
  }

  private literal(value: ts.Expression | undefined): string | undefined {
    if (!value) return undefined;
    if (ts.isStringLiteral(value)) return value.text;
    if (!ts.isPropertyAccessExpression(value)) return undefined;
    const owner = this.program.declaration(value.expression);
    if (!owner || !ts.isEnumDeclaration(owner)) return undefined;
    const literal = owner.members.find(
      (member) => member.name.getText() === value.name.text,
    )?.initializer;
    return literal && ts.isStringLiteral(literal) ? literal.text : undefined;
  }

  private table(
    table: ts.Expression,
    handle: TransactionSite['handle'],
  ): StorageBinding | undefined {
    const declaration = this.program.declaration(table);
    const call = declaration && ts.isVariableDeclaration(declaration) && declaration.initializer;
    if (
      !declaration ||
      !call ||
      !ts.isCallExpression(call) ||
      !this.program.imported(call.expression, 'drizzle-orm/sqlite-core', 'sqliteTable')
    )
      return undefined;
    const [label, columns] = call.arguments;
    if (!label || !ts.isStringLiteral(label) || !columns || !ts.isObjectLiteralExpression(columns))
      return undefined;
    return { table: declaration, label: label.text, declaration: call, columns, ...handle };
  }

  private tablePrefix(storage: StorageBinding): number {
    return storage.declaration.arguments[0]?.end ?? storage.declaration.end;
  }

  private tableEndpoint(storage: StorageBinding) {
    return {
      role: 'SQLite' as const,
      label: storage.label,
      anchor: this.locate(storage.declaration, this.tablePrefix(storage)),
    };
  }

  private writeFact({
    storage,
    route,
    statement,
    site,
    guard,
    branch,
    revision,
  }: QueuedWrite): OnboardingHandoff {
    const body = route.declaration.body;
    const label = route.method + ' ' + route.path;
    return {
      kind: 'api-sqlite',
      source: {
        role: 'Web server',
        label,
        anchor: this.locate(route.declaration, body?.getStart()),
      },
      target: this.tableEndpoint(storage),
      evidence: [
        this.evidence('operation', route.declaration, body?.getStart()),
        ...(route.registration ? [this.evidence('route-registration', route.registration)] : []),
        ...site.path.slice(0, -1).map(({ node }) => this.evidence('write-path', node)),
        this.evidence('configured-branch', branch),
        this.evidence('pinned-revision', revision),
        this.evidence('transaction', site.call.node, site.callback.getStart()),
        this.evidence('queue-guard', guard),
        this.evidence('write-effect', statement),
        this.evidence('connection', storage.connection),
        this.evidence('driver', storage.driver),
        this.evidence('table-binding', storage.declaration, this.tablePrefix(storage)),
      ],
    };
  }

  private claims(site: TransactionSite, write: QueuedWrite) {
    const { storage } = write;
    const owner = site.call.frame.body;
    const clock = !ts.isSourceFile(owner) && owner.parameters[0];
    const caller = site.call.frame.caller;
    const actualClock = caller?.node.arguments[0];
    const due = this.clockValue({ expression: write.due, frame: write.site.call.frame });
    const now =
      caller && actualClock && this.clockValue({ expression: actualClock, frame: caller.frame });
    if (
      !clock ||
      !actualClock ||
      !now ||
      !due ||
      (typeof now.value === 'number' && (typeof due.value !== 'number' || now.value < due.value))
    )
      return undefined;
    const input = this.program.reachableNodes(site.callback.body, ts.isCallExpression);
    for (const query of input) {
      const [select, from, join, where] =
        this.chain(
          query,
          ['select', 'from', 'innerJoin', 'where', 'orderBy', 'get'],
          site.transaction,
        ) ?? [];
      if (
        !select ||
        !from ||
        !join ||
        !where ||
        this.program.declaration(from.arguments[0] ?? from) !== storage.table
      )
        continue;
      const joinCondition = join.arguments[1];
      const workspaceTable = join.arguments[0] && this.program.declaration(join.arguments[0]);
      const condition = where.arguments[0];
      const row = query.parent;
      if (
        !joinCondition ||
        !condition ||
        !ts.isVariableDeclaration(row) ||
        !ts.isIdentifier(row.name) ||
        !workspaceTable ||
        !this.joinsWorkspace(joinCondition, storage.table, workspaceTable) ||
        !this.eligible(condition, storage.table, clock)
      )
        continue;
      const configuration = this.persistedWorkspace(write, workspaceTable);
      if (!configuration) continue;
      const selected = select.arguments[0];
      if (!selected || !ts.isObjectLiteralExpression(selected)) continue;
      const runField = selected.properties
        .find(
          (part): part is ts.PropertyAssignment =>
            ts.isPropertyAssignment(part) &&
            this.program.declaration(part.initializer) === storage.table,
        )
        ?.name.getText();
      if (!runField) continue;
      for (const update of input) {
        const [assignment, set, filter] =
          this.chain(update, ['update', 'set', 'where', 'run'], site.transaction) ?? [];
        const changes = set?.arguments[0];
        const predicate = filter?.arguments[0];
        if (
          !assignment ||
          this.program.declaration(assignment.arguments[0] ?? assignment) !== storage.table ||
          !changes ||
          !ts.isObjectLiteralExpression(changes) ||
          this.literal(this.program.property(changes, 'status')) !== 'running' ||
          !this.createsLease(changes, clock) ||
          !predicate ||
          !ts.isCallExpression(predicate) ||
          !this.program.imported(predicate.expression, 'drizzle-orm', 'eq')
        )
          continue;
        const [record, identity] = predicate.arguments;
        const claimed = leaf(identity, [runField, 'id']);
        const guard = this.selectedRowGuard(
          site.callback.body,
          row,
          update,
          workspaceTable,
          selected,
        );
        if (
          guard &&
          this.column(record, storage.table) === 'id' &&
          claimed &&
          this.program.declaration(claimed) === row &&
          update.getStart() > query.end
        )
          return { update, condition, join: joinCondition, guard, clock: now.node, configuration };
      }
    }
    return undefined;
  }

  /** Ties a joined workspace row to the configuration saved with the queued record. */
  private persistedWorkspace(
    write: QueuedWrite,
    workspaceTable: ts.Declaration,
  ): ts.Expression | undefined {
    for (const statement of this.program.reachableNodes(
      write.site.callback.body,
      ts.isCallExpression,
    )) {
      if (statement.getStart() >= write.statement.getStart()) continue;
      const [insert, values] =
        this.chain(statement, ['insert', 'values', 'run'], write.site.transaction) ?? [];
      const object = values?.arguments[0];
      if (
        !insert?.arguments[0] ||
        this.program.declaration(insert.arguments[0]) !== workspaceTable ||
        !object ||
        !ts.isObjectLiteralExpression(object)
      )
        continue;
      const id = leaf(this.program.property(object, 'id'), ['state', 'id']);
      const revision = leaf(this.program.property(object, 'initialRevision'), [
        'state',
        'initialRevision',
      ]);
      const value = this.program.property(object, 'trackedBranch');
      const tracked =
        value &&
        ts.isBinaryExpression(value) &&
        value.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
          ? value.left
          : value;
      const branch = leaf(tracked, ['state', 'trackedBranch']);
      if (
        id &&
        revision &&
        branch &&
        [id, revision, branch].every(
          (item) => this.program.declaration(item) === write.workspaceValue,
        )
      )
        return value;
    }
    return undefined;
  }

  /** Traces the due value through the worker's actual arguments and the host clock. */
  private clockValue(
    value: SourceValue,
    depth = 0,
  ): { value: number | 'wall-clock'; node: ts.Expression } | undefined {
    if (depth >= 16) return undefined;
    const resolved = this.program.argument(value);
    const { expression, frame } = resolved;
    if (ts.isNumericLiteral(expression))
      return { value: Number(expression.text), node: expression };
    if (
      ts.isCallExpression(expression) &&
      ts.isPropertyAccessExpression(expression.expression) &&
      expression.expression.name.text === 'now' &&
      expression.expression.expression.getText() === 'Date' &&
      !this.program.checker.getSymbolAtLocation(expression.expression.expression) &&
      expression.arguments.length === 0
    )
      return { value: 'wall-clock', node: expression };
    if (ts.isPropertyAccessExpression(expression)) {
      const owner = this.program.argument({ expression: expression.expression, frame });
      const field =
        ts.isObjectLiteralExpression(owner.expression) &&
        this.program.property(owner.expression, expression.name.text);
      if (field) return this.clockValue({ expression: field, frame: owner.frame }, depth + 1);
    }
    if (
      ts.isBinaryExpression(expression) &&
      expression.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken &&
      ts.isPropertyAccessExpression(expression.left)
    ) {
      const owner = this.program.argument({ expression: expression.left.expression, frame });
      if (
        ts.isObjectLiteralExpression(owner.expression) &&
        !owner.expression.properties.some(ts.isSpreadAssignment) &&
        !this.program.property(owner.expression, expression.left.name.text)
      )
        return this.clockValue({ expression: expression.right, frame }, depth + 1);
    }
    return undefined;
  }

  /** Confirms that the configured queued row can pass the guard before its lease update. */
  private selectedRowGuard(
    body: ts.Node,
    row: ts.VariableDeclaration,
    update: ts.CallExpression,
    workspaceTable: ts.Declaration,
    projection: ts.ObjectLiteralExpression,
  ): ts.Expression | undefined {
    const field = projection.properties
      .find(
        (part): part is ts.PropertyAssignment =>
          ts.isPropertyAssignment(part) &&
          this.program.declaration(part.initializer) === workspaceTable,
      )
      ?.name.getText();
    const guards = this.program
      .reachableNodes(body, ts.isIfStatement)
      .filter((node) => node.getStart() > row.end && node.getStart() < update.getStart());
    const guard = guards.length === 1 ? guards[0] : undefined;
    const condition = guard?.expression;
    if (
      !field ||
      !guard ||
      !ts.isReturnStatement(guard.thenStatement) ||
      guard.elseStatement ||
      !condition ||
      !ts.isBinaryExpression(condition) ||
      condition.operatorToken.kind !== ts.SyntaxKind.BarBarToken
    )
      return undefined;
    const { left, right } = condition;
    if (
      !ts.isBinaryExpression(left) ||
      left.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken ||
      left.right.getText() !== 'undefined' ||
      this.program.declaration(left.left) !== row ||
      !ts.isBinaryExpression(right) ||
      right.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken ||
      right.right.kind !== ts.SyntaxKind.NullKeyword
    )
      return undefined;
    const selected = leaf(right.left, [field, 'trackedBranch']);
    return selected && this.program.declaration(selected) === row ? condition : undefined;
  }

  private createsLease(
    changes: ts.ObjectLiteralExpression,
    clock: ts.ParameterDeclaration,
    allowConstantSum = false,
  ): boolean {
    const token = this.program.property(changes, 'leaseToken');
    const expiry = this.program.property(changes, 'leaseExpiresAt');
    const generator = token && this.program.access({ expression: token }, 0, false).expression;
    if (
      !generator ||
      !ts.isCallExpression(generator) ||
      !this.program.imported(generator.expression, 'node:crypto', 'randomUUID')
    )
      return false;
    let value = expiry;
    let hasPositiveOffset = false;
    while (
      value &&
      ts.isBinaryExpression(value) &&
      value.operatorToken.kind === ts.SyntaxKind.PlusToken
    ) {
      const offset = this.program.access({ expression: value.right }, 0, false).expression;
      if (!this.positiveDuration(offset, allowConstantSum)) return false;
      hasPositiveOffset = true;
      value = value.left;
    }
    return hasPositiveOffset && value !== undefined && this.program.declaration(value) === clock;
  }

  private positiveDuration(value: ts.Expression, allowConstantSum: boolean, depth = 0): boolean {
    if (depth > 8) return false;
    const resolved = this.program.access({ expression: value }, 0, false).expression;
    if (ts.isNumericLiteral(resolved))
      return Number.isFinite(Number(resolved.text)) && Number(resolved.text) > 0;
    return (
      allowConstantSum &&
      ts.isBinaryExpression(resolved) &&
      resolved.operatorToken.kind === ts.SyntaxKind.PlusToken &&
      this.positiveDuration(resolved.left, true, depth + 1) &&
      this.positiveDuration(resolved.right, true, depth + 1)
    );
  }

  private column(value: ts.Expression | undefined, table: ts.Declaration): string | undefined {
    return value &&
      ts.isPropertyAccessExpression(value) &&
      this.program.declaration(value.expression) === table
      ? value.name.text
      : undefined;
  }

  private joinsWorkspace(
    value: ts.Expression,
    table: ts.Declaration,
    workspaceTable: ts.Declaration,
  ): boolean {
    if (
      !ts.isCallExpression(value) ||
      !this.program.imported(value.expression, 'drizzle-orm', 'and') ||
      value.arguments.length !== 2
    )
      return false;
    const joins = value.arguments.flatMap((arg) => {
      if (!ts.isCallExpression(arg) || !this.program.imported(arg.expression, 'drizzle-orm', 'eq'))
        return [];
      const [left, right] = arg.arguments;
      const column = this.column(right, table);
      const key = this.column(left, workspaceTable);
      return column && key ? [{ column, key }] : [];
    });
    const workspace = joins.find(({ column, key }) => column === 'workspaceId' && key === 'id');
    return (
      !!workspace &&
      joins.some(({ column, key }) => column === 'commit' && key === 'initialRevision')
    );
  }

  private eligible(
    condition: ts.Expression,
    table: ts.Declaration,
    clock: ts.ParameterDeclaration,
  ): boolean {
    const clauses =
      ts.isCallExpression(condition) &&
      this.program.imported(condition.expression, 'drizzle-orm', 'and')
        ? [...condition.arguments]
        : [condition];
    const alternatives = clauses.filter(
      (part): part is ts.CallExpression =>
        ts.isCallExpression(part) && this.program.imported(part.expression, 'drizzle-orm', 'or'),
    );
    const [eligibility] = alternatives;
    const filters = clauses.filter((part) => part !== eligibility);
    if (
      alternatives.length !== 1 ||
      !eligibility ||
      eligibility.arguments.length !== 2 ||
      filters.length > 1 ||
      !filters.every((part) => this.optionalWorkspace(part, table))
    )
      return false;
    return (
      eligibility.arguments.some((branch) =>
        this.eligibilityBranch(branch, table, 'queued', 'nextAttemptAt', clock),
      ) &&
      eligibility.arguments.some((branch) =>
        this.eligibilityBranch(branch, table, 'running', 'leaseExpiresAt', clock),
      )
    );
  }

  private optionalWorkspace(filter: ts.Expression, table: ts.Declaration): boolean {
    if (
      !ts.isConditionalExpression(filter) ||
      filter.whenTrue.kind !== ts.SyntaxKind.Identifier ||
      filter.whenTrue.getText() !== 'undefined'
    )
      return false;
    const { condition, whenFalse } = filter;
    if (
      !ts.isBinaryExpression(condition) ||
      condition.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken ||
      condition.right.getText() !== 'undefined' ||
      !ts.isCallExpression(whenFalse) ||
      !this.program.imported(whenFalse.expression, 'drizzle-orm', 'eq')
    )
      return false;
    const [column, parameter] = whenFalse.arguments;
    const binding = parameter && this.program.declaration(parameter);
    return (
      this.column(column, table) === 'workspaceId' &&
      binding !== undefined &&
      ts.isParameter(binding) &&
      binding === this.program.declaration(condition.left)
    );
  }

  private eligibilityBranch(
    branch: ts.Expression,
    table: ts.Declaration,
    status: string,
    timing: string,
    clock: ts.ParameterDeclaration,
  ): boolean {
    if (
      !ts.isCallExpression(branch) ||
      !this.program.imported(branch.expression, 'drizzle-orm', 'and') ||
      branch.arguments.length !== 2
    )
      return false;
    const due = branch.arguments.find(
      (node) =>
        ts.isCallExpression(node) &&
        this.program.imported(node.expression, 'drizzle-orm', 'lte') &&
        this.column(node.arguments[0], table) === timing &&
        node.arguments[1] !== undefined &&
        this.program.declaration(node.arguments[1]) === clock,
    );
    const allowed = branch.arguments.find((node) => node !== due);
    if (!due || !allowed || !ts.isCallExpression(allowed)) return false;
    const alternatives = this.program.imported(allowed.expression, 'drizzle-orm', 'or')
      ? allowed.arguments
      : [allowed];
    const statuses = alternatives.map((clause) =>
      ts.isCallExpression(clause) &&
      this.program.imported(clause.expression, 'drizzle-orm', 'eq') &&
      this.column(clause.arguments[0], table) === 'status'
        ? this.literal(clause.arguments[1])
        : undefined,
    );
    return statuses.every((item) => item !== undefined) && statuses.includes(status);
  }

  private github(
    path: readonly SourceCall[],
    worker: OnboardingHandoff['source'],
  ): OnboardingHandoff | undefined {
    const work = path.at(-2);
    if (!work) return undefined;
    const sources = this.program.trace(this.program.calls(work.frame)).flatMap((trace) => {
      const call = trace.at(-1);
      if (
        !call ||
        !ts.isPropertyAccessExpression(call.node.expression) ||
        call.node.expression.expression.kind !== ts.SyntaxKind.ThisKeyword
      )
        return [];
      const callback = this.program.target(call);
      const use = callback && this.credentialUse(call);
      return callback && use && ts.isArrowFunction(callback.body) ? [{ trace, callback, use }] : [];
    });
    for (const source of sources) {
      const result = this.installationToken(source.use, source.trace, source.callback, worker);
      if (result) return result;
    }
    return undefined;
  }

  private credentialUse(
    call: SourceCall,
  ): { use: ts.CallExpression; header: ts.TemplateExpression } | undefined {
    const awaited = call.node.parent;
    const variable = awaited.parent;
    if (
      !ts.isAwaitExpression(awaited) ||
      !ts.isVariableDeclaration(variable) ||
      !ts.isIdentifier(variable.name)
    )
      return undefined;
    for (const { node } of this.program.calls(call.frame)) {
      const [directory, args, , credential] = node.arguments;
      const target = this.program.target({ node, frame: call.frame });
      if (
        !directory ||
        !args ||
        !ts.isArrayLiteralExpression(args) ||
        this.literal(args.elements[0]) !== 'fetch' ||
        !args.elements.some(
          (arg, index) =>
            ts.isTemplateExpression(arg) &&
            arg.head.text === 'https://github.com/' &&
            arg.templateSpans.length === 1 &&
            arg.templateSpans[0]?.literal.text === '.git' &&
            index === args.elements.length - 2 &&
            Boolean(leaf(args.elements[index + 1], ['source', 'commit'])),
        ) ||
        args.elements.some(
          (arg) => ts.isSpreadElement(arg) || ['-h', '--help'].includes(this.literal(arg) ?? ''),
        ) ||
        !credential ||
        !ts.isIdentifier(credential) ||
        this.program.declaration(credential) !== variable ||
        !target ||
        ts.isSourceFile(target.body)
      )
        continue;
      const parameter = target.body.parameters[3];
      const command = target.body.parameters[1];
      if (!parameter || !command) continue;
      for (const { node: invocation } of this.program.calls(target)) {
        const [binary, forwarded, settings] = invocation.arguments;
        const runner = this.program.access(
          { expression: invocation.expression, frame: target },
          0,
          false,
        ).expression;
        const executable = ts.isCallExpression(runner) ? runner.arguments[0] : undefined;
        if (
          !ts.isCallExpression(runner) ||
          !this.program.imported(runner.expression, 'node:util', 'promisify') ||
          !executable ||
          !this.program.imported(executable, 'node:child_process', 'execFile') ||
          !binary ||
          !ts.isStringLiteral(binary) ||
          binary.text !== 'git' ||
          !forwarded ||
          !ts.isArrayLiteralExpression(forwarded) ||
          !forwarded.elements.some(
            (item) =>
              ts.isSpreadElement(item) && this.program.declaration(item.expression) === command,
          ) ||
          !settings ||
          !ts.isObjectLiteralExpression(settings)
        )
          continue;
        const environment = this.program.property(settings, 'env');
        if (!environment) continue;
        const header = this.githubHeader(environment, parameter);
        if (header) return { use: node, header };
      }
    }
    return undefined;
  }

  private githubHeader(
    environment: ts.Expression,
    credential: ts.ParameterDeclaration,
  ): ts.TemplateExpression | undefined {
    if (!ts.isObjectLiteralExpression(environment)) return undefined;
    const [spread] = environment.properties.filter(ts.isSpreadAssignment);
    // Unknown spreads or alternate values could replace the credential settings.
    if (
      !spread ||
      environment.properties.some(
        (entry) =>
          entry !== spread &&
          (!ts.isPropertyAssignment(entry) ||
            !ts.isIdentifier(entry.name) ||
            /^GIT_CONFIG_(?:COUNT|KEY_|VALUE_)/.test(entry.name.text)),
      )
    )
      return undefined;
    const config = ts.isParenthesizedExpression(spread.expression)
      ? spread.expression.expression
      : spread.expression;
    if (
      !ts.isConditionalExpression(config) ||
      !ts.isBinaryExpression(config.condition) ||
      config.condition.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken ||
      this.program.declaration(config.condition.left) !== credential ||
      config.condition.right.getText() !== 'undefined' ||
      this.program.checker.getSymbolAtLocation(config.condition.right)?.declarations?.length ||
      !ts.isObjectLiteralExpression(config.whenTrue) ||
      config.whenTrue.properties.length !== 0 ||
      !ts.isObjectLiteralExpression(config.whenFalse)
    )
      return undefined;
    const { whenFalse } = config;
    if (
      whenFalse.properties.length !== 3 ||
      this.literal(this.program.property(whenFalse, 'GIT_CONFIG_COUNT')) !== '1' ||
      this.literal(this.program.property(whenFalse, 'GIT_CONFIG_KEY_0')) !==
        'http.https://github.com/.extraHeader'
    )
      return undefined;
    const value = this.program.property(whenFalse, 'GIT_CONFIG_VALUE_0');
    if (
      !value ||
      !ts.isTemplateExpression(value) ||
      value.head.text !== 'Authorization: Basic ' ||
      value.templateSpans.length !== 1 ||
      value.templateSpans[0]?.literal.text !== ''
    )
      return undefined;
    const encoded = value.templateSpans[0]?.expression;
    if (
      !encoded ||
      !ts.isCallExpression(encoded) ||
      encoded.arguments.length !== 1 ||
      this.literal(encoded.arguments[0]) !== 'base64'
    )
      return undefined;
    const conversion = propertyCall(encoded, 'toString')?.expression;
    if (!conversion || !ts.isCallExpression(conversion) || conversion.arguments.length !== 1)
      return undefined;
    const buffer = propertyCall(conversion, 'from')?.expression;
    const token = conversion.arguments[0];
    return buffer &&
      ts.isIdentifier(buffer) &&
      buffer.text === 'Buffer' &&
      !this.program.checker.getSymbolAtLocation(buffer) &&
      token &&
      ts.isTemplateExpression(token) &&
      token.head.text === 'x-access-token:' &&
      token.templateSpans.length === 1 &&
      token.templateSpans[0]?.literal.text === '' &&
      this.program.declaration(token.templateSpans[0].expression) === credential
      ? value
      : undefined;
  }

  private installationToken(
    credential: NonNullable<ReturnType<OnboardingStorageEvidence['credentialUse']>>,
    path: readonly SourceCall[],
    frame: SourceFrame,
    worker: OnboardingHandoff['source'],
  ): OnboardingHandoff | undefined {
    for (const trace of this.program.trace(this.program.calls(frame))) {
      const binding = trace.at(-1);
      if (!binding) continue;
      const { node, frame } = binding;
      const callee = node.expression;
      const fetch = ts.isParenthesizedExpression(callee) ? callee.expression : callee;
      const fallback =
        ts.isBinaryExpression(fetch) &&
        fetch.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken;
      const global = fallback ? fetch.right : fetch;
      if (
        !ts.isIdentifier(global) ||
        global.text !== 'fetch' ||
        this.program.checker.getSymbolAtLocation(global)
      )
        continue;
      const [url, options] = node.arguments;
      const method =
        options &&
        ts.isObjectLiteralExpression(options) &&
        this.program.property(options, 'method');
      if (
        !url ||
        !ts.isTemplateExpression(url) ||
        url.head.text !== 'https://api.github.com/app/installations/' ||
        url.templateSpans.length !== 1 ||
        url.templateSpans[0]?.literal.text !== '/access_tokens' ||
        !options ||
        !method ||
        this.literal(method) !== 'POST'
      )
        continue;
      const substitution = url.templateSpans[0]?.expression;
      if (
        !substitution ||
        !ts.isCallExpression(substitution) ||
        substitution.expression.getText() !== 'encodeURIComponent' ||
        substitution.arguments[0]?.getText() !== 'this.options.installationId'
      )
        continue;
      const receiver = frame.receiver?.expression;
      const settings = receiver && ts.isNewExpression(receiver) && receiver.arguments?.[0];
      if (
        !settings ||
        !ts.isObjectLiteralExpression(settings) ||
        !['appId', 'installationId', 'privateKey', 'repositoryId'].every((key) =>
          this.program.property(settings, key),
        ) ||
        (fallback &&
          (fetch.left.getText() !== 'this.options.fetcher' ||
            this.program.property(settings, 'fetcher')))
      )
        continue;
      const flow = this.tokenResponse(node, trace);
      if (!flow) continue;
      return {
        kind: 'worker-github',
        source: worker,
        target: {
          role: 'GitHub',
          label: 'GitHub App installation token',
          anchor: this.locate(url),
        },
        evidence: [
          this.evidence('credential-settings', settings),
          this.evidence('credential-use', credential.use),
          this.evidence('credential-header', credential.header),
          this.evidence('credential-request', node, options.getStart()),
          this.evidence('credential-method', method),
          ...flow.map((part) => this.evidence('credential-path', part)),
          ...[...path, ...trace.slice(0, -1)].map((call) =>
            this.evidence('credential-path', call.node),
          ),
        ],
      };
    }
    return undefined;
  }

  /** Checks the installation response's token through return and cache paths. */
  private tokenResponse(
    request: ts.CallExpression,
    trace: readonly SourceCall[],
  ): readonly ts.Node[] | undefined {
    const active = trace.at(-1)?.frame;
    const getter = trace.at(-2)?.frame;
    const body = active && !ts.isSourceFile(active.body) && active.body.body;
    const getBody = getter && !ts.isSourceFile(getter.body) && getter.body.body;
    if (
      !active ||
      !body ||
      !getBody ||
      !getter ||
      !ts.isAwaitExpression(request.parent) ||
      !ts.isVariableDeclaration(request.parent.parent)
    )
      return undefined;
    const response = request.parent.parent;
    const returns = this.program.reachableNodes(body, ts.isReturnStatement);
    const returned = returns.length === 1 ? returns[0]?.expression : undefined;
    const token = leaf(returned, ['data', 'token']);
    const parsed = token && this.program.declaration(token);
    if (
      !parsed ||
      !ts.isVariableDeclaration(parsed) ||
      !parsed.initializer ||
      !ts.isCallExpression(parsed.initializer) ||
      !propertyCall(parsed.initializer, 'safeParse')
    )
      return undefined;
    const [json] = parsed.initializer.arguments;
    if (!json || !ts.isAwaitExpression(json) || !ts.isCallExpression(json.expression))
      return undefined;
    const read = propertyCall(json.expression, 'catch')?.expression ?? json.expression;
    if (
      !ts.isCallExpression(read) ||
      this.program.declaration(propertyCall(read, 'json')?.expression ?? read) !== response
    )
      return undefined;
    const validation = this.program.reachableNodes(body, ts.isIfStatement).find(
      (guard) =>
        guard.getStart() > parsed.end &&
        guard.end < (returned?.getStart() ?? 0) &&
        this.program.reachableNodes(guard.thenStatement, ts.isThrowStatement).length === 1 &&
        this.program.reachableNodes(guard.expression, ts.isPrefixUnaryExpression).some((term) => {
          const successful = leaf(term.operand, ['success']);
          return (
            term.operator === ts.SyntaxKind.ExclamationToken &&
            successful &&
            this.program.declaration(successful) === parsed
          );
        }),
    );
    const getterReturns = this.program.reachableNodes(getBody, ts.isReturnStatement);
    const refresh = trace.at(-2)?.node;
    const cached = getterReturns.find(
      ({ expression }) =>
        expression &&
        ts.isPropertyAccessExpression(expression) &&
        expression.expression.kind === ts.SyntaxKind.ThisKeyword &&
        ts.isPrivateIdentifier(expression.name),
    )?.expression;
    if (
      !validation ||
      !returned ||
      !refresh ||
      !cached ||
      !ts.isPropertyAccessExpression(cached) ||
      getterReturns.length !== 2 ||
      !getterReturns.some(({ expression }) => expression === refresh)
    )
      return undefined;
    const cache = this.program.declaration(cached.name);
    const owner = cache?.parent;
    if (
      !cache ||
      !ts.isPropertyDeclaration(cache) ||
      cache.initializer ||
      !owner ||
      !ts.isClassDeclaration(owner)
    )
      return undefined;
    const writes = this.program
      .nodes(owner, ts.isBinaryExpression)
      .filter(
        ({ left, operatorToken }) =>
          operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          ts.isPropertyAccessExpression(left) &&
          this.program.declaration(left.name) === cache,
      );
    const saved = writes.find(({ right }) => {
      const origin = leaf(right, ['data', 'token']);
      return origin && this.program.declaration(origin) === parsed;
    });
    if (
      !saved ||
      saved.getStart() < validation.end ||
      writes.some((part) => part !== saved && part.right.getText() !== 'undefined')
    )
      return undefined;
    return [parsed.initializer, validation.expression, saved, returned, cached];
  }
}
