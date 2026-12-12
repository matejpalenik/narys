import ts from 'typescript';
import type {
  DrizzleLocalValue,
  DrizzleTable,
  TypeScriptDrizzleSyntax,
} from './typescript-drizzle-syntax';

export interface OrderedReceiptRead {
  readonly claim: ts.CallExpression;
  readonly condition: ts.Expression;
  readonly partition: DrizzleLocalValue;
  readonly partitionColumn: string;
  readonly orderedColumns: readonly [string, string];
  readonly position: DrizzleTable;
  readonly positionColumn: string;
  readonly lookup: ts.CallExpression;
  readonly constraint: ts.CallExpression;
  readonly database: ts.Expression;
  readonly row: ts.Identifier;
  readonly consumer: ts.MethodDeclaration;
  readonly branch: ts.IfStatement & { readonly thenStatement: ts.Block };
  readonly phase: readonly [string, string | number];
  readonly positionFields: readonly [string, string];
}

export interface OrderedReceiptDelivery {
  readonly dispatch: ts.CallExpression;
  readonly decoder: ts.CallExpression;
  readonly payloadColumn: string;
  readonly write: ts.CallExpression;
  readonly lease: DrizzleLocalValue;
  readonly callbackIndex: number;
  readonly guard: ts.Expression;
  readonly nextPosition: ts.ReturnStatement;
}

/** Proves a keyset read and the delivery of the selected payload to a cursor-advancing callback. */
export class TypeScriptDrizzleOrderedReceipts {
  readonly #syntax: TypeScriptDrizzleSyntax;

  public constructor(syntax: TypeScriptDrizzleSyntax) {
    this.#syntax = syntax;
  }

  public read(
    claim: ts.CallExpression,
    table: DrizzleTable,
    consumer: ts.MethodDeclaration,
  ): OrderedReceiptRead | undefined {
    const { receiver, calls } = this.#syntax.chain(claim);
    const [select, from, where, sort, limit] = calls;
    const [first, second] = sort?.node.arguments ?? [];
    const firstColumn = this.#syntax.column(first, table);
    const secondColumn = this.#syntax.column(second, table);
    const position = this.#binding(claim);
    const branch = position?.parent;
    const condition = where?.node.arguments[0];
    if (
      calls.map(({ name }) => name).join('.') !== 'select.from.where.orderBy.limit.get' ||
      select?.node.arguments.length !== 0 ||
      from?.node.arguments.length !== 1 ||
      where?.node.arguments.length !== 1 ||
      sort?.node.arguments.length !== 2 ||
      limit?.node.arguments.length !== 1 ||
      this.#syntax.literal(limit.node.arguments[0]) !== 1 ||
      claim.arguments.length !== 0 ||
      !this.#table(from.node.arguments[0], table) ||
      condition === undefined ||
      firstColumn === undefined ||
      secondColumn === undefined ||
      position === undefined ||
      branch === undefined ||
      !ts.isBlock(branch) ||
      !ts.isIfStatement(branch.parent) ||
      branch.parent.thenStatement !== branch ||
      branch.parent.parent !== consumer.body ||
      !ts.isVariableDeclaration(claim.parent) ||
      !ts.isIdentifier(claim.parent.name)
    )
      return undefined;
    const [partitionTest, afterTest] = this.#syntax.operands(condition, 'and', 2);
    const [column, input] = this.#syntax.operands(partitionTest, 'eq', 2);
    const partitionColumn = this.#syntax.column(column, table);
    const partition = this.#syntax.localValue(input);
    if (
      partitionColumn === undefined ||
      partition === undefined ||
      !ts.isParameter(partition.declaration) ||
      partition.declaration.parent !== consumer
    )
      return undefined;
    const constraint = this.#syntax.uniqueBy(table, [partitionColumn, firstColumn, secondColumn]);
    const [ahead, sameFirst] = this.#syntax.operands(afterTest, 'or', 2);
    const [firstEq, lastAhead] = this.#syntax.operands(sameFirst, 'and', 2);
    const [firstGtColumn, firstPosition] = this.#syntax.operands(ahead, 'gt', 2);
    const [firstEqColumn, repeatedPosition] = this.#syntax.operands(firstEq, 'eq', 2);
    const [secondGtColumn, lastPosition] = this.#syntax.operands(lastAhead, 'gt', 2);
    if (
      constraint === undefined ||
      firstPosition === undefined ||
      lastPosition === undefined ||
      repeatedPosition === undefined ||
      !this.#syntax.sameLocalValue(firstPosition, repeatedPosition) ||
      this.#syntax.column(firstGtColumn, table) !== firstColumn ||
      this.#syntax.column(firstEqColumn, table) !== firstColumn ||
      this.#syntax.column(secondGtColumn, table) !== secondColumn
    )
      return undefined;
    const existing = this.#syntax.localValue(firstPosition);
    if (
      existing === undefined ||
      this.#syntax.changesLocal(consumer, { declaration: existing.declaration, path: [] }, claim)
    )
      return undefined;
    const cursor = this.#cursor(
      firstPosition,
      lastPosition,
      branch.parent.expression,
      partition,
      receiver,
    );
    if (cursor === undefined) return undefined;
    return {
      ...cursor,
      claim,
      condition,
      partition,
      partitionColumn,
      constraint,
      database: receiver,
      orderedColumns: [firstColumn, secondColumn],
      row: claim.parent.name,
      consumer,
      branch: branch.parent as OrderedReceiptRead['branch'],
    };
  }

  public deliver(
    read: OrderedReceiptRead,
    dispatch: ts.CallExpression,
    table: DrizzleTable,
  ): OrderedReceiptDelivery | undefined {
    const statement = dispatch.parent;
    const body = statement.parent;
    const guardStatement =
      ts.isBlock(body) && body.statements[0] === statement ? body.parent : body;
    const args = dispatch.arguments;
    if (
      !ts.isExpressionStatement(statement) ||
      !ts.isIfStatement(guardStatement) ||
      guardStatement.thenStatement !== (ts.isBlock(body) ? body : statement) ||
      guardStatement.elseStatement !== undefined ||
      !ts.isBlock(guardStatement.parent) ||
      args.length !== 3 ||
      !this.#match(args[1], read.partition)
    )
      return undefined;
    const guard = guardStatement.expression;
    const callback = guardStatement.parent.parent;
    if (
      !ts.isArrowFunction(callback) ||
      !ts.isCallExpression(callback.parent) ||
      !ts.isBlock(callback.body) ||
      !this.#matchParameter(args[0], callback.parameters[0]) ||
      !ts.isIdentifier(guard) ||
      args[2] === undefined ||
      !this.#syntax.sameLocalValue(args[2], guard)
    )
      return undefined;
    const write = callback.parent;
    const writeStatement = write.parent;
    const declaration = this.#syntax.localValue(guard)?.declaration;
    const decode =
      declaration !== undefined && ts.isVariableDeclaration(declaration)
        ? declaration.initializer
        : undefined;
    const decodeStatement = decode === undefined ? undefined : this.#binding(decode);
    if (
      decode === undefined ||
      decodeStatement?.parent !== read.branch.thenStatement ||
      !ts.isConditionalExpression(decode) ||
      !this.#syntax.sameIdentifier(decode.whenFalse, 'undefined') ||
      !ts.isAwaitExpression(decode.whenTrue) ||
      !ts.isCallExpression(decode.whenTrue.expression) ||
      !ts.isExpressionStatement(writeStatement) ||
      writeStatement.parent !== read.branch.thenStatement ||
      read.claim.getEnd() > decode.getStart() ||
      decode.getEnd() > write.getStart()
    )
      return undefined;

    const decoder = decode.whenTrue.expression;
    const [scope, payload] = decoder.arguments;
    const payloadPath = this.#syntax.path(payload);
    const payloadColumn = payloadPath?.[1];
    const callbackIndex = write.arguments.indexOf(callback);
    const lease = this.#syntax.localValue(write.arguments[0]);
    const scopePath = this.#syntax.localValue(scope);
    if (
      callbackIndex < 1 ||
      lease === undefined ||
      scopePath?.declaration !== lease.declaration ||
      scopePath.declaration !== read.partition.declaration ||
      !this.#startsWith(scopePath.path, lease.path) ||
      !this.#startsWith(read.partition.path, scopePath.path) ||
      this.#syntax.changesLocal(read.consumer, lease, write) ||
      decoder.arguments.length !== 2 ||
      payloadPath === undefined ||
      payloadPath.length < 3 ||
      payloadColumn === undefined ||
      !table.columns.has(payloadColumn) ||
      payload === undefined ||
      !this.#syntax.sameLocalValue(this.#root(payload), read.row) ||
      !this.#guardsPayload(decode.condition, payloadPath, read.row)
    )
      return undefined;

    const first = callback.body.statements[0];
    const nextPosition = callback.body.statements.at(-1);
    const missing = first !== undefined && ts.isIfStatement(first) ? first.expression : undefined;
    const returned =
      nextPosition !== undefined && ts.isReturnStatement(nextPosition) ? nextPosition : undefined;
    const values = this.#syntax.properties(returned?.expression, true);
    if (
      missing === undefined ||
      !ts.isPrefixUnaryExpression(missing) ||
      missing.operator !== ts.SyntaxKind.ExclamationToken ||
      !this.#syntax.sameLocalValue(missing.operand, read.row) ||
      first === undefined ||
      !ts.isIfStatement(first) ||
      first.elseStatement !== undefined ||
      !this.#returns(first.thenStatement) ||
      returned === undefined ||
      this.#syntax.literal(values?.get(read.phase[0])) !== read.phase[1] ||
      !read.positionFields.every((field, index) => {
        const value = values?.get(field);
        return (
          value !== undefined &&
          this.#syntax.pathsMatch(value, [read.row.text, read.orderedColumns[index] ?? '']) &&
          this.#syntax.sameLocalValue(this.#root(value), read.row)
        );
      }) ||
      this.#syntax.changesLease(read.branch.thenStatement, read.row, read.claim, returned) ||
      this.#syntax.changesLease(read.branch.thenStatement, guard, decode, dispatch)
    )
      return undefined;

    return {
      dispatch,
      decoder,
      payloadColumn,
      write,
      lease,
      callbackIndex,
      guard,
      nextPosition: returned,
    };
  }

  #cursor(
    first: ts.Expression,
    second: ts.Expression,
    phase: ts.Expression,
    partition: DrizzleLocalValue,
    database: ts.Expression,
  ) {
    const one = this.#syntax.localValue(first);
    const two = this.#syntax.localValue(second);
    const position = one?.declaration;
    const fallback =
      position !== undefined && ts.isVariableDeclaration(position)
        ? position.initializer
        : undefined;
    if (
      position === undefined ||
      !ts.isVariableDeclaration(position) ||
      !ts.isIdentifier(position.name) ||
      one?.path.length !== 1 ||
      two?.path.length !== 1 ||
      position !== two.declaration ||
      fallback === undefined ||
      !ts.isBinaryExpression(fallback) ||
      fallback.operatorToken.kind !== ts.SyntaxKind.QuestionQuestionToken ||
      !ts.isPropertyAccessExpression(fallback.left) ||
      fallback.left.questionDotToken === undefined ||
      !ts.isCallExpression(fallback.left.expression) ||
      !ts.isBinaryExpression(phase) ||
      phase.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken
    )
      return undefined;
    const [firstField] = one.path;
    const [secondField] = two.path;
    const phaseField = this.#syntax.field(phase.left, position.name.text);
    const phaseValue = this.#syntax.literal(phase.right);
    const lookup = fallback.left.expression;
    const cursor = this.#syntax.cursorRead(lookup);
    if (
      firstField === undefined ||
      secondField === undefined ||
      firstField === secondField ||
      phaseField === undefined ||
      phaseValue === undefined ||
      cursor === undefined ||
      !this.#syntax.sameLocalValue(this.#root(phase.left), position.name) ||
      !this.#syntax.sameValue(database, cursor.database) ||
      cursor.partition.declaration !== partition.declaration ||
      !this.#matchesPath(cursor.partition.path, partition.path) ||
      this.#syntax.literal(cursor.defaults.get(phaseField)) !== phaseValue ||
      !cursor.defaults.has(firstField) ||
      !cursor.defaults.has(secondField)
    )
      return undefined;
    return {
      position: cursor.table,
      positionColumn: cursor.column,
      lookup,
      positionFields: [firstField, secondField] as const,
      phase: [phaseField, phaseValue] as const,
    };
  }

  #guardsPayload(condition: ts.Expression, path: readonly string[], row: ts.Identifier): boolean {
    const fields: string[] = [];
    let optional = false;
    let value = condition;
    while (ts.isPropertyAccessExpression(value)) {
      fields.unshift(value.name.text);
      if (value.questionDotToken !== undefined) {
        if (optional || !ts.isIdentifier(value.expression)) return false;
        optional = true;
      }
      value = value.expression;
    }
    return (
      optional &&
      this.#syntax.sameLocalValue(value, row) &&
      path.length === fields.length + 1 &&
      fields.every((field, index) => field === path[index + 1])
    );
  }

  #matchesPath(first: readonly string[], second: readonly string[]): boolean {
    return first.length === second.length && this.#startsWith(first, second);
  }

  #startsWith(value: readonly string[], prefix: readonly string[]): boolean {
    return prefix.every((field, index) => value[index] === field);
  }

  #match(expression: ts.Expression | undefined, expected: DrizzleLocalValue): boolean {
    const value = this.#syntax.localValue(expression);
    return (
      value?.declaration === expected.declaration && this.#matchesPath(value.path, expected.path)
    );
  }

  #matchParameter(
    expression: ts.Expression | undefined,
    parameter: ts.ParameterDeclaration | undefined,
  ): boolean {
    return parameter !== undefined && this.#match(expression, { declaration: parameter, path: [] });
  }

  #root(expression: ts.Expression): ts.Expression {
    while (ts.isPropertyAccessExpression(expression)) expression = expression.expression;
    return expression;
  }

  #table(node: ts.Expression | undefined, expected: DrizzleTable): boolean {
    return (
      node !== undefined && ts.isIdentifier(node) && this.#syntax.names(node, expected.variable)
    );
  }

  #binding(expression: ts.Expression): ts.VariableStatement | undefined {
    const binding = expression.parent;
    return ts.isVariableDeclaration(binding) &&
      binding.initializer === expression &&
      this.#syntax.isConst(binding) &&
      ts.isVariableStatement(binding.parent.parent)
      ? binding.parent.parent
      : undefined;
  }

  #returns(statement: ts.Statement): boolean {
    if (ts.isReturnStatement(statement)) return true;
    const terminal = ts.isBlock(statement) ? statement.statements.at(-1) : undefined;
    return terminal !== undefined && ts.isReturnStatement(terminal);
  }
}
