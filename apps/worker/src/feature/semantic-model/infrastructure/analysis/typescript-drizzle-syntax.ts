import { posix } from 'node:path';
import ts from 'typescript';

export interface DrizzleQueryCall {
  readonly name: string;
  readonly node: ts.CallExpression;
}

export interface DrizzleTransaction {
  readonly call: ts.CallExpression;
  readonly body: ts.Block;
  readonly parameter: string;
}

export interface DrizzleInsert {
  readonly call: ts.CallExpression;
  readonly receiver: ts.Expression;
  readonly table: ts.Identifier;
  readonly values: ReadonlyMap<string, ts.Expression>;
}

export interface DrizzleRelation {
  readonly name: string;
  readonly variable: ts.Identifier;
  readonly columns: ReadonlyMap<string, string>;
  readonly declaration: ts.CallExpression;
  readonly references: ReadonlyMap<string, ts.Expression>;
  readonly nullable: ReadonlySet<string>;
}

export interface DrizzleTable extends DrizzleRelation {
  readonly primary: string;
  readonly generated: boolean;
}

export type RowPath = readonly string[];

export interface DrizzleLocalValue {
  readonly declaration: ts.ParameterDeclaration | ts.VariableDeclaration;
  readonly path: RowPath;
}

export interface DrizzleCursorRead {
  readonly declaration: ts.VariableDeclaration;
  readonly lookup: ts.CallExpression;
  readonly database: ts.Expression;
  readonly table: DrizzleTable;
  readonly column: string;
  readonly partition: DrizzleLocalValue;
  readonly condition: ts.Expression;
  readonly defaults: ReadonlyMap<string, ts.Expression>;
}

/** Recognizes source-defined SQLite query syntax using only pinned TypeScript. */
export class TypeScriptDrizzleSyntax {
  readonly #source: (path: string) => ts.SourceFile | undefined;

  public constructor(source: (path: string) => ts.SourceFile | undefined) {
    this.#source = source;
  }

  public table(call: ts.CallExpression): DrizzleTable | undefined {
    const definition = this.#definition(call);
    return definition?.key === undefined
      ? undefined
      : {
          ...definition.relation,
          primary: definition.key.column,
          generated: definition.key.generated,
        };
  }

  public relationNamed(identifier: ts.Identifier): DrizzleRelation | undefined {
    const call = this.#tableInitializer(identifier);
    return call === undefined ? undefined : this.#definition(call)?.relation;
  }

  #definition(call: ts.CallExpression) {
    if (!this.imported(call.expression, 'drizzle-orm/sqlite-core', 'sqliteTable')) return undefined;
    const { parent } = call;
    const [name, shape] = call.arguments;
    const columns = this.properties(shape);
    if (
      !ts.isVariableDeclaration(parent) ||
      !ts.isIdentifier(parent.name) ||
      name === undefined ||
      !ts.isStringLiteralLike(name) ||
      columns === undefined
    )
      return undefined;
    const fields = new Map<string, string>();
    const references = new Map<string, ts.Expression>();
    const nullable = new Set<string>();
    const keys: { column: string; generated: boolean }[] = [];
    for (const [member, column] of columns) {
      const { receiver, calls } = this.chain(column);
      if (
        !ts.isCallExpression(receiver) ||
        !ts.isIdentifier(receiver.expression) ||
        this.imports(receiver.expression)?.module !== 'drizzle-orm/sqlite-core'
      )
        return undefined;
      const [physical] = receiver.arguments;
      if (physical === undefined || !ts.isStringLiteralLike(physical)) return undefined;
      fields.set(member, physical.text);
      if (!calls.some(({ name }) => name === 'notNull' || name === 'primaryKey'))
        nullable.add(member);
      const actions = calls.filter(({ name }) => name === 'references');
      const related = actions[0]?.node.arguments[0];
      if (
        actions.length === 1 &&
        related !== undefined &&
        ts.isArrowFunction(related) &&
        related.parameters.length === 0 &&
        !ts.isBlock(related.body)
      )
        references.set(member, related.body);
      if (calls.some(({ name }) => name === 'primaryKey'))
        keys.push({ column: member, generated: calls.some(({ name }) => name === '$defaultFn') });
    }
    const [key] = keys;
    return keys.length <= 1
      ? {
          relation: {
            name: name.text,
            variable: parent.name,
            columns: fields,
            declaration: call,
            references,
            nullable,
          } satisfies DrizzleRelation,
          key,
        }
      : undefined;
  }

  public tableNamed(identifier: ts.Identifier): DrizzleTable | undefined {
    const call = this.#tableInitializer(identifier);
    return call === undefined ? undefined : this.table(call);
  }

  public foreignPrimary(table: DrizzleRelation, field: string): DrizzleTable | undefined {
    const link = table.references.get(field);
    const target =
      link !== undefined && ts.isPropertyAccessExpression(link) && ts.isIdentifier(link.expression)
        ? this.tableNamed(link.expression)
        : undefined;
    return target !== undefined && this.column(link, target) === target.primary
      ? target
      : undefined;
  }

  public privateMethod(call: ts.CallExpression, owner: ts.Node): ts.MethodDeclaration | undefined {
    if (
      !ts.isClassDeclaration(owner) ||
      !ts.isPropertyAccessExpression(call.expression) ||
      call.expression.expression.kind !== ts.SyntaxKind.ThisKeyword ||
      call.questionDotToken !== undefined ||
      call.expression.questionDotToken !== undefined
    )
      return undefined;
    const name = call.expression.name.text;
    const matches = owner.members
      .filter(ts.isMethodDeclaration)
      .filter((entry) => this.sameIdentifier(entry.name, name));
    return matches.length === 1 &&
      matches[0]?.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.PrivateKeyword)
      ? matches[0]
      : undefined;
  }

  /** Reads a single persisted cursor through the declared row key and a literal fallback. */
  public cursorRead(lookup: ts.CallExpression): DrizzleCursorRead | undefined {
    const projectionAccess = lookup.parent;
    const fallback = projectionAccess.parent;
    const declaration = fallback.parent;
    if (
      !ts.isPropertyAccessExpression(projectionAccess) ||
      projectionAccess.expression !== lookup ||
      projectionAccess.questionDotToken === undefined ||
      !ts.isBinaryExpression(fallback) ||
      fallback.left !== projectionAccess ||
      fallback.operatorToken.kind !== ts.SyntaxKind.QuestionQuestionToken ||
      !ts.isVariableDeclaration(declaration) ||
      declaration.initializer !== fallback ||
      !this.isConst(declaration) ||
      !ts.isIdentifier(declaration.name)
    )
      return undefined;
    const { receiver, calls } = this.chain(lookup);
    const [select, from, where] = calls;
    const target = from?.node.arguments[0];
    const table =
      target !== undefined && ts.isIdentifier(target) ? this.tableNamed(target) : undefined;
    const condition = where?.node.arguments[0];
    const [column, input] = this.operands(condition, 'eq', 2);
    const partition = this.localValue(input);
    const projection = this.properties(select?.node.arguments[0]);
    if (
      calls.map(({ name }) => name).join('.') !== 'select.from.where.get' ||
      table === undefined ||
      condition === undefined ||
      partition === undefined ||
      this.column(column, table) !== table.primary ||
      select?.node.arguments.length !== 1 ||
      from?.node.arguments.length !== 1 ||
      where?.node.arguments.length !== 1 ||
      lookup.arguments.length !== 0 ||
      projection?.size !== 1
    )
      return undefined;
    let initial = fallback.right;
    while (ts.isParenthesizedExpression(initial) || ts.isSatisfiesExpression(initial))
      initial = initial.expression;
    const defaults = this.properties(initial);
    const saved = this.column(projection.get(projectionAccess.name.text), table);
    return defaults === undefined || saved === undefined || table.nullable.has(saved)
      ? undefined
      : {
          declaration,
          lookup,
          database: receiver,
          table,
          column: saved,
          partition,
          condition,
          defaults,
        };
  }

  /** Recognizes unconditional exits in straight-line code and literal branches. */
  public terminates(statement: ts.Statement): boolean {
    if (
      ts.isReturnStatement(statement) ||
      ts.isThrowStatement(statement) ||
      ts.isBreakStatement(statement) ||
      ts.isContinueStatement(statement)
    )
      return true;
    if (ts.isBlock(statement)) return statement.statements.some((step) => this.terminates(step));
    if (!ts.isIfStatement(statement)) return false;
    const condition = this.truth(statement.expression);
    if (condition === true) return this.terminates(statement.thenStatement);
    const alternative = statement.elseStatement;
    return (
      alternative !== undefined &&
      this.terminates(alternative) &&
      (condition === false || this.terminates(statement.thenStatement))
    );
  }

  public truth(expression: ts.Expression): boolean | undefined {
    while (ts.isParenthesizedExpression(expression)) expression = expression.expression;
    if (expression.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (expression.kind === ts.SyntaxKind.FalseKeyword) return false;
    return undefined;
  }

  /** Excludes occurrences that local exits or literal branches prevent from executing. */
  public unreachable(origin: ts.Node): boolean {
    for (let node = origin; node.parent !== undefined; node = node.parent) {
      const parent: ts.Node = node.parent;
      if (ts.isFunctionLike(parent)) {
        if (
          !(ts.isArrowFunction(parent) || ts.isFunctionExpression(parent)) ||
          !ts.isCallExpression(parent.parent) ||
          !parent.parent.arguments.includes(parent)
        )
          return false;
        // An inline callback also needs a reachable call that can receive it.
      } else if (
        (ts.isBlock(parent) || ts.isCaseClause(parent) || ts.isDefaultClause(parent)) &&
        ts.isStatement(node)
      ) {
        const index = parent.statements.indexOf(node);
        if (index >= 0 && parent.statements.slice(0, index).some((step) => this.terminates(step)))
          return true;
      } else if (ts.isIfStatement(parent) || ts.isConditionalExpression(parent)) {
        const truth = this.truth(ts.isIfStatement(parent) ? parent.expression : parent.condition);
        const yes = ts.isIfStatement(parent) ? parent.thenStatement : parent.whenTrue;
        const no = ts.isIfStatement(parent) ? parent.elseStatement : parent.whenFalse;
        if ((truth === false && node === yes) || (truth === true && node === no)) return true;
      } else if (ts.isBinaryExpression(parent) && node === parent.right) {
        const truth = this.truth(parent.left);
        const operator = parent.operatorToken.kind;
        if (
          (truth === false && operator === ts.SyntaxKind.AmpersandAmpersandToken) ||
          (truth === true && operator === ts.SyntaxKind.BarBarToken) ||
          (truth !== undefined && operator === ts.SyntaxKind.QuestionQuestionToken)
        )
          return true;
      }
    }
    return false;
  }

  public definesTable(identifier: ts.Identifier): boolean {
    const call = this.#tableInitializer(identifier);
    return (
      call !== undefined && this.imported(call.expression, 'drizzle-orm/sqlite-core', 'sqliteTable')
    );
  }

  /** Locates a declared SQLite column whose adapter round-trips JSON objects. */
  public jsonColumn(table: DrizzleRelation, field: string): ts.CallExpression | undefined {
    const column = this.properties(table.declaration.arguments[1])?.get(field);
    if (column === undefined) return undefined;
    const { receiver } = this.chain(column);
    if (
      !ts.isCallExpression(receiver) ||
      !['text', 'blob'].some((name) =>
        this.imported(receiver.expression, 'drizzle-orm/sqlite-core', name),
      )
    )
      return undefined;
    return this.literal(this.properties(receiver.arguments[1])?.get('mode')) === 'json'
      ? receiver
      : undefined;
  }

  public column(expression: ts.Expression | undefined, table: DrizzleRelation): string | undefined {
    return expression !== undefined &&
      ts.isPropertyAccessExpression(expression) &&
      expression.questionDotToken === undefined &&
      ts.isIdentifier(expression.expression) &&
      this.names(expression.expression, table.variable) &&
      table.columns.has(expression.name.text)
      ? expression.name.text
      : undefined;
  }

  public uniqueBy(
    table: DrizzleRelation,
    columns: readonly string[],
  ): ts.CallExpression | undefined {
    if (
      new Set(columns).size !== columns.length ||
      columns.some((field) => table.nullable.has(field))
    )
      return undefined;
    const indexes = table.declaration.arguments[2];
    const parameter =
      indexes !== undefined && ts.isArrowFunction(indexes)
        ? indexes.parameters[0]?.name
        : undefined;
    if (
      indexes === undefined ||
      !ts.isArrowFunction(indexes) ||
      parameter === undefined ||
      !ts.isIdentifier(parameter) ||
      !ts.isArrayLiteralExpression(indexes.body)
    )
      return undefined;
    return indexes.body.elements.filter(ts.isCallExpression).find((index) => {
      const {
        receiver,
        calls: [on, ...other],
      } = this.chain(index);
      return (
        on?.name === 'on' &&
        other.length === 0 &&
        ts.isCallExpression(receiver) &&
        this.imported(receiver.expression, 'drizzle-orm/sqlite-core', 'uniqueIndex') &&
        on.node.arguments.length === columns.length &&
        columns.every((column, i) =>
          this.pathsMatch(on.node.arguments[i], [parameter.text, column]),
        )
      );
    });
  }

  #tableInitializer(identifier: ts.Identifier): ts.CallExpression | undefined {
    let value: ts.Expression | undefined = identifier;
    const visited = new Set<ts.Node>();
    while (value !== undefined && ts.isIdentifier(value)) {
      if (visited.has(value)) return undefined;
      visited.add(value);
      value = this.#constantInitializer(value);
    }
    return value !== undefined && ts.isCallExpression(value) ? value : undefined;
  }

  public classNamed(identifier: ts.Identifier): ts.ClassDeclaration | undefined {
    if (this.#lexicalBinding(identifier, identifier.text, false) !== undefined) return undefined;
    const binding = this.imports(identifier);
    const file =
      binding === undefined
        ? identifier.getSourceFile()
        : this.importFile(identifier, binding.module);
    const classes =
      file?.statements
        .filter(ts.isClassDeclaration)
        .filter(({ name }) => this.sameIdentifier(name, binding?.name ?? identifier.text)) ?? [];
    const [candidate] = classes;
    return classes.length === 1 &&
      !candidate?.heritageClauses?.some(({ token }) => token === ts.SyntaxKind.ExtendsKeyword)
      ? candidate
      : undefined;
  }

  public returnedMethod(call: ts.CallExpression): ts.MethodDeclaration | undefined {
    const statement = call.parent;
    return ts.isReturnStatement(statement) &&
      ts.isBlock(statement.parent) &&
      ts.isMethodDeclaration(statement.parent.parent) &&
      statement.parent.parent.body === statement.parent
      ? statement.parent.parent
      : undefined;
  }

  public split(expression: ts.Expression, operator: 'and' | 'or'): readonly ts.Expression[] {
    return ts.isCallExpression(expression) &&
      this.imported(expression.expression, 'drizzle-orm', operator)
      ? expression.arguments.flatMap((argument) => this.split(argument, operator))
      : [expression];
  }

  public operands(
    expression: ts.Expression | undefined,
    operator: string,
    arity?: number,
  ): readonly ts.Expression[] {
    return expression !== undefined &&
      ts.isCallExpression(expression) &&
      (arity === undefined || expression.arguments.length === arity) &&
      this.imported(expression.expression, 'drizzle-orm', operator)
      ? expression.arguments
      : [];
  }

  public precedingConst(reference: ts.Node, name: string): ts.Expression | undefined {
    const declaration = this.#lexicalBinding(reference, name, true);
    return declaration !== undefined &&
      ts.isVariableDeclaration(declaration) &&
      ts.isIdentifier(declaration.name) &&
      this.isConst(declaration) &&
      declaration.getEnd() < reference.getStart()
      ? declaration.initializer
      : undefined;
  }

  public awaitedInvocation(expression: ts.Expression): ts.CallExpression | undefined {
    const value = ts.isParenthesizedExpression(expression) ? expression.expression : expression;
    return ts.isAwaitExpression(value) && ts.isCallExpression(value.expression)
      ? value.expression
      : undefined;
  }

  public transaction(
    node: ts.Node,
    options: { readonly allowDeferred?: boolean } = {},
  ): DrizzleTransaction | undefined {
    let enclosing = node.parent;
    while (enclosing !== undefined && !ts.isFunctionLike(enclosing)) enclosing = enclosing.parent;
    if (
      enclosing === undefined ||
      !(ts.isArrowFunction(enclosing) || ts.isFunctionExpression(enclosing)) ||
      !ts.isBlock(enclosing.body)
    )
      return undefined;
    const call = enclosing.parent;
    const parameter = enclosing.parameters[0]?.name;
    if (
      !ts.isCallExpression(call) ||
      !ts.isPropertyAccessExpression(call.expression) ||
      call.expression.name.text !== 'transaction' ||
      call.arguments[0] !== enclosing ||
      parameter === undefined ||
      !ts.isIdentifier(parameter)
    )
      return undefined;
    const settings = call.arguments[1];
    const behavior = this.properties(settings)?.get('behavior');
    const mode =
      behavior !== undefined && ts.isStringLiteralLike(behavior) ? behavior.text : undefined;
    return mode === 'immediate' ||
      (options.allowDeferred && (settings === undefined || mode === 'deferred'))
      ? { call, body: enclosing.body, parameter: parameter.text }
      : undefined;
  }

  public insert(
    call: ts.CallExpression,
    options: { readonly allowConflict?: boolean } = {},
  ): DrizzleInsert | undefined {
    const { receiver, calls } = this.chain(call);
    const chain = calls.map(({ name }) => name).join('.');
    if (
      chain !== 'insert.values.run' &&
      !(
        options.allowConflict &&
        (chain === 'insert.values.onConflictDoUpdate.run' ||
          chain === 'insert.values.onConflictDoNothing.run')
      )
    )
      return undefined;
    const table = calls[0]?.node.arguments[0];
    const values = this.properties(calls[1]?.node.arguments[0]);
    if (table === undefined || !ts.isIdentifier(table) || values === undefined) return undefined;
    return { call, receiver, table, values };
  }

  public constantNumber(
    expression: ts.Expression,
    seen: ReadonlySet<ts.Node> = new Set(),
  ): number | undefined {
    if (seen.has(expression)) return undefined;
    const visited = new Set([...seen, expression]);
    if (ts.isNumericLiteral(expression)) return Number(expression.text);
    if (ts.isBinaryExpression(expression)) {
      const left = this.constantNumber(expression.left, visited);
      const right = this.constantNumber(expression.right, visited);
      if (left === undefined || right === undefined) return undefined;
      if (expression.operatorToken.kind === ts.SyntaxKind.PlusToken) return left + right;
      if (expression.operatorToken.kind === ts.SyntaxKind.AsteriskToken) return left * right;
      return undefined;
    }
    if (!ts.isIdentifier(expression)) return undefined;
    const value = this.#constantInitializer(expression);
    return value === undefined ? undefined : this.constantNumber(value, visited);
  }

  #constantInitializer(identifier: ts.Identifier): ts.Expression | undefined {
    const local = this.precedingConst(identifier, identifier.text);
    if (local !== undefined) return local;
    const imported = this.imports(identifier);
    if (imported === undefined) return undefined;
    const file = this.importFile(identifier, imported.module);
    const declarations =
      file?.statements
        .filter(ts.isVariableStatement)
        .filter(({ modifiers }) =>
          modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword),
        )
        .flatMap(({ declarationList }) => [...declarationList.declarations])
        .filter(({ name }) => ts.isIdentifier(name) && name.text === imported.name) ?? [];
    const [declaration] = declarations;
    return declarations.length === 1 && declaration !== undefined && this.isConst(declaration)
      ? declaration.initializer
      : undefined;
  }

  public guardsMissingRow(
    statement: ts.Statement | undefined,
    row: string,
    options: { readonly allowAlternatives?: boolean } = {},
  ): boolean {
    if (
      statement === undefined ||
      !ts.isIfStatement(statement) ||
      statement.elseStatement !== undefined
    )
      return false;
    const { thenStatement } = statement;
    const terminal =
      ts.isBlock(thenStatement) && thenStatement.statements.length === 1
        ? thenStatement.statements[0]
        : thenStatement;
    if (
      terminal === undefined ||
      !ts.isReturnStatement(terminal) ||
      (terminal.expression !== undefined && !this.sameIdentifier(terminal.expression, 'undefined'))
    )
      return false;
    let test = statement.expression;
    while (
      options.allowAlternatives !== false &&
      ts.isBinaryExpression(test) &&
      test.operatorToken.kind === ts.SyntaxKind.BarBarToken
    )
      test = test.left;
    if (ts.isPrefixUnaryExpression(test) && test.operator === ts.SyntaxKind.ExclamationToken)
      return this.sameIdentifier(test.operand, row);
    return (
      ts.isBinaryExpression(test) &&
      test.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
      this.sameIdentifier(test.left, row) &&
      this.sameIdentifier(test.right, 'undefined')
    );
  }

  public literal(expression: ts.Expression | undefined): string | number | undefined {
    if (expression === undefined) return undefined;
    if (ts.isStringLiteralLike(expression)) return expression.text;
    if (ts.isNumericLiteral(expression)) return Number(expression.text);
    if (!ts.isPropertyAccessExpression(expression) || !ts.isIdentifier(expression.expression))
      return undefined;
    const { name, expression: owner } = expression;
    const imported = this.imports(owner);
    const file =
      imported === undefined ? owner.getSourceFile() : this.importFile(owner, imported.module);
    const declaration = imported?.name ?? owner.text;
    for (const statement of file?.statements ?? []) {
      if (ts.isEnumDeclaration(statement) && statement.name.text === declaration) {
        const member = statement.members.find(
          (entry) => ts.isIdentifier(entry.name) && entry.name.text === name.text,
        );
        const value = member?.initializer;
        return value !== undefined && (ts.isStringLiteralLike(value) || ts.isNumericLiteral(value))
          ? this.literal(value)
          : undefined;
      }
      if (
        !ts.isVariableStatement(statement) ||
        (statement.declarationList.flags & ts.NodeFlags.Const) === 0
      )
        continue;
      const binding = statement.declarationList.declarations.find(
        (entry) => ts.isIdentifier(entry.name) && entry.name.text === declaration,
      );
      if (binding?.initializer === undefined) continue;
      const value = ts.isAsExpression(binding.initializer)
        ? binding.initializer.expression
        : binding.initializer;
      const member = this.properties(value)?.get(name.text);
      return member !== undefined && (ts.isStringLiteralLike(member) || ts.isNumericLiteral(member))
        ? this.literal(member)
        : undefined;
    }
    return undefined;
  }

  public chain(node: ts.Expression): { receiver: ts.Expression; calls: DrizzleQueryCall[] } {
    let receiver = node;
    const calls: DrizzleQueryCall[] = [];
    while (
      ts.isCallExpression(receiver) &&
      ts.isPropertyAccessExpression(receiver.expression) &&
      receiver.questionDotToken === undefined &&
      receiver.expression.questionDotToken === undefined
    ) {
      calls.unshift({ name: receiver.expression.name.text, node: receiver });
      receiver = receiver.expression.expression;
    }
    return { receiver, calls };
  }

  public properties(
    shape: ts.Expression | undefined,
    conditionalFields = false,
  ): ReadonlyMap<string, ts.Expression> | undefined {
    if (shape === undefined || !ts.isObjectLiteralExpression(shape)) return undefined;
    const result = new Map<string, ts.Expression>();
    const optional = new Set<string>();
    for (const item of shape.properties) {
      if (conditionalFields && ts.isSpreadAssignment(item)) {
        const expression = ts.isParenthesizedExpression(item.expression)
          ? item.expression.expression
          : item.expression;
        const fields =
          ts.isBinaryExpression(expression) &&
          expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
            ? this.properties(expression.right)
            : undefined;
        if (fields === undefined) return undefined;
        for (const key of fields.keys()) {
          if (optional.has(key) || result.has(key)) return undefined;
          optional.add(key);
        }
        continue;
      }
      if (
        !(ts.isPropertyAssignment(item) || ts.isShorthandPropertyAssignment(item)) ||
        !ts.isIdentifier(item.name) ||
        result.has(item.name.text) ||
        optional.has(item.name.text)
      )
        return undefined;
      result.set(item.name.text, ts.isPropertyAssignment(item) ? item.initializer : item.name);
    }
    return result;
  }

  public path(expression: ts.Expression | undefined): RowPath | undefined {
    if (expression === undefined) return undefined;
    const parts: string[] = [];
    let node = expression;
    while (ts.isPropertyAccessExpression(node) && node.questionDotToken === undefined) {
      parts.unshift(node.name.text);
      node = node.expression;
    }
    if (node.kind === ts.SyntaxKind.ThisKeyword) return ['this', ...parts];
    return ts.isIdentifier(node) ? [node.text, ...parts] : undefined;
  }

  public field(expression: ts.Expression | undefined, root: string): string | undefined {
    const path = this.path(expression);
    return path?.length === 2 && path[0] === root ? path[1] : undefined;
  }

  public pathsMatch(expression: ts.Expression | undefined, expected: RowPath): boolean {
    const path = this.path(expression);
    return (
      path?.length === expected.length && path.every((part, index) => part === expected[index])
    );
  }

  public sameValue(first: ts.Expression, second: ts.Expression): boolean {
    const path = this.path(first);
    if (path !== undefined) return this.pathsMatch(second, path);
    const value = this.literal(first);
    return value !== undefined && value === this.literal(second);
  }

  public sameLocalValue(first: ts.Expression, second: ts.Expression): boolean {
    const path = this.path(first);
    const root = path?.[0];
    if (root === undefined || root === 'this' || !this.sameValue(first, second)) return false;
    const binding = this.#lexicalBinding(first, root, true);
    return binding !== undefined && binding === this.#lexicalBinding(second, root, true);
  }

  /** Traces plain paths through preceding const aliases and object destructuring. */
  public localValue(expression: ts.Expression | undefined): DrizzleLocalValue | undefined {
    const path = this.path(expression);
    const root = path?.[0];
    if (expression === undefined || path === undefined || root === undefined || root === 'this')
      return undefined;
    const binding = this.#lexicalBinding(expression, root, true);
    if (binding === undefined || !(ts.isVariableDeclaration(binding) || ts.isParameter(binding)))
      return undefined;
    const fields = this.#boundFields(binding.name, root);
    if (fields === undefined) return undefined;
    const read = [...fields, ...path.slice(1)];
    if (ts.isParameter(binding))
      return binding.initializer === undefined && binding.dotDotDotToken === undefined
        ? { declaration: binding, path: read }
        : undefined;
    if (!this.isConst(binding) || binding.getEnd() > expression.getStart()) return undefined;
    const previous = this.localValue(binding.initializer);
    return previous === undefined
      ? { declaration: binding, path: read }
      : { declaration: previous.declaration, path: [...previous.path, ...read] };
  }

  #boundFields(name: ts.BindingName, root: string): RowPath | undefined {
    if (ts.isIdentifier(name)) return name.text === root ? [] : undefined;
    if (!ts.isObjectBindingPattern(name)) return undefined;
    const [branch, ...other] = name.elements.filter((element) => this.#binds(element.name, root));
    const field = branch?.propertyName ?? branch?.name;
    if (
      branch === undefined ||
      other.length > 0 ||
      field === undefined ||
      !ts.isIdentifier(field) ||
      branch.initializer !== undefined ||
      branch.dotDotDotToken !== undefined
    )
      return undefined;
    const nested = this.#boundFields(branch.name, root);
    return nested === undefined ? undefined : [field.text, ...nested];
  }

  /** Checks for writes to the lease or a constant alias before a witnessed use. */
  public changesLease(body: ts.Node, lease: ts.Identifier, claim: ts.Node, use: ts.Node): boolean {
    return this.#changesBetween(body, claim.getEnd(), use, (value) =>
      this.#leaseMember(value, lease),
    );
  }

  public changesLocal(body: ts.Node, local: DrizzleLocalValue, use: ts.Node): boolean {
    return this.#changesBetween(body, local.declaration.getEnd(), use, (target) =>
      this.#writesLocal(target, local),
    );
  }

  #writesLocal(target: ts.Expression, local: DrizzleLocalValue): boolean {
    if (ts.isObjectLiteralExpression(target))
      return target.properties.some((field) => {
        if (ts.isShorthandPropertyAssignment(field)) return this.#writesLocal(field.name, local);
        if (ts.isPropertyAssignment(field)) return this.#writesLocal(field.initializer, local);
        return ts.isSpreadAssignment(field) && this.#writesLocal(field.expression, local);
      });
    if (ts.isArrayLiteralExpression(target))
      return target.elements.some((field) => this.#writesLocal(field, local));
    if (
      ts.isParenthesizedExpression(target) ||
      ts.isSpreadElement(target) ||
      ts.isElementAccessExpression(target)
    )
      return this.#writesLocal(target.expression, local);
    const value = this.localValue(target);
    return (
      value !== undefined &&
      value.declaration === local.declaration &&
      value.path.slice(0, local.path.length).every((field, index) => field === local.path[index])
    );
  }

  #changesBetween(
    body: ts.Node,
    from: number,
    use: ts.Node,
    affects: (value: ts.Expression) => boolean,
  ): boolean {
    const pending: ts.Node[] = [body];
    for (const node of pending) {
      if (node.getEnd() <= from || node.getStart() >= use.getEnd()) continue;
      if (ts.isBinaryExpression(node)) {
        const operator = node.operatorToken.kind;
        if (
          operator >= ts.SyntaxKind.FirstAssignment &&
          operator <= ts.SyntaxKind.LastAssignment &&
          affects(node.left)
        )
          return true;
      } else if (ts.isDeleteExpression(node) && affects(node.expression)) {
        return true;
      } else if (
        (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
        (node.operator === ts.SyntaxKind.PlusPlusToken ||
          node.operator === ts.SyntaxKind.MinusMinusToken) &&
        affects(node.operand)
      ) {
        return true;
      }
      ts.forEachChild(node, (child) => {
        pending.push(child);
      });
    }
    return false;
  }

  #leaseMember(value: ts.Expression, lease: ts.Identifier): boolean {
    let subject = value;
    while (
      ts.isPropertyAccessExpression(subject) ||
      ts.isElementAccessExpression(subject) ||
      ts.isParenthesizedExpression(subject)
    )
      subject = subject.expression;
    if (!ts.isIdentifier(subject)) return false;
    if (this.sameLocalValue(subject, lease)) return true;
    const alias = this.precedingConst(subject, subject.text);
    return alias !== undefined && this.#leaseMember(alias, lease);
  }

  public imports(
    identifier: ts.Identifier,
    includeTypes = false,
  ): { name: string; module: string } | undefined {
    if (this.#lexicalBinding(identifier, identifier.text, true) !== undefined) return undefined;
    const bindings = identifier
      .getSourceFile()
      .statements.filter(ts.isImportDeclaration)
      .flatMap((statement) => {
        const clause = statement.importClause;
        const named = clause?.namedBindings;
        const specifier = statement.moduleSpecifier;
        if (
          (!includeTypes && clause?.isTypeOnly) ||
          named === undefined ||
          !ts.isNamedImports(named) ||
          !ts.isStringLiteral(specifier)
        )
          return [];
        return named.elements.flatMap((binding) =>
          (includeTypes || !binding.isTypeOnly) && binding.name.text === identifier.text
            ? [{ name: (binding.propertyName ?? binding.name).text, module: specifier.text }]
            : [],
        );
      });
    return bindings.length === 1 ? bindings[0] : undefined;
  }

  public imported(expression: ts.Expression, module: string, name: string): boolean {
    if (!ts.isIdentifier(expression)) return false;
    const binding = this.imports(expression);
    return binding?.module === module && binding.name === name;
  }

  public importedDefault(identifier: ts.Identifier, module: string): boolean {
    return (
      this.#lexicalBinding(identifier, identifier.text, true) === undefined &&
      identifier.getSourceFile().statements.some((statement) => {
        if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))
          return false;
        const clause = statement.importClause;
        return (
          statement.moduleSpecifier.text === module &&
          clause?.isTypeOnly === false &&
          clause.name?.text === identifier.text
        );
      })
    );
  }

  /** Checks whether a standard global is free of a local declaration or import. */
  public isGlobal(identifier: ts.Identifier, name: string): boolean {
    return (
      identifier.text === name &&
      this.#lexicalBinding(identifier, name, true) === undefined &&
      this.imports(identifier, true) === undefined &&
      !identifier.getSourceFile().statements.some((statement) => {
        if (ts.isImportEqualsDeclaration(statement)) return statement.name.text === name;
        if (!ts.isImportDeclaration(statement)) return false;
        const bindings = statement.importClause?.namedBindings;
        return (
          statement.importClause?.name?.text === name ||
          (bindings !== undefined && ts.isNamespaceImport(bindings) && bindings.name.text === name)
        );
      })
    );
  }

  public importFile(from: ts.Identifier, specifier: string): ts.SourceFile | undefined {
    if (!specifier.startsWith('./') && !specifier.startsWith('../')) return undefined;
    const path = posix.normalize(
      posix.join(posix.dirname(from.getSourceFile().fileName), specifier),
    );
    if (path.startsWith('../')) return undefined;
    const base = path.replace(/\.[cm]?[jt]sx?$/u, '');
    const possibilities = [
      ...new Set([path, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`]),
    ].flatMap((candidate) => this.present(this.#source(candidate)));
    return possibilities.length === 1 ? possibilities[0] : undefined;
  }

  public names(reference: ts.Identifier, declaration: ts.Identifier): boolean {
    const owner = declaration.parent;
    if (ts.isVariableDeclaration(owner) && owner.name === declaration) {
      const call = this.#tableInitializer(reference);
      return call !== undefined && call === owner.initializer;
    }
    if (this.#lexicalBinding(reference, reference.text, false) !== undefined) return false;
    if (reference.getSourceFile() === declaration.getSourceFile())
      return reference.text === declaration.text;
    const binding = this.imports(reference);
    return (
      binding?.name === declaration.text &&
      this.importFile(reference, binding.module) === declaration.getSourceFile()
    );
  }

  #lexicalBinding(reference: ts.Node, name: string, moduleScope: boolean): ts.Node | undefined {
    let node = reference.parent;
    while (node !== undefined) {
      if (ts.isBlock(node) || (moduleScope && ts.isSourceFile(node))) {
        for (const statement of node.statements) {
          if (ts.isVariableStatement(statement)) {
            const declaration = statement.declarationList.declarations.find((entry) =>
              this.#binds(entry.name, name),
            );
            if (declaration !== undefined) return declaration;
          } else if (
            (ts.isClassDeclaration(statement) ||
              ts.isFunctionDeclaration(statement) ||
              ts.isEnumDeclaration(statement)) &&
            this.sameIdentifier(statement.name, name)
          )
            return statement;
        }
      }
      if (ts.isFunctionLike(node)) {
        const parameter = node.parameters.find((entry) => this.#binds(entry.name, name));
        if (parameter !== undefined) return parameter;
      }
      if (
        ts.isCatchClause(node) &&
        node.variableDeclaration !== undefined &&
        this.#binds(node.variableDeclaration.name, name)
      )
        return node.variableDeclaration;
      if (
        (ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node)) &&
        node.initializer !== undefined &&
        ts.isVariableDeclarationList(node.initializer)
      ) {
        const declaration = node.initializer.declarations.find((entry) =>
          this.#binds(entry.name, name),
        );
        if (declaration !== undefined) return declaration;
      }
      node = node.parent;
    }
    return undefined;
  }

  #binds(binding: ts.BindingName, name: string): boolean {
    return ts.isIdentifier(binding)
      ? binding.text === name
      : binding.elements.some(
          (element) => ts.isBindingElement(element) && this.#binds(element.name, name),
        );
  }

  public sameIdentifier(node: ts.Node | undefined, expected: ts.Identifier | string): boolean {
    return (
      node !== undefined &&
      ts.isIdentifier(node) &&
      node.text === (typeof expected === 'string' ? expected : expected.text)
    );
  }

  public isConst(node: ts.VariableDeclaration): boolean {
    return (
      ts.isVariableDeclarationList(node.parent) && (node.parent.flags & ts.NodeFlags.Const) !== 0
    );
  }

  public present<Value>(value: Value | undefined): readonly Value[] {
    return value === undefined ? [] : [value];
  }
}
