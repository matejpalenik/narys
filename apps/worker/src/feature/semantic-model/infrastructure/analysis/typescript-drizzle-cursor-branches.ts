import ts from 'typescript';
import type {
  OrderedReceiptRead,
  TypeScriptDrizzleOrderedReceipts,
} from './typescript-drizzle-ordered-receipts';
import type {
  DrizzleCursorRead,
  DrizzleLocalValue,
  DrizzleRelation,
  DrizzleTable,
  RowPath,
  TypeScriptDrizzleSyntax,
} from './typescript-drizzle-syntax';

/** A phase that reads to exhaustion and supplies a literal successor to the cursor writer. */
interface CursorBranch {
  readonly field: string;
  readonly phase: string | number;
  readonly partition: RowPath;
  readonly write: ts.CallExpression;
  readonly callback: ts.ArrowFunction;
  readonly callbackIndex: number;
  readonly produced: ts.ObjectLiteralExpression;
  readonly conditions: readonly ts.Expression[];
  readonly evidence: readonly ts.Node[];
}

export type DrizzleCursorBranch = CursorBranch &
  (
    | { readonly kind: 'receipt'; readonly read: OrderedReceiptRead; readonly table: DrizzleTable }
    | {
        readonly kind: 'delegate';
        readonly dispatch: ts.CallExpression;
        readonly position: RowPath;
      }
  );

interface CursorGate {
  readonly body: ts.Block;
  readonly field: string;
  readonly phase: string | number;
  readonly condition: ts.Expression;
}

interface CursorQuery {
  readonly row: ts.Identifier;
  readonly site: ts.CallExpression;
  readonly condition: ts.Expression;
  readonly key: ts.CallExpression;
}

interface CursorSchedule {
  readonly write: ts.CallExpression;
  readonly callback: ts.ArrowFunction;
  readonly callbackIndex: number;
  readonly produced: ts.ObjectLiteralExpression;
  readonly missing: ts.Expression;
}

/** Follows separately guarded phases that save their next cursor when an ordered read is exhausted. */
export class TypeScriptDrizzleCursorBranches {
  readonly #syntax: TypeScriptDrizzleSyntax;
  readonly #ordered: TypeScriptDrizzleOrderedReceipts;

  public constructor(syntax: TypeScriptDrizzleSyntax, ordered: TypeScriptDrizzleOrderedReceipts) {
    this.#syntax = syntax;
    this.#ordered = ordered;
  }

  public branches(
    read: DrizzleCursorRead,
    consumer: ts.MethodDeclaration,
    active: DrizzleTable,
    run: DrizzleTable,
  ): readonly DrizzleCursorBranch[] {
    const lookup = read.declaration.parent.parent;
    if (!ts.isVariableStatement(lookup) || lookup.parent !== consumer.body) return [];
    const branches: DrizzleCursorBranch[] = [];
    const seen = new Set<string | number>();
    const cursor = { declaration: read.declaration, path: [] };
    for (const statement of this.#reachable(consumer.body)) {
      if (statement.getStart() <= lookup.getEnd()) continue;
      const gate = this.#gate(statement, cursor);
      if (gate === undefined || seen.has(gate.phase)) break;
      seen.add(gate.phase);
      const branch =
        this.#delegation(read, consumer, gate, active, run) ??
        this.#receipts(read, consumer, gate, active, run);
      if (branch !== undefined) branches.push(branch);
    }
    return branches;
  }

  #gate(statement: ts.Statement, cursor: DrizzleLocalValue): CursorGate | undefined {
    if (
      !ts.isIfStatement(statement) ||
      statement.elseStatement !== undefined ||
      !ts.isBlock(statement.thenStatement)
    )
      return undefined;
    const { expression, thenStatement } = statement;
    const last = thenStatement.statements.at(-1);
    if (
      last === undefined ||
      !ts.isReturnStatement(last) ||
      last.expression !== undefined ||
      !ts.isBinaryExpression(expression) ||
      expression.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken
    )
      return undefined;
    const value = this.#syntax.localValue(expression.left);
    const phase = this.#syntax.literal(expression.right);
    const [field] = value?.path ?? [];
    return value?.declaration === cursor.declaration &&
      value.path.length === 1 &&
      field !== undefined &&
      phase !== undefined
      ? { body: thenStatement, field, phase, condition: expression }
      : undefined;
  }

  #receipts(
    read: DrizzleCursorRead,
    consumer: ts.MethodDeclaration,
    gate: CursorGate,
    active: DrizzleTable,
    run: DrizzleTable,
  ): DrizzleCursorBranch | undefined {
    const candidates = this.#queries(gate.body).flatMap(({ site }) => {
      const table = this.#tableReference(site);
      const relation = table === undefined ? undefined : this.#syntax.tableNamed(table);
      const checked =
        relation === undefined ? undefined : this.#ordered.read(site, relation, consumer);
      if (
        checked === undefined ||
        relation === undefined ||
        checked.lookup !== read.lookup ||
        !this.#same(checked.partition, read.partition) ||
        !this.#referencesRun(relation, checked.partitionColumn, active, run)
      )
        return [];
      const query = {
        row: checked.row,
        site,
        condition: checked.condition,
        key: checked.constraint,
      };
      return this.#calls(gate.body).flatMap((write) => {
        const lease = this.#syntax.localValue(write.arguments[0]);
        const partition = this.#partition(read.partition, lease);
        if (
          lease === undefined ||
          partition === undefined ||
          site.getEnd() > write.getStart() ||
          this.#replaced(consumer, [lease, { declaration: read.declaration, path: [] }], write) ||
          this.#syntax.changesLease(gate.body, query.row, site, write)
        )
          return [];
        const schedule = this.#schedule(write, gate, query, lease);
        return schedule === undefined
          ? []
          : [
              {
                ...this.#branch(gate, query, schedule, partition),
                kind: 'receipt' as const,
                read: checked,
                table: relation,
              },
            ];
      });
    });
    return candidates.length === 1 ? candidates[0] : undefined;
  }

  #delegation(
    read: DrizzleCursorRead,
    consumer: ts.MethodDeclaration,
    gate: CursorGate,
    active: DrizzleTable,
    run: DrizzleTable,
  ): DrizzleCursorBranch | undefined {
    const [first, last, ...more] = gate.body.statements;
    if (
      first === undefined ||
      last === undefined ||
      more.length > 0 ||
      !ts.isExpressionStatement(first)
    )
      return undefined;
    const invoked = ts.isAwaitExpression(first.expression)
      ? first.expression.expression
      : first.expression;
    if (!ts.isCallExpression(invoked) || invoked.arguments.some(ts.isSpreadElement))
      return undefined;
    const method = this.#syntax.privateMethod(invoked, consumer.parent);
    if (method?.body === undefined || method.parameters.length !== invoked.arguments.length)
      return undefined;
    const cursor = { declaration: read.declaration, path: [] };
    const leases = invoked.arguments.flatMap((argument, index) => {
      const lease = this.#syntax.localValue(argument);
      const partition = this.#partition(read.partition, lease);
      const parameter = method.parameters[index];
      return lease === undefined || partition === undefined || parameter === undefined
        ? []
        : [{ value: lease, parameter, partition }];
    });
    const cursors = method.parameters.filter((_parameter, index) =>
      this.#same(this.#syntax.localValue(invoked.arguments[index]), cursor),
    );
    const [lease] = leases;
    const [input] = cursors;
    if (
      lease === undefined ||
      input === undefined ||
      leases.length !== 1 ||
      cursors.length !== 1 ||
      this.#replaced(consumer, [lease.value, cursor], invoked)
    )
      return undefined;
    const scope = { declaration: lease.parameter, path: lease.partition };
    const supplied = { declaration: input, path: [] };
    const candidates = this.#queries(method.body).flatMap(({ site, row, statement }) => {
      const query = this.#keyset(site, row, read.database, scope, supplied, active, run);
      if (query === undefined) return [];
      const next = method.body?.statements[method.body.statements.indexOf(statement) + 1];
      if (next === undefined || !ts.isIfStatement(next)) return [];
      const block = this.#onMissing(next, row);
      if (block === undefined || !ts.isBlock(block)) return [];
      const leaseParameter = { declaration: lease.parameter, path: [] };
      return this.#calls(block).flatMap((write) => {
        if (
          this.#replaced(method, [leaseParameter, supplied], write) ||
          this.#syntax.changesLease(method.body ?? block, row, site, write)
        )
          return [];
        const schedule = this.#schedule(write, gate, query, leaseParameter, next);
        return schedule === undefined
          ? []
          : [
              {
                ...this.#branch(gate, query, schedule, lease.partition),
                kind: 'delegate' as const,
                dispatch: invoked,
                position: query.position,
              },
            ];
      });
    });
    return candidates.length === 1 ? candidates[0] : undefined;
  }

  #keyset(
    site: ts.CallExpression,
    row: ts.Identifier,
    database: ts.Expression,
    scope: DrizzleLocalValue,
    cursor: DrizzleLocalValue,
    active: DrizzleTable,
    run: DrizzleTable,
  ): (CursorQuery & { readonly position: RowPath }) | undefined {
    const { receiver, calls: clauses } = this.#syntax.chain(site);
    const [select, from, where, sort, limit] = clauses;
    const reference = this.#tableReference(site);
    const relation = reference === undefined ? undefined : this.#syntax.relationNamed(reference);
    const condition = where?.node.arguments[0];
    if (
      clauses.map(({ name }) => name).join('.') !== 'select.from.where.orderBy.limit.get' ||
      select?.node.arguments.length !== 0 ||
      from?.node.arguments.length !== 1 ||
      where?.node.arguments.length !== 1 ||
      sort?.node.arguments.length !== 1 ||
      limit?.node.arguments.length !== 1 ||
      this.#syntax.literal(limit.node.arguments[0]) !== 1 ||
      site.arguments.length !== 0 ||
      relation === undefined ||
      condition === undefined ||
      !this.#syntax.sameValue(database, receiver)
    )
      return undefined;
    const order = this.#syntax.column(sort.node.arguments[0], relation);
    const prefixes: string[] = [];
    let partition = false;
    let position: RowPath | undefined;
    for (const term of this.#syntax.split(condition, 'and')) {
      const [left, right] = this.#syntax.operands(term, 'eq', 2);
      const column = this.#syntax.column(left, relation);
      if (
        column !== undefined &&
        this.#same(this.#syntax.localValue(right), scope) &&
        this.#referencesRun(relation, column, active, run) &&
        !partition
      ) {
        prefixes.push(column);
        partition = true;
      } else if (column !== undefined && this.#syntax.literal(right) !== undefined) {
        prefixes.push(column);
      } else {
        const [after, value] = this.#syntax.operands(term, 'gt', 2);
        const offset = this.#syntax.localValue(value);
        if (
          order === undefined ||
          this.#syntax.column(after, relation) !== order ||
          position !== undefined ||
          offset?.declaration !== cursor.declaration ||
          offset.path.length === 0
        )
          return undefined;
        position = offset.path;
      }
    }
    if (!partition || position === undefined || order === undefined) return undefined;
    const key = this.#syntax.uniqueBy(relation, [...prefixes, order]);
    return key === undefined ? undefined : { row, site, condition, key, position };
  }

  #schedule(
    write: ts.CallExpression,
    gate: CursorGate,
    query: CursorQuery,
    lease: DrizzleLocalValue,
    outerGuard?: ts.IfStatement,
  ): CursorSchedule | undefined {
    if (
      !this.#same(this.#syntax.localValue(write.arguments[0]), lease) ||
      write.arguments.some(ts.isSpreadElement)
    )
      return undefined;
    const candidates = write.arguments.flatMap((callback, callbackIndex) => {
      if (!ts.isArrowFunction(callback)) return [];
      const guard =
        outerGuard ?? (ts.isBlock(callback.body) ? callback.body.statements[0] : undefined);
      const body = this.#onMissing(guard, query.row);
      if (body === undefined || guard === undefined || !ts.isIfStatement(guard)) return [];
      const output = outerGuard === undefined ? body : callback.body;
      const last = ts.isBlock(output) ? output.statements.at(-1) : output;
      const expression = last !== undefined && ts.isReturnStatement(last) ? last.expression : last;
      let value = expression;
      while (value !== undefined && ts.isParenthesizedExpression(value)) value = value.expression;
      if (
        value === undefined ||
        !ts.isObjectLiteralExpression(value) ||
        (ts.isBlock(output) &&
          output.statements.slice(0, -1).some((step) => !ts.isExpressionStatement(step)))
      )
        return [];
      const phase = this.#syntax.literal(this.#syntax.properties(value)?.get(gate.field));
      return phase === undefined || phase === gate.phase
        ? []
        : [{ write, callback, callbackIndex, produced: value, missing: guard.expression }];
    });
    return candidates.length === 1 ? candidates[0] : undefined;
  }

  #onMissing(test: ts.Statement | undefined, row: ts.Identifier): ts.Statement | undefined {
    if (
      test === undefined ||
      !ts.isIfStatement(test) ||
      test.elseStatement !== undefined ||
      !ts.isPrefixUnaryExpression(test.expression) ||
      test.expression.operator !== ts.SyntaxKind.ExclamationToken ||
      !this.#syntax.sameLocalValue(test.expression.operand, row)
    )
      return undefined;
    return test.thenStatement;
  }

  #branch(
    gate: CursorGate,
    query: CursorQuery,
    schedule: CursorSchedule,
    partition: RowPath,
  ): CursorBranch {
    return {
      ...schedule,
      partition,
      field: gate.field,
      phase: gate.phase,
      conditions: [gate.condition, query.condition, schedule.missing],
      evidence: [query.site, query.key],
    };
  }

  #queries(
    body: ts.Block,
  ): { statement: ts.VariableStatement; row: ts.Identifier; site: ts.CallExpression }[] {
    return [...this.#reachable(body)]
      .filter(ts.isVariableStatement)
      .flatMap((statement) =>
        statement.declarationList.declarations.flatMap((declaration) =>
          this.#syntax.isConst(declaration) &&
          ts.isIdentifier(declaration.name) &&
          declaration.initializer !== undefined &&
          ts.isCallExpression(declaration.initializer)
            ? [{ statement, row: declaration.name, site: declaration.initializer }]
            : [],
        ),
      );
  }

  #calls(body: ts.Block): readonly ts.CallExpression[] {
    const calls: ts.CallExpression[] = [];
    for (const step of this.#reachable(body)) {
      if (ts.isExpressionStatement(step) && ts.isCallExpression(step.expression))
        calls.push(step.expression);
    }
    return calls;
  }

  *#reachable(body: ts.Block | undefined): Iterable<ts.Statement> {
    for (const statement of body?.statements ?? []) {
      if (this.#syntax.terminates(statement)) break;
      yield statement;
    }
  }

  #tableReference(call: ts.CallExpression): ts.Identifier | undefined {
    const source = this.#syntax.chain(call).calls[1]?.node.arguments[0];
    return source !== undefined && ts.isIdentifier(source) ? source : undefined;
  }

  #referencesRun(
    table: DrizzleRelation,
    column: string,
    active: DrizzleTable,
    run: DrizzleTable,
  ): boolean {
    const target = this.#syntax.foreignPrimary(table, column);
    return target?.declaration === active.declaration || target?.declaration === run.declaration;
  }

  #partition(row: DrizzleLocalValue, lease: DrizzleLocalValue | undefined): RowPath | undefined {
    return lease?.declaration === row.declaration &&
      lease.path.length < row.path.length &&
      lease.path.every((part, index) => row.path[index] === part)
      ? row.path.slice(lease.path.length)
      : undefined;
  }

  #same(first: DrizzleLocalValue | undefined, second: DrizzleLocalValue): boolean {
    return (
      first?.declaration === second.declaration &&
      first.path.length === second.path.length &&
      first.path.every((part, index) => second.path[index] === part)
    );
  }

  #replaced(
    method: ts.MethodDeclaration,
    values: readonly DrizzleLocalValue[],
    use: ts.Node,
  ): boolean {
    return values.some((value) => this.#syntax.changesLocal(method, value, use));
  }
}
