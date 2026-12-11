import ts from 'typescript';
import type { DrizzleCursorBranch } from './typescript-drizzle-cursor-branches';
import type {
  DrizzleCursorRead,
  DrizzleLocalValue,
  DrizzleTable,
  RowPath,
  TypeScriptDrizzleSyntax,
} from './typescript-drizzle-syntax';

export interface DrizzleCursorDispatch {
  readonly write: ts.CallExpression;
  readonly callback: ts.ArrowFunction;
  readonly index: number;
  readonly dispatch: ts.CallExpression;
  readonly partition: RowPath;
  readonly phase: readonly [field: string, value: string | number];
  readonly produced: ts.ObjectLiteralExpression;
  readonly effects: readonly (ts.CallExpression | ts.ObjectLiteralExpression)[];
  readonly conditions: readonly ts.Expression[];
  readonly evidence: readonly ts.Node[];
  readonly earlier?: DrizzleCursorBranch;
  readonly positionKeys?: readonly string[];
}

interface CursorHandler {
  readonly method: ts.MethodDeclaration;
  readonly transaction: ts.ParameterDeclaration;
  readonly cursor: ts.ParameterDeclaration;
  readonly scope: ts.ParameterDeclaration;
  readonly partition: RowPath;
  readonly active: DrizzleTable;
  readonly run: DrizzleTable;
}

interface Guarded<T> {
  readonly node: T;
  readonly guards: readonly ts.Expression[];
}

/** Traces a saved cursor discriminator to a guarded successor or durable effect. */
export class TypeScriptDrizzleCursorPhases {
  readonly #syntax: TypeScriptDrizzleSyntax;

  public constructor(syntax: TypeScriptDrizzleSyntax) {
    this.#syntax = syntax;
  }

  public dispatches(
    read: DrizzleCursorRead,
    consumer: ts.MethodDeclaration,
    work: readonly ts.PropertyAssignment[],
    active: DrizzleTable,
    run: DrizzleTable,
    branches: readonly DrizzleCursorBranch[],
  ): readonly DrizzleCursorDispatch[] {
    const statement = read.declaration.parent.parent;
    if (!ts.isVariableStatement(statement) || statement.parent !== consumer.body) return [];
    const switched = (consumer.body?.statements ?? []).flatMap((step) => {
      const call =
        step.getStart() > statement.getEnd() &&
        ts.isExpressionStatement(step) &&
        ts.isCallExpression(step.expression)
          ? step.expression
          : undefined;
      if (call === undefined || call.arguments.some(ts.isSpreadElement)) return [];
      const lease = this.#syntax.localValue(call.arguments[0]);
      if (
        lease === undefined ||
        lease.declaration !== read.partition.declaration ||
        !lease.path.every((field, index) => read.partition.path[index] === field)
      )
        return [];
      const partition = read.partition.path.slice(lease.path.length);
      if (
        partition.length === 0 ||
        this.#syntax.changesLocal(consumer, lease, call) ||
        this.#syntax.changesLocal(consumer, { declaration: read.declaration, path: [] }, call)
      )
        return [];
      return call.arguments.flatMap((argument, index) => {
        if (!ts.isArrowFunction(argument) || !ts.isCallExpression(argument.body)) return [];
        const proof = this.#phase(
          read,
          consumer,
          statement,
          call,
          argument,
          argument.body,
          lease,
          partition,
          work,
          active,
          run,
          branches,
        );
        return proof === undefined
          ? []
          : [{ ...proof, write: call, callback: argument, index, partition }];
      });
    });
    return [...this.#delegations(read, work, branches), ...switched];
  }

  #delegations(
    read: DrizzleCursorRead,
    work: readonly ts.PropertyAssignment[],
    branches: readonly DrizzleCursorBranch[],
  ): readonly DrizzleCursorDispatch[] {
    return branches.flatMap((receiver) => {
      if (receiver.kind !== 'delegate') return [];
      const { dispatch, field, phase, partition, position } = receiver;
      const fallback = this.#syntax.literal(read.defaults.get(field));
      if (fallback === undefined || fallback === phase) return [];
      return branches.flatMap((earlier) => {
        if (
          earlier === receiver ||
          earlier.field !== field ||
          !this.#samePartition(earlier.partition, partition) ||
          !this.#supplies(earlier.produced, position) ||
          !work.some(
            (property) =>
              property.parent === earlier.produced &&
              this.#syntax.sameIdentifier(property.name, field) &&
              this.#syntax.literal(property.initializer) === phase,
          )
        )
          return [];
        return [
          {
            dispatch,
            earlier,
            partition,
            phase: [field, phase] as const,
            write: receiver.write,
            callback: receiver.callback,
            index: receiver.callbackIndex,
            produced: earlier.produced,
            effects: [receiver.produced],
            conditions: [...earlier.conditions, ...receiver.conditions],
            evidence: [...earlier.evidence, ...receiver.evidence],
          },
        ];
      });
    });
  }

  #supplies(state: ts.ObjectLiteralExpression, path: RowPath): boolean {
    let value: ts.Expression | undefined = state;
    for (const field of path) value = this.#syntax.properties(value)?.get(field);
    return (
      value !== undefined &&
      value.kind !== ts.SyntaxKind.NullKeyword &&
      !this.#syntax.sameIdentifier(value, 'undefined')
    );
  }

  #phase(
    read: DrizzleCursorRead,
    consumer: ts.MethodDeclaration,
    lookup: ts.VariableStatement,
    write: ts.CallExpression,
    callback: ts.ArrowFunction,
    dispatch: ts.CallExpression,
    lease: DrizzleLocalValue,
    partition: RowPath,
    work: readonly ts.PropertyAssignment[],
    active: DrizzleTable,
    run: DrizzleTable,
    branches: readonly DrizzleCursorBranch[],
  ) {
    const method = this.#syntax.privateMethod(dispatch, consumer.parent);
    const [transaction] = callback.parameters;
    if (
      method === undefined ||
      transaction === undefined ||
      callback.parameters.length !== 1 ||
      dispatch.arguments.some(ts.isSpreadElement) ||
      method.parameters.length !== dispatch.arguments.length ||
      method.parameters.some(
        ({ name, dotDotDotToken, initializer }) =>
          !ts.isIdentifier(name) || dotDotDotToken !== undefined || initializer !== undefined,
      )
    )
      return undefined;
    const tx = this.#targetInput(dispatch, method, { declaration: transaction, path: [] });
    const cursor = this.#targetInput(dispatch, method, { declaration: read.declaration, path: [] });
    const scope = this.#targetInput(dispatch, method, lease);
    if (
      tx === undefined ||
      cursor === undefined ||
      scope === undefined ||
      new Set([tx, cursor, scope]).size !== 3
    )
      return undefined;

    const [selector, ...alternatives] = method.body?.statements.filter(ts.isSwitchStatement) ?? [];
    const discriminant =
      selector === undefined ? undefined : this.#syntax.localValue(selector.expression);
    const [field] = discriminant?.path ?? [];
    if (
      selector === undefined ||
      alternatives.length !== 0 ||
      discriminant?.declaration !== cursor ||
      discriminant.path.length !== 1 ||
      field === undefined ||
      (method.body?.statements ?? []).some(
        (statement) =>
          statement.getEnd() < selector.getStart() && this.#syntax.terminates(statement),
      ) ||
      this.#syntax.changesLocal(method, { declaration: cursor, path: [] }, selector.expression)
    )
      return undefined;

    const cases = selector.caseBlock.clauses;
    if (
      cases.some((clause) => {
        const terminal = this.#statements(clause).at(-1);
        return (
          terminal === undefined ||
          !(
            ts.isReturnStatement(terminal) ||
            ts.isThrowStatement(terminal) ||
            ts.isBreakStatement(terminal)
          )
        );
      })
    )
      return undefined;

    const candidates = work.flatMap((member) => {
      const saved = this.#syntax.literal(member.initializer);
      if (!this.#syntax.sameIdentifier(member.name, field) || saved === undefined) return [];
      const result = this.#returnedState(member);
      const earlier = branches.find(
        (branch) =>
          branch.produced === member.parent &&
          branch.field === field &&
          this.#samePartition(branch.partition, partition),
      );
      const source =
        result === undefined
          ? undefined
          : cases.find((clause) =>
              [...this.#reachable(this.#statements(clause))].some(
                ({ node }) => node === result.statement,
              ),
            );
      const [target, ...duplicates] = cases
        .filter(ts.isCaseClause)
        .filter(({ expression }) => this.#syntax.literal(expression) === saved);
      if (
        (earlier === undefined &&
          (result === undefined ||
            source === undefined ||
            !ts.isCaseClause(source) ||
            source === target)) ||
        target === undefined ||
        duplicates.length !== 0 ||
        this.#syntax.literal(read.defaults.get(field)) === undefined ||
        this.#syntax.literal(read.defaults.get(field)) === saved
      )
        return [];
      const gates = this.#interveningDispatchGuards(
        consumer,
        lookup,
        write,
        read.declaration,
        field,
        saved,
      );
      if (gates === undefined) return [];

      const handler = { method, transaction: tx, cursor, scope, partition, active, run };
      const effects = this.#effects(target, cases, field, handler);
      const [first] = effects;
      const produced = earlier?.produced ?? result?.object;
      if (first === undefined || produced === undefined) return [];
      const outcomeSites = [...new Set(effects.map(({ node }) => node))];
      return [
        {
          dispatch,
          phase: [field, saved] as const,
          produced,
          effects: outcomeSites,
          conditions: [
            ...(earlier?.conditions ?? []),
            ...gates,
            target.expression,
            ...first.guards.filter((guard) =>
              effects.every(({ guards }) => guards.includes(guard)),
            ),
          ],
          evidence: [
            ...(earlier?.evidence ?? (result === undefined ? [] : [result.statement])),
            ...outcomeSites,
          ],
          ...(earlier === undefined ? {} : { earlier }),
        },
      ];
    });
    return candidates.length === 1 ? candidates[0] : undefined;
  }

  #samePartition(first: RowPath, second: RowPath): boolean {
    return first.length === second.length && first.every((field, index) => field === second[index]);
  }

  #effects(
    target: ts.CaseClause,
    cases: readonly ts.CaseOrDefaultClause[],
    field: string,
    handler: CursorHandler,
  ): readonly Guarded<ts.CallExpression | ts.ObjectLiteralExpression>[] {
    const steps = this.#statements(target);
    const reachable = [...this.#reachable(steps)];
    const destinations = new Set(
      cases
        .filter(ts.isCaseClause)
        .filter((clause) => clause !== target)
        .map(({ expression }) => this.#syntax.literal(expression))
        .filter((value) => value !== undefined),
    );
    const continuations = reachable.flatMap(({ node, guards }) => {
      if (
        !ts.isReturnStatement(node) ||
        node.expression === undefined ||
        this.#replaced(handler, node)
      )
        return [];
      return [...this.#results(node.expression, guards)].flatMap(
        ({ node: object, guards: conditions }) => {
          const next = this.#syntax.literal(this.#syntax.properties(object)?.get(field));
          return next !== undefined && destinations.has(next)
            ? [{ node: object, guards: conditions }]
            : [];
        },
      );
    });
    if (continuations.length > 0) return continuations;
    const last = steps.at(-1);
    if (
      last === undefined ||
      !ts.isReturnStatement(last) ||
      last.expression?.kind !== ts.SyntaxKind.NullKeyword
    )
      return [];
    const durable = reachable.flatMap(({ node, guards }) => {
      if (
        !ts.isExpressionStatement(node) ||
        !ts.isCallExpression(node.expression) ||
        !this.#insertsForCursor(node.expression, handler)
      )
        return [];
      return [{ node: node.expression, guards }];
    });
    return durable.length === 1 ? durable : [];
  }

  #insertsForCursor(call: ts.CallExpression, handler: CursorHandler): boolean {
    const insert = this.#syntax.insert(call);
    const table = insert === undefined ? undefined : this.#syntax.tableNamed(insert.table);
    if (
      insert === undefined ||
      table === undefined ||
      !this.#matches(insert.receiver, { declaration: handler.transaction, path: [] }) ||
      this.#replaced(handler, call)
    )
      return false;
    const scope = { declaration: handler.scope, path: handler.partition };
    const values = [...insert.values];
    return (
      values.some(([name, value]) => {
        const parent = this.#syntax.foreignPrimary(table, name);
        return (
          (parent?.declaration === handler.run.declaration ||
            parent?.declaration === handler.active.declaration) &&
          this.#matches(value, scope)
        );
      }) &&
      values.some(([, value]) => this.#syntax.localValue(value)?.declaration === handler.cursor)
    );
  }

  #replaced(handler: CursorHandler, occurrence: ts.Node): boolean {
    return [handler.transaction, handler.scope, handler.cursor].some((declaration) =>
      this.#syntax.changesLocal(handler.method, { declaration, path: [] }, occurrence),
    );
  }

  *#reachable(
    steps: readonly ts.Statement[],
    enclosing: readonly ts.Expression[] = [],
  ): Iterable<Guarded<ts.Statement>> {
    let guards = enclosing;
    for (const step of steps) {
      if (ts.isBlock(step)) {
        yield* this.#reachable(step.statements, guards);
      } else if (ts.isIfStatement(step)) {
        const truth = this.#syntax.truth(step.expression);
        const branch = [...guards, step.expression];
        if (truth !== false) yield* this.#reachable([step.thenStatement], branch);
        if (truth !== true && step.elseStatement !== undefined)
          yield* this.#reachable([step.elseStatement], branch);
        if (
          truth === undefined &&
          (this.#syntax.terminates(step.thenStatement) ||
            (step.elseStatement !== undefined && this.#syntax.terminates(step.elseStatement)))
        )
          guards = branch;
      } else {
        yield { node: step, guards };
      }
      if (this.#syntax.terminates(step)) break;
    }
  }

  *#results(
    expression: ts.Expression,
    guards: readonly ts.Expression[],
  ): Iterable<Guarded<ts.ObjectLiteralExpression>> {
    if (ts.isParenthesizedExpression(expression)) {
      yield* this.#results(expression.expression, guards);
    } else if (ts.isConditionalExpression(expression)) {
      const truth = this.#syntax.truth(expression.condition);
      const branch = [...guards, expression.condition];
      if (truth !== false) yield* this.#results(expression.whenTrue, branch);
      if (truth !== true) yield* this.#results(expression.whenFalse, branch);
    } else if (ts.isObjectLiteralExpression(expression)) {
      yield { node: expression, guards };
    }
  }

  #interveningDispatchGuards(
    consumer: ts.MethodDeclaration,
    lookup: ts.VariableStatement,
    call: ts.CallExpression,
    cursor: ts.VariableDeclaration,
    field: string,
    saved: string | number,
  ): ts.Expression[] | undefined {
    const conditions: ts.Expression[] = [];
    const between = consumer.body?.statements.filter(
      (statement) => statement.getStart() > lookup.getEnd() && statement.getEnd() < call.getStart(),
    );
    for (const statement of between ?? []) {
      if (
        !ts.isIfStatement(statement) ||
        statement.elseStatement !== undefined ||
        !ts.isBinaryExpression(statement.expression) ||
        statement.expression.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken ||
        !this.#matches(statement.expression.left, { declaration: cursor, path: [field] })
      )
        return undefined;
      const excluded = this.#syntax.literal(statement.expression.right);
      const terminal = ts.isBlock(statement.thenStatement)
        ? statement.thenStatement.statements.at(-1)
        : statement.thenStatement;
      if (
        excluded === undefined ||
        excluded === saved ||
        terminal === undefined ||
        !ts.isReturnStatement(terminal)
      )
        return undefined;
      conditions.push(statement.expression);
    }
    return conditions;
  }

  #returnedState(
    member: ts.PropertyAssignment,
  ):
    | { readonly statement: ts.ReturnStatement; readonly object: ts.ObjectLiteralExpression }
    | undefined {
    const object = member.parent;
    if (!ts.isObjectLiteralExpression(object) || this.#syntax.properties(object) === undefined)
      return undefined;
    let result: ts.Expression = object;
    while (ts.isParenthesizedExpression(result.parent) || ts.isConditionalExpression(result.parent))
      result = result.parent;
    const statement = result.parent;
    return ts.isReturnStatement(statement) &&
      statement.expression === result &&
      [...this.#results(result, [])].some(({ node }) => node === object)
      ? { statement, object }
      : undefined;
  }

  #statements(clause: ts.CaseOrDefaultClause): readonly ts.Statement[] {
    const [only] = clause.statements;
    return clause.statements.length === 1 && only !== undefined && ts.isBlock(only)
      ? only.statements
      : clause.statements;
  }

  #targetInput(
    call: ts.CallExpression,
    method: ts.MethodDeclaration,
    source: DrizzleLocalValue,
  ): ts.ParameterDeclaration | undefined {
    const matches = method.parameters.filter((_parameter, index) =>
      this.#matches(call.arguments[index], source),
    );
    return matches.length === 1 ? matches[0] : undefined;
  }

  #matches(expression: ts.Expression | undefined, expected: DrizzleLocalValue): boolean {
    const value = this.#syntax.localValue(expression);
    return (
      value?.declaration === expected.declaration &&
      value.path.length === expected.path.length &&
      expected.path.every((field, index) => value.path[index] === field)
    );
  }
}
