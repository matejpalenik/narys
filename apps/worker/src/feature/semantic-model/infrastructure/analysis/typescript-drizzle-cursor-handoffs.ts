import ts from 'typescript';
import type { DrizzleHandoffSites } from './typescript-drizzle-work-claims';
import {
  TypeScriptDrizzleCursorBranches,
  type DrizzleCursorBranch,
} from './typescript-drizzle-cursor-branches';
import {
  TypeScriptDrizzleCursorPhases,
  type DrizzleCursorDispatch,
} from './typescript-drizzle-cursor-phases';
import {
  TypeScriptDrizzleOrderedReceipts,
  type OrderedReceiptDelivery,
  type OrderedReceiptRead,
} from './typescript-drizzle-ordered-receipts';
import type {
  DrizzleInsert,
  DrizzleCursorRead,
  DrizzleLocalValue,
  DrizzleTable,
  RowPath,
  TypeScriptDrizzleSyntax,
} from './typescript-drizzle-syntax';

interface CursorCallback {
  readonly invocation: ts.CallExpression;
  readonly ingress: ts.CallExpression;
  readonly target: ts.ArrowFunction;
}

interface CursorHandoff {
  readonly table: DrizzleTable;
  readonly keys: readonly string[];
  readonly discriminator?: readonly string[];
  readonly write: ts.CallExpression;
  readonly admission: ts.CallExpression;
  readonly claim: ts.CallExpression;
  readonly dispatch: ts.CallExpression;
  readonly condition: ts.Expression;
  readonly eligibility: ts.Expression;
  readonly evidence: readonly ts.Node[];
  readonly dispatchConditions?: readonly ts.Expression[];
  readonly callbackDispatch?: CursorCallback & {
    readonly produced: ts.ObjectLiteralExpression;
    readonly consumed: readonly (ts.CallExpression | ts.ObjectLiteralExpression)[];
  };
  readonly scheduledContinuation?: {
    readonly producer: CursorCallback;
    readonly receiver: CursorCallback;
    readonly produced: ts.ObjectLiteralExpression;
    readonly consumed: readonly (ts.CallExpression | ts.ObjectLiteralExpression)[];
  };
}

type CursorWriter = Pick<
  OrderedReceiptRead,
  'consumer' | 'database' | 'position' | 'positionColumn'
> &
  Pick<OrderedReceiptDelivery, 'write' | 'callbackIndex'>;

type ReceiptWriteFence = {
  readonly guard: ts.PrefixUnaryExpression;
  readonly condition: ts.CallExpression;
  readonly advance: ts.CallExpression;
  readonly transaction: ts.CallExpression;
  readonly apply: ts.CallExpression;
  readonly body: ts.Block;
  readonly tx: ts.ParameterDeclaration | undefined;
  readonly lease: ts.ParameterDeclaration;
  readonly writer: ts.MethodDeclaration;
};

/** Proves durable receipt delivery and phase continuation under the same run's lease fence. */
export class TypeScriptDrizzleCursorHandoffs {
  readonly #ordered: TypeScriptDrizzleOrderedReceipts;
  readonly #phases: TypeScriptDrizzleCursorPhases;
  readonly #branchStages: TypeScriptDrizzleCursorBranches;
  readonly #syntax: TypeScriptDrizzleSyntax;

  public constructor(syntax: TypeScriptDrizzleSyntax) {
    this.#syntax = syntax;

    this.#ordered = new TypeScriptDrizzleOrderedReceipts(syntax);
    this.#phases = new TypeScriptDrizzleCursorPhases(syntax);
    this.#branchStages = new TypeScriptDrizzleCursorBranches(syntax, this.#ordered);
  }

  public proveReceipt(input: DrizzleHandoffSites): CursorHandoff | undefined {
    const matches: CursorHandoff[] = [];
    const writes = input.writes.flatMap((call) => this.#syntax.present(this.#syntax.insert(call)));
    for (const declaration of input.tables) {
      const table = this.#syntax.table(declaration);
      if (table === undefined) continue;
      for (const consumer of input.consumers) {
        for (const claim of input.claims) {
          const read = this.#ordered.read(claim, table, consumer);
          if (read === undefined) continue;
          for (const entry of input.entries) {
            const delivery = this.#ordered.deliver(read, entry, table);
            if (delivery === undefined) continue;
            for (const write of writes) {
              if (!this.#syntax.names(write.table, table.variable)) continue;
              const proof = this.#correlate(table, write, read, delivery);
              if (proof !== undefined) matches.push(proof);
            }
          }
        }
      }
    }
    return matches.length === 1 ? matches[0] : undefined;
  }

  public proveContinuation(
    input: DrizzleHandoffSites,
    work: readonly ts.PropertyAssignment[],
  ): CursorHandoff | undefined {
    if (work.length === 0) return undefined;
    const matches: CursorHandoff[] = [];
    for (const claim of input.claims) {
      const read = this.#syntax.cursorRead(claim);
      if (read === undefined || !input.tables.includes(read.table.declaration)) continue;
      const active = this.#syntax.foreignPrimary(read.table, read.table.primary);
      const run =
        active === undefined ? undefined : this.#syntax.foreignPrimary(active, active.primary);
      if (active === undefined || run === undefined) continue;
      for (const consumer of input.consumers) {
        if (!ts.isClassDeclaration(consumer.parent)) continue;
        const reader = {
          consumer,
          database: read.database,
          position: read.table,
          positionColumn: read.column,
        };
        const branches = this.#branchStages.branches(read, consumer, active, run);
        const phases = [
          ...this.#phases.dispatches(read, consumer, work, active, run, branches),
          ...this.#resumeReceipts(read, consumer.parent, work, branches),
        ];
        for (const phase of phases) {
          const fence = this.#writeFence(
            { ...reader, write: phase.write, callbackIndex: phase.index },
            phase.partition,
          );
          if (fence === undefined || !input.writes.includes(fence.advance)) continue;
          const earlier = phase.earlier;
          const priorWriter =
            earlier === undefined
              ? undefined
              : this.#writeFence(
                  { ...reader, write: earlier.write, callbackIndex: earlier.callbackIndex },
                  phase.partition,
                );
          if (
            earlier !== undefined &&
            (priorWriter?.advance !== fence.advance || priorWriter.apply !== fence.apply)
          )
            continue;
          for (const entry of input.entries) {
            const outer = this.#syntax.returnedMethod(entry)?.parent;
            if (outer === undefined || !ts.isClassDeclaration(outer)) continue;
            const wiring = this.#wiring(
              outer,
              consumer.parent,
              consumer,
              read.database,
              fence.condition.expression,
              { entry },
            );
            const current =
              wiring === undefined
                ? undefined
                : this.#current(wiring.callback, active, run, phase.partition);
            if (current === undefined || wiring === undefined) continue;
            const release = this.#release(fence, active, current.condition, phase.partition);
            const primary = read.table.columns.get(read.table.primary);
            if (release === undefined || primary === undefined) continue;
            const callback = {
              invocation: fence.apply,
              ingress: phase.write,
              target: phase.callback,
            };
            const outcome = { produced: phase.produced, consumed: phase.effects };
            const [field, value] = phase.phase;
            matches.push({
              table: read.table,
              keys: [...new Set([primary, ...current.keys, ...(phase.positionKeys ?? [])])].sort(),
              discriminator: [
                `${field}=${typeof value === 'string' ? "'" + value.replaceAll("'", "''") + "'" : value}`,
              ],
              write: fence.advance,
              admission: fence.transaction,
              claim,
              condition: read.condition,
              dispatch: phase.dispatch,
              eligibility: fence.guard,
              dispatchConditions: phase.conditions,
              ...(earlier === undefined
                ? { callbackDispatch: { ...callback, ...outcome } }
                : {
                    scheduledContinuation: {
                      producer: {
                        invocation: fence.apply,
                        ingress: earlier.write,
                        target: earlier.callback,
                      },
                      receiver: callback,
                      ...outcome,
                    },
                  }),
              evidence: [
                active.declaration,
                run.declaration,
                wiring.construction,
                current.query,
                current.condition,
                current.scope,
                ...phase.evidence,
                release,
                ...fence.transaction.arguments.slice(1),
              ],
            });
          }
        }
      }
    }
    return matches.length === 1 ? matches[0] : undefined;
  }

  #resumeReceipts(
    cursor: DrizzleCursorRead,
    owner: ts.ClassDeclaration,
    work: readonly ts.PropertyAssignment[],
    branches: readonly DrizzleCursorBranch[],
  ): readonly DrizzleCursorDispatch[] {
    const encoding = this.#syntax.jsonColumn(cursor.table, cursor.column);
    if (encoding === undefined) return [];
    const resumes: DrizzleCursorDispatch[] = [];
    for (const branch of branches) {
      if (branch.kind !== 'receipt' || !ts.isBlock(branch.callback.body)) continue;
      const { read, table } = branch;
      const positionKeys = read.orderedColumns.flatMap((column) =>
        this.#syntax.present(table.columns.get(column)),
      );
      if (positionKeys.length !== read.orderedColumns.length) continue;
      for (const statement of branch.callback.body.statements) {
        if (this.#syntax.terminates(statement)) break;
        if (!ts.isIfStatement(statement)) continue;
        const first = ts.isBlock(statement.thenStatement)
          ? statement.thenStatement.statements[0]
          : statement.thenStatement;
        if (
          first === undefined ||
          !ts.isExpressionStatement(first) ||
          !ts.isCallExpression(first.expression)
        )
          continue;
        const delivery = this.#ordered.deliver(read, first.expression, table);
        const produced = delivery?.nextPosition.expression;
        if (
          delivery?.write !== branch.write ||
          delivery.callbackIndex !== branch.callbackIndex ||
          produced === undefined ||
          !ts.isObjectLiteralExpression(produced) ||
          !work.some((property) => property.parent === produced)
        )
          continue;
        const stored = this.#effect(delivery.dispatch, owner);
        if (stored === undefined) continue;
        resumes.push({
          write: branch.write,
          callback: branch.callback,
          index: branch.callbackIndex,
          dispatch: branch.write,
          partition: branch.partition,
          phase: read.phase,
          positionKeys,
          produced,
          effects: [produced, branch.produced],
          conditions: [read.branch.expression, read.condition],
          evidence: [
            encoding,
            ...branch.evidence,
            ...branch.conditions,
            delivery.decoder,
            delivery.guard,
            delivery.dispatch,
            delivery.nextPosition,
            ...stored,
          ],
          earlier: branch,
        });
      }
    }
    return resumes;
  }

  #correlate(
    table: DrizzleTable,
    write: DrizzleInsert,
    read: OrderedReceiptRead,
    delivery: OrderedReceiptDelivery,
  ): CursorHandoff | undefined {
    const active = this.#syntax.foreignPrimary(table, read.partitionColumn);
    const positionParent = this.#syntax.foreignPrimary(read.position, read.position.primary);
    const run =
      active === undefined ? undefined : this.#syntax.foreignPrimary(active, active.primary);
    const consumer = read.consumer.parent;
    const transaction = this.#syntax.transaction(write.call);
    const writer =
      transaction === undefined ? undefined : this.#syntax.returnedMethod(transaction.call);
    const producer = writer?.parent;
    const savedPartition = this.#syntax.localValue(write.values.get(read.partitionColumn));
    const partition = this.#relative(read.partition, delivery.lease);
    if (
      active === undefined ||
      positionParent?.declaration !== active.declaration ||
      run === undefined ||
      !ts.isClassDeclaration(consumer) ||
      producer === undefined ||
      !ts.isClassDeclaration(producer) ||
      transaction === undefined ||
      writer === undefined ||
      savedPartition === undefined ||
      partition === undefined ||
      savedPartition.declaration.parent !== writer ||
      !ts.isIdentifier(write.receiver) ||
      write.receiver.text !== transaction.parameter ||
      !this.#direct(write.call, transaction.body) ||
      ![table.primary, ...read.orderedColumns, delivery.payloadColumn].every((field) =>
        write.values.has(field),
      )
    )
      return undefined;

    const fence = this.#writeFence({ ...read, ...delivery }, partition);
    if (fence === undefined) return undefined;
    const wiring = this.#wiring(
      producer,
      consumer,
      read.consumer,
      read.database,
      fence.condition.expression,
      { producerTransaction: transaction.call },
    );
    if (wiring === undefined) return undefined;
    const current = this.#current(wiring.callback, active, run, partition);
    if (current === undefined) return undefined;
    const admission = this.#admission(
      write.call,
      transaction.body,
      active,
      current.activeMethod,
      savedPartition,
      partition,
    );
    const effect = this.#effect(delivery.dispatch, consumer);
    if (
      admission === undefined ||
      effect === undefined ||
      this.#syntax.changesLocal(writer, savedPartition, write.call)
    )
      return undefined;

    const keys = [read.partitionColumn, ...read.orderedColumns].map((field) =>
      table.columns.get(field),
    );
    if (keys.some((key) => key === undefined)) return undefined;
    return {
      table,
      keys: [
        ...new Set([...keys.flatMap((key) => this.#syntax.present(key)), ...current.keys]),
      ].sort(),
      write: write.call,
      admission: transaction.call,
      claim: read.claim,
      dispatch: delivery.dispatch,
      condition: read.condition,
      eligibility: fence.guard,
      evidence: [
        active.declaration,
        run.declaration,
        read.position.declaration,
        read.constraint,
        read.lookup,
        read.branch.expression,
        ...transaction.call.arguments.slice(1),
        admission.query,
        admission.guard,
        wiring.construction,
        current.query,
        current.condition,
        current.scope,
        delivery.decoder,
        delivery.guard,
        delivery.nextPosition,
        fence.condition,
        fence.advance,
        ...fence.transaction.arguments.slice(1),
        ...effect,
      ],
    };
  }

  #effect(dispatch: ts.CallExpression, owner: ts.ClassDeclaration): readonly ts.Node[] | undefined {
    const handler = this.#syntax.privateMethod(dispatch, owner);
    const [tx, scope, fragment] = handler?.parameters ?? [];
    if (handler === undefined || tx === undefined || scope === undefined || fragment === undefined)
      return undefined;
    const direct = this.#persistedFragment(handler, tx, scope, fragment);
    if (direct !== undefined) return [direct];
    for (const statement of handler.body?.statements ?? []) {
      if (ts.isReturnStatement(statement) || ts.isThrowStatement(statement)) break;
      if (
        !ts.isForOfStatement(statement) ||
        statement.awaitModifier !== undefined ||
        !ts.isVariableDeclarationList(statement.initializer) ||
        !ts.isExpressionStatement(statement.statement)
      )
        continue;
      const [element] = statement.initializer.declarations;
      const input = this.#syntax.localValue(statement.expression);
      const call = statement.statement.expression;
      if (
        input?.declaration !== fragment ||
        element === undefined ||
        !this.#syntax.isConst(element) ||
        !ts.isCallExpression(call) ||
        !this.#parameter(call.arguments[0], tx) ||
        !this.#parameter(call.arguments[1], scope) ||
        [tx, scope, fragment].some((declaration) =>
          this.#syntax.changesLocal(handler, { declaration, path: [] }, call),
        )
      )
        continue;
      const sink = this.#syntax.privateMethod(call, owner);
      const fragmentPosition = call.arguments.findIndex((argument) =>
        this.#value(argument, element),
      );
      const [targetTx, targetScope] = sink?.parameters ?? [];
      const targetFragment = sink?.parameters[fragmentPosition];
      if (
        sink === undefined ||
        targetTx === undefined ||
        targetScope === undefined ||
        targetFragment === undefined ||
        call.arguments.length !== sink.parameters.length
      )
        continue;
      const mutation = this.#persistedFragment(sink, targetTx, targetScope, targetFragment);
      if (mutation !== undefined) return [statement.expression, call, mutation];
    }
    return undefined;
  }

  #persistedFragment(
    method: ts.MethodDeclaration,
    tx: ts.ParameterDeclaration,
    scope: ts.ParameterDeclaration,
    fragment: ts.ParameterDeclaration,
  ): ts.CallExpression | undefined {
    for (const statement of method.body?.statements ?? []) {
      if (ts.isThrowStatement(statement)) break;
      const expression =
        ts.isExpressionStatement(statement) || ts.isReturnStatement(statement)
          ? statement.expression
          : undefined;
      if (expression !== undefined && ts.isCallExpression(expression)) {
        const insert = this.#syntax.insert(expression, { allowConflict: true });
        if (
          insert !== undefined &&
          this.#parameter(insert.receiver, tx) &&
          this.#syntax.definesTable(insert.table) &&
          [...insert.values.values()].some((value) => this.#parameter(value, scope)) &&
          [...insert.values.values()].some((value) => this.#parameter(value, fragment)) &&
          [tx, scope, fragment].every(
            (declaration) =>
              !this.#syntax.changesLocal(method, { declaration, path: [] }, expression),
          )
        )
          return expression;
      }
      if (ts.isReturnStatement(statement)) break;
    }
    return undefined;
  }

  #writeFence(input: CursorWriter, partition: RowPath): ReceiptWriteFence | undefined {
    const owner = input.consumer.parent;
    const method = this.#syntax.privateMethod(input.write, owner);
    const [lease] = method?.parameters ?? [];
    const callback = method?.parameters[input.callbackIndex];
    const [only] = method?.body?.statements ?? [];
    const call =
      only !== undefined && ts.isExpressionStatement(only) && ts.isCallExpression(only.expression)
        ? only.expression
        : undefined;
    const action = call?.arguments[0];
    if (
      method?.body?.statements.length !== 1 ||
      lease === undefined ||
      callback === undefined ||
      action === undefined ||
      !ts.isArrowFunction(action) ||
      !ts.isBlock(action.body) ||
      call === undefined ||
      !ts.isPropertyAccessExpression(call.expression) ||
      !this.#syntax.sameValue(input.database, call.expression.expression)
    )
      return undefined;
    const [gate, result, advance] = action.body.statements;
    const [transaction] = action.parameters;
    const condition = gate === undefined ? undefined : this.#rejected(gate, true);
    if (
      condition === undefined ||
      !ts.isPrefixUnaryExpression(condition) ||
      condition.operator !== ts.SyntaxKind.ExclamationToken ||
      !ts.isCallExpression(condition.operand) ||
      !this.#invocation(condition.operand, [transaction, lease]) ||
      !ts.isPropertyAccessExpression(condition.operand.expression) ||
      condition.operand.expression.expression.kind !== ts.SyntaxKind.ThisKeyword ||
      result === undefined ||
      !ts.isVariableStatement(result) ||
      result.declarationList.declarations.length !== 1 ||
      advance === undefined ||
      !ts.isIfStatement(advance) ||
      advance.elseStatement !== undefined
    )
      return undefined;
    const query = this.#syntax.transaction(condition.operand);
    const [next] = result.declarationList.declarations;
    const assignment = next?.initializer;
    const step = advance.thenStatement;
    if (
      query === undefined ||
      query.call !== call ||
      assignment === undefined ||
      !ts.isCallExpression(assignment) ||
      next === undefined ||
      !this.#syntax.isConst(next) ||
      !ts.isIdentifier(next.name) ||
      !this.#invocation(assignment, [transaction]) ||
      !this.#parameter(assignment.expression, callback) ||
      !this.#syntax.sameLocalValue(advance.expression, next.name) ||
      !ts.isExpressionStatement(step) ||
      !ts.isCallExpression(step.expression)
    )
      return undefined;
    const { receiver, calls } = this.#syntax.chain(step.expression);
    const [insert, values, conflict] = calls;
    const updates = this.#syntax.properties(values?.node.arguments[0]);
    const options = this.#syntax.properties(conflict?.node.arguments[0]);
    const set = this.#syntax.properties(options?.get('set'));
    if (
      calls.map(({ name }) => name).join('.') !== 'insert.values.onConflictDoUpdate.run' ||
      !this.#parameter(receiver, transaction) ||
      !this.#sameTable(insert?.node.arguments[0], input.position) ||
      updates?.size !== 2 ||
      options?.size !== 2 ||
      set?.size !== 1 ||
      this.#syntax.column(options.get('target'), input.position) !== input.position.primary ||
      !this.#value(updates.get(input.position.primary), lease, partition) ||
      !this.#value(updates.get(input.positionColumn), next) ||
      !this.#value(set.get(input.positionColumn), next)
    )
      return undefined;
    return {
      guard: condition,
      condition: condition.operand,
      advance: step.expression,
      transaction: call,
      apply: assignment,
      body: action.body,
      tx: transaction,
      lease,
      writer: method,
    };
  }

  #release(
    fence: ReceiptWriteFence,
    active: DrizzleTable,
    condition: ts.Expression,
    partition: RowPath,
  ): ts.CallExpression | undefined {
    if (fence.body.statements.length !== 4) return undefined;
    const step = fence.body.statements[3];
    if (
      step === undefined ||
      !ts.isExpressionStatement(step) ||
      !ts.isCallExpression(step.expression)
    )
      return undefined;
    const { receiver, calls } = this.#syntax.chain(step.expression);
    const [update, set, where] = calls;
    const [key, identity] = this.#syntax.operands(where?.node.arguments[0], 'eq', 2);
    const values = this.#syntax.properties(set?.node.arguments[0]);
    if (
      calls.map(({ name }) => name).join('.') !== 'update.set.where.run' ||
      !this.#parameter(receiver, fence.tx) ||
      !this.#sameTable(update?.node.arguments[0], active) ||
      values === undefined ||
      this.#syntax.column(key, active) !== active.primary ||
      !this.#value(identity, fence.lease, partition)
    )
      return undefined;
    const locked = this.#syntax.split(condition, 'and').flatMap((term) => {
      const [token] = this.#syntax.operands(term, 'eq', 2);
      const [expiry] = this.#syntax.operands(term, 'gt', 2);
      const field = this.#syntax.column(token ?? expiry, active);
      return field !== undefined && active.nullable.has(field) ? [field] : [];
    });
    if (
      locked.length < 2 ||
      locked.some((field) => values.get(field)?.kind !== ts.SyntaxKind.NullKeyword)
    )
      return undefined;
    const due = [...values].filter(([field]) => !locked.includes(field));
    const [next] = due;
    return due.length === 1 &&
      next !== undefined &&
      active.columns.has(next[0]) &&
      next[0] !== active.primary &&
      this.#parameter(next[1], fence.writer?.parameters[1])
      ? step.expression
      : undefined;
  }

  #wiring(
    producer: ts.ClassDeclaration,
    consumer: ts.ClassDeclaration,
    method: ts.MethodDeclaration,
    db: ts.Expression,
    fence: ts.Expression,
    ingress: {
      readonly producerTransaction?: ts.CallExpression;
      readonly entry?: ts.CallExpression;
    },
  ): { construction: ts.NewExpression; callback: ts.MethodDeclaration } | undefined {
    const readerDatabase = this.#readonlyDependency(consumer, db);
    const readerFence = this.#readonlyDependency(consumer, fence);
    const writerExpression = ingress.producerTransaction?.expression;
    const producerDatabase =
      writerExpression !== undefined && ts.isPropertyAccessExpression(writerExpression)
        ? writerExpression.expression
        : undefined;
    if (
      readerDatabase === undefined ||
      readerFence === undefined ||
      (ingress.producerTransaction !== undefined && producerDatabase === undefined) ||
      !ts.isIdentifier(method.name)
    )
      return undefined;
    const matches = producer.members.filter(ts.isMethodDeclaration).flatMap((member) => {
      const [rest] = member.parameters;
      const [statement] = member.body?.statements ?? [];
      const call =
        statement !== undefined && ts.isReturnStatement(statement)
          ? statement.expression
          : undefined;
      if (
        member.body?.statements.length !== 1 ||
        rest === undefined ||
        member.parameters.length !== 1 ||
        rest.dotDotDotToken === undefined ||
        !ts.isIdentifier(rest.name) ||
        call === undefined ||
        (ingress.entry !== undefined && call !== ingress.entry) ||
        !ts.isCallExpression(call) ||
        !ts.isPropertyAccessExpression(call.expression) ||
        call.expression.name.text !== method.name.getText() ||
        !ts.isNewExpression(call.expression.expression)
      )
        return [];
      const construction = call.expression.expression;
      const [spread] = call.arguments;
      const allocated = construction.expression;
      const allocatedDb = construction.arguments?.[readerDatabase];
      const arrow = construction.arguments?.[readerFence];
      if (
        !ts.isIdentifier(allocated) ||
        this.#syntax.classNamed(allocated) !== consumer ||
        allocatedDb === undefined ||
        this.#readonlyDependency(producer, allocatedDb) === undefined ||
        (producerDatabase !== undefined &&
          !this.#syntax.sameValue(allocatedDb, producerDatabase)) ||
        spread === undefined ||
        !ts.isSpreadElement(spread) ||
        call.arguments.length !== 1 ||
        !this.#syntax.sameLocalValue(spread.expression, rest.name) ||
        arrow === undefined ||
        !ts.isArrowFunction(arrow) ||
        !ts.isCallExpression(arrow.body) ||
        arrow.parameters.length !== 2 ||
        !this.#invocation(arrow.body, arrow.parameters)
      )
        return [];
      const callback = this.#syntax.privateMethod(arrow.body, producer);
      return callback === undefined ? [] : [{ construction, callback }];
    });
    return matches.length === 1 ? matches[0] : undefined;
  }

  #current(
    method: ts.MethodDeclaration,
    active: DrizzleTable,
    run: DrizzleTable,
    partition: RowPath,
  ):
    | {
        activeMethod: ts.MethodDeclaration;
        query: ts.CallExpression;
        keys: string[];
        condition: ts.Expression;
        scope: ts.Expression;
      }
    | undefined {
    const returned = this.#returned(method);
    const [tx, lease] = method.parameters;
    if (
      returned === undefined ||
      !ts.isCallExpression(returned) ||
      !this.#syntax.sameIdentifier(returned.expression, 'Boolean') ||
      returned.arguments.length !== 1 ||
      !ts.isClassDeclaration(method.parent)
    )
      return undefined;
    const query = returned.arguments[0];
    if (query === undefined || !ts.isCallExpression(query)) return undefined;
    const { receiver, calls } = this.#syntax.chain(query);
    const [select, from, join, where] = calls;
    const workspaceRef = join?.node.arguments[0];
    const workspace =
      workspaceRef !== undefined && ts.isIdentifier(workspaceRef)
        ? this.#syntax.tableNamed(workspaceRef)
        : undefined;
    const gate = where?.node.arguments[0];
    const ownership = join?.node.arguments[1];
    if (
      calls.map(({ name }) => name).join('.') !== 'select.from.innerJoin.where.get' ||
      !this.#parameter(receiver, tx) ||
      !this.#sameTable(from?.node.arguments[0], active) ||
      workspace === undefined ||
      select?.node.arguments.length !== 1 ||
      from?.node.arguments.length !== 1 ||
      join?.node.arguments.length !== 2 ||
      where?.node.arguments.length !== 1 ||
      query.arguments.length !== 0 ||
      gate === undefined ||
      ownership === undefined ||
      !ts.isCallExpression(gate) ||
      !ts.isCallExpression(ownership) ||
      !this.#invocation(gate, [lease]) ||
      !this.#invocation(ownership, [lease])
    )
      return undefined;
    const activeMethod = this.#syntax.privateMethod(gate, method.parent);
    const scopeMethod = this.#syntax.privateMethod(ownership, method.parent);
    const condition = activeMethod === undefined ? undefined : this.#returned(activeMethod);
    const scope = scopeMethod === undefined ? undefined : this.#returned(scopeMethod);
    if (
      condition === undefined ||
      scope === undefined ||
      activeMethod === undefined ||
      scopeMethod === undefined ||
      !this.#active(condition, activeMethod.parameters[0], active, partition)
    )
      return undefined;

    const keys: string[] = [];
    let owner = false;
    let revision = false;
    let other = false;
    let pending = false;
    for (const term of this.#syntax.split(scope, 'and')) {
      const [left, right] = this.#syntax.operands(term, 'eq', 2);
      const column = this.#syntax.column(left, workspace);
      const source = this.#syntax.localValue(right);
      const corresponding = source?.path.at(-1);
      if (
        column === undefined ||
        source === undefined ||
        source.declaration !== scopeMethod.parameters[0] ||
        corresponding === undefined
      ) {
        const [empty] = this.#syntax.operands(term, 'isNull', 1);
        const field = this.#syntax.column(empty, workspace);
        if (field === undefined || !workspace.nullable.has(field)) return undefined;
        pending = true;
        continue;
      }
      const physical = run.columns.get(corresponding);
      const samePinnedScope = partition
        .slice(0, -1)
        .every((field, index) => source.path[index] === field);
      if (
        column === workspace.primary &&
        physical !== undefined &&
        !run.nullable.has(corresponding) &&
        samePinnedScope &&
        this.#syntax.foreignPrimary(run, corresponding)?.declaration === workspace.declaration
      ) {
        owner = true;
        keys.push(physical);
      } else if (
        physical !== undefined &&
        corresponding !== run.primary &&
        !run.nullable.has(corresponding) &&
        samePinnedScope &&
        column !== workspace.primary &&
        !run.references.has(corresponding)
      ) {
        revision = true;
        keys.push(physical);
      } else if (source.path.length > 0) {
        other = true;
      }
    }
    return owner && revision && pending && other
      ? { activeMethod, query, keys, condition, scope }
      : undefined;
  }

  #active(
    condition: ts.Expression,
    parameter: ts.ParameterDeclaration | undefined,
    table: DrizzleTable,
    partition: RowPath,
  ): boolean {
    let identity = false;
    let token = false;
    let expiry = false;
    let incomplete = false;
    const used = new Set<string>();
    for (const term of this.#syntax.split(condition, 'and')) {
      const [left, right] = this.#syntax.operands(term, 'eq', 2);
      const equal = this.#syntax.column(left, table);
      const [range, time] = this.#syntax.operands(term, 'gt', 2);
      const expires = this.#syntax.column(range, table);
      const [empty] = this.#syntax.operands(term, 'isNull', 1);
      const pending = this.#syntax.column(empty, table);
      const field = equal ?? expires ?? pending;
      if (field === undefined || used.has(field)) return false;
      used.add(field);
      if (equal === table.primary && this.#value(right, parameter, partition)) identity = true;
      else if (
        equal !== undefined &&
        equal !== table.primary &&
        this.#relative(
          this.#syntax.localValue(right),
          parameter === undefined ? undefined : { declaration: parameter, path: [] },
        )?.length
      ) {
        if (table.nullable.has(equal)) token = true;
      } else if (
        expires !== undefined &&
        time !== undefined &&
        ts.isCallExpression(time) &&
        time.arguments.length === 0 &&
        this.#syntax.pathsMatch(time.expression, ['Date', 'now'])
      )
        expiry = true;
      else if (pending !== undefined && table.nullable.has(pending)) incomplete = true;
      else return false;
    }
    return identity && token && expiry && incomplete;
  }

  #admission(
    write: ts.CallExpression,
    body: ts.Block,
    active: DrizzleTable,
    method: ts.MethodDeclaration,
    partition: DrizzleLocalValue,
    path: RowPath,
  ): { query: ts.CallExpression; guard: ts.Expression } | undefined {
    const owner = method.parent;
    const matches = body.statements.filter(ts.isVariableStatement).flatMap((statement) =>
      statement.declarationList.declarations.flatMap((binding) => {
        const query = binding.initializer;
        const name = binding.name;
        if (
          !this.#syntax.isConst(binding) ||
          !ts.isIdentifier(name) ||
          query === undefined ||
          !ts.isCallExpression(query) ||
          query.getEnd() > write.getStart()
        )
          return [];
        const { receiver, calls } = this.#syntax.chain(query);
        const [, from, where] = calls;
        const filter = where?.node.arguments[0];
        if (
          calls.map(({ name }) => name).join('.') !== 'select.from.where.get' ||
          !ts.isArrowFunction(body.parent) ||
          !this.#parameter(receiver, body.parent.parameters[0]) ||
          !this.#sameTable(from?.node.arguments[0], active) ||
          filter === undefined ||
          !ts.isCallExpression(filter) ||
          this.#syntax.privateMethod(filter, owner) !== method ||
          filter.arguments.length !== 1 ||
          !this.#samePath(
            this.#relative(partition, this.#syntax.localValue(filter.arguments[0])),
            path,
          )
        )
          return [];
        const guard = body.statements
          .filter(
            (step) => step.getStart() > statement.getEnd() && step.getEnd() < write.getStart(),
          )
          .map((step) => this.#rejected(step, false))
          .find((test) => test !== undefined && this.#requiresRow(test, name));
        return guard === undefined ? [] : [{ query, guard }];
      }),
    );
    return matches.length === 1 ? matches[0] : undefined;
  }

  #requiresRow(test: ts.Expression, name: ts.Identifier): boolean {
    if (ts.isPrefixUnaryExpression(test) && test.operator === ts.SyntaxKind.ExclamationToken)
      return this.#syntax.sameLocalValue(test.operand, name);
    if (!ts.isBinaryExpression(test)) return false;
    if (test.operatorToken.kind === ts.SyntaxKind.BarBarToken)
      return this.#requiresRow(test.left, name) || this.#requiresRow(test.right, name);
    return (
      test.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken &&
      ts.isPropertyAccessExpression(test.left) &&
      (test.left.flags & ts.NodeFlags.OptionalChain) === 0 &&
      this.#missingWith(test.left.expression, name)
    );
  }

  #missingWith(candidate: ts.Expression, name: ts.Identifier): boolean {
    if (ts.isParenthesizedExpression(candidate))
      return this.#missingWith(candidate.expression, name);
    if (ts.isPropertyAccessChain(candidate) || ts.isCallChain(candidate))
      return this.#missingWith(candidate.expression, name);
    if (
      ts.isConditionalExpression(candidate) &&
      ts.isBinaryExpression(candidate.condition) &&
      candidate.condition.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
      this.#syntax.sameLocalValue(candidate.condition.right, name)
    )
      return this.#missingWith(candidate.whenFalse, name);
    if (!ts.isIdentifier(candidate)) return false;
    if (this.#syntax.sameLocalValue(candidate, name)) return true;
    const initial = this.#syntax.precedingConst(candidate, candidate.text);
    return initial !== undefined && this.#missingWith(initial, name);
  }

  #readonlyDependency(owner: ts.ClassDeclaration, expression: ts.Expression): number | undefined {
    if (
      !ts.isPropertyAccessExpression(expression) ||
      expression.expression.kind !== ts.SyntaxKind.ThisKeyword
    )
      return undefined;
    const [constructor, ...others] = owner.members.filter(ts.isConstructorDeclaration);
    const index = constructor?.parameters.findIndex(
      (parameter) =>
        this.#syntax.sameIdentifier(parameter.name, expression.name.text) &&
        parameter.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ReadonlyKeyword),
    );
    return others.length === 0 && index !== undefined && index >= 0 ? index : undefined;
  }

  #returned(method: ts.MethodDeclaration): ts.Expression | undefined {
    const statements = method.body?.statements;
    const terminal = statements?.at(-1);
    return terminal !== undefined &&
      ts.isReturnStatement(terminal) &&
      statements
        ?.slice(0, -1)
        .every(
          (statement) =>
            ts.isVariableStatement(statement) &&
            (statement.declarationList.flags & ts.NodeFlags.Const) !== 0,
        )
      ? terminal.expression
      : undefined;
  }

  #rejected(statement: ts.Statement, bare: boolean): ts.Expression | undefined {
    if (!ts.isIfStatement(statement) || statement.elseStatement !== undefined) return undefined;
    const terminal =
      ts.isBlock(statement.thenStatement) && statement.thenStatement.statements.length === 1
        ? statement.thenStatement.statements[0]
        : statement.thenStatement;
    return terminal !== undefined &&
      ts.isReturnStatement(terminal) &&
      (terminal.expression === undefined ||
        (!bare && terminal.expression.kind === ts.SyntaxKind.FalseKeyword))
      ? statement.expression
      : undefined;
  }

  #sameTable(expression: ts.Expression | undefined, table: DrizzleTable): boolean {
    return (
      expression !== undefined &&
      ts.isIdentifier(expression) &&
      this.#syntax.names(expression, table.variable)
    );
  }

  #direct(call: ts.CallExpression, body: ts.Block): boolean {
    return ts.isExpressionStatement(call.parent) && call.parent.parent === body;
  }

  #invocation(
    call: ts.CallExpression,
    inputs: readonly (ts.ParameterDeclaration | undefined)[],
  ): boolean {
    return (
      call.arguments.length === inputs.length &&
      inputs.every((entry, index) => this.#parameter(call.arguments[index], entry))
    );
  }

  #parameter(
    expression: ts.Expression | undefined,
    entry: ts.ParameterDeclaration | undefined,
  ): boolean {
    return this.#value(expression, entry);
  }

  #value(
    expression: ts.Expression | undefined,
    declaration: DrizzleLocalValue['declaration'] | undefined,
    path: RowPath = [],
  ): boolean {
    const found = this.#syntax.localValue(expression);
    return (
      found !== undefined && found.declaration === declaration && this.#samePath(found.path, path)
    );
  }

  #relative(
    value: DrizzleLocalValue | undefined,
    base: DrizzleLocalValue | undefined,
  ): RowPath | undefined {
    return value !== undefined &&
      base !== undefined &&
      value.declaration === base.declaration &&
      base.path.every((field, index) => value.path[index] === field)
      ? value.path.slice(base.path.length)
      : undefined;
  }

  #samePath(left: RowPath | undefined, right: RowPath): boolean {
    return left?.length === right.length && right.every((field, index) => left[index] === field);
  }
}
