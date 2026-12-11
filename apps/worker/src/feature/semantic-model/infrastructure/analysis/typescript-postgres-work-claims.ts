import ts from 'typescript';
import { SqlWorkCorrelation } from './sql-work-correlation';
import type { TypeScriptDrizzleSyntax } from './typescript-drizzle-syntax';

interface ParameterizedSqlCall {
  readonly call: ts.CallExpression;
  readonly query: string;
  readonly parameters: readonly ts.Expression[];
}

interface PostgresExecutor {
  readonly owner: ts.ClassDeclaration;
  readonly argumentIndex: number;
}

/** Checks the parameterized SQL and adapters for a single locked PostgreSQL claim. */
export class TypeScriptPostgresWorkClaims {
  readonly #syntax: TypeScriptDrizzleSyntax;
  readonly #source: (path: string) => ts.SourceFile | undefined;

  public constructor(
    syntax: TypeScriptDrizzleSyntax,
    source: (path: string) => ts.SourceFile | undefined,
  ) {
    this.#syntax = syntax;
    this.#source = source;
  }

  public prove(
    schema: string,
    writes: readonly ts.CallExpression[],
    claims: readonly ts.CallExpression[],
  ) {
    const write = this.#parameterizedSql(writes, 'execute', /^\s*insert\b/iu);
    const claim = this.#parameterizedSql(claims, 'first', /^\s*with\b/iu);
    if (write === undefined || claim === undefined) return undefined;
    const known = SqlWorkCorrelation.correlateLocked(schema, write.query, claim.query);
    const adapter = this.#postgresAdapter(claim.call);
    const transaction = this.#postgresTransaction(write.call);
    const executor = this.#postgresExecutor(claim.call);
    if (
      known === undefined ||
      adapter === undefined ||
      transaction === undefined ||
      executor === undefined ||
      !write.parameters.every((value) => this.#postgresScalar(value) !== undefined) ||
      !this.#postgresClaimBindings(claim.parameters, known.bindings)
    )
      return undefined;
    return { known, adapter, transaction, executor, write: write.call, claim: claim.call };
  }

  public dispatchDatabase(
    invocation: ts.CallExpression,
    executor: PostgresExecutor,
  ):
    | {
        open: ts.CallExpression;
        method: ts.MethodDeclaration;
        fallback: ts.BinaryExpression | undefined;
      }
    | undefined {
    const claim = invocation.expression;
    const receiver = ts.isPropertyAccessExpression(claim) ? claim.expression : undefined;
    if (receiver === undefined || !ts.isIdentifier(receiver)) return undefined;
    const instance = this.#syntax.precedingConst(receiver, receiver.text);
    const owner = ts.findAncestor(invocation.parent, ts.isFunctionLike);
    if (
      instance === undefined ||
      !ts.isNewExpression(instance) ||
      !ts.isIdentifier(instance.expression) ||
      executor.owner.name === undefined ||
      !this.#syntax.names(instance.expression, executor.owner.name) ||
      owner === undefined ||
      this.#syntax.changesLease(owner, receiver, instance, invocation)
    )
      return undefined;
    const input = this.#syntax.localValue(instance.arguments?.[executor.argumentIndex]);
    if (
      input === undefined ||
      !ts.isVariableDeclaration(input.declaration) ||
      input.path.length !== 1 ||
      input.path[0] !== 'db' ||
      this.#syntax.changesLocal(owner, input, invocation)
    )
      return undefined;
    const source = input.declaration.initializer;
    if (source === undefined) return undefined;
    const fallback =
      ts.isBinaryExpression(source) &&
      source.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
        ? source
        : undefined;
    const open = fallback?.right ?? source;
    if (
      !ts.isCallExpression(open) ||
      open.arguments.length !== 1 ||
      !ts.isPropertyAccessExpression(open.expression) ||
      open.expression.name.text !== 'open'
    )
      return undefined;
    const database = this.#importedPostgresClass(open, 'database-postgres');
    if (
      database === undefined ||
      (fallback !== undefined && !this.#optionalDatabase(fallback.left, owner, database))
    )
      return undefined;
    const method = this.#poolFactory(database);
    return method === undefined ? undefined : { open, method, fallback };
  }

  #optionalDatabase(
    value: ts.Expression,
    owner: ts.SignatureDeclaration,
    database: ts.ClassDeclaration,
  ): boolean {
    if (
      !ts.isPropertyAccessExpression(value) ||
      !ts.isIdentifier(value.expression) ||
      !ts.isIdentifier(value.name)
    )
      return false;
    const reference = value.expression;
    const name = value.name;
    const parameter = owner.parameters.find(
      ({ name }) => ts.isIdentifier(name) && this.#syntax.sameLocalValue(reference, name),
    );
    const fields =
      parameter?.type !== undefined && ts.isTypeLiteralNode(parameter.type)
        ? parameter.type.members.filter(
            (member): member is ts.PropertySignature =>
              ts.isPropertySignature(member) && this.#syntax.sameIdentifier(member.name, name),
          )
        : [];
    const [field] = fields;
    const type = field?.type;
    if (
      fields.length !== 1 ||
      field?.questionToken === undefined ||
      !field.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ReadonlyKeyword) ||
      type === undefined ||
      !ts.isTypeReferenceNode(type) ||
      !ts.isIdentifier(type.typeName)
    )
      return false;
    const imported = this.#syntax.imports(type.typeName, true);
    return (
      imported !== undefined &&
      imported.name === database.name?.text &&
      this.#postgresSource(type.typeName, imported.module, 'database-postgres') ===
        database.getSourceFile()
    );
  }

  #poolFactory(database: ts.ClassDeclaration): ts.MethodDeclaration | undefined {
    const constructor = database.members.filter(ts.isConstructorDeclaration);
    const [initializer] = constructor;
    const fields = database.members.filter(
      (member): member is ts.PropertyDeclaration =>
        ts.isPropertyDeclaration(member) && this.#syntax.sameIdentifier(member.name, 'db'),
    );
    if (
      constructor.length !== 1 ||
      !initializer?.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.PrivateKeyword) ||
      database.name === undefined ||
      fields.length !== 1 ||
      fields[0]?.initializer !== undefined ||
      !fields[0]?.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ReadonlyKeyword)
    )
      return undefined;
    const open = this.#staticMethod(database, 'open');
    const [returned] = open?.body?.statements ?? [];
    if (
      open?.body?.statements.length !== 1 ||
      returned === undefined ||
      !ts.isReturnStatement(returned) ||
      returned.expression === undefined ||
      !ts.isNewExpression(returned.expression) ||
      !ts.isIdentifier(returned.expression.expression) ||
      !this.#syntax.names(returned.expression.expression, database.name) ||
      returned.expression.arguments?.length !== 1
    )
      return undefined;
    const [pool] = returned.expression.arguments;
    if (
      pool === undefined ||
      !ts.isNewExpression(pool) ||
      !ts.isPropertyAccessExpression(pool.expression) ||
      pool.expression.name.text !== 'Pool' ||
      !ts.isIdentifier(pool.expression.expression) ||
      !this.#syntax.importedDefault(pool.expression.expression, 'pg')
    )
      return undefined;
    const [assigned, ...listeners] = initializer.body?.statements ?? [];
    const parameter = initializer.parameters[0];
    if (
      assigned === undefined ||
      !ts.isExpressionStatement(assigned) ||
      !listeners.every((statement) => this.#poolListener(statement, parameter))
    )
      return undefined;
    const assignment = assigned.expression;
    if (
      !ts.isBinaryExpression(assignment) ||
      assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isPropertyAccessExpression(assignment.left) ||
      assignment.left.expression.kind !== ts.SyntaxKind.ThisKeyword ||
      assignment.left.name.text !== 'db' ||
      !ts.isCallExpression(assignment.right) ||
      !this.#syntax.imported(assignment.right.expression, 'drizzle-orm/node-postgres', 'drizzle')
    )
      return undefined;
    const [client] = assignment.right.arguments;
    return client !== undefined && this.#passesParameter(client, parameter) ? open : undefined;
  }

  #poolListener(statement: ts.Statement, parameter: ts.ParameterDeclaration | undefined): boolean {
    if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression))
      return false;
    const { expression, arguments: args } = statement.expression;
    const [event, listener] = args;
    const mentionsInstance = (node: ts.Node): boolean =>
      node.kind === ts.SyntaxKind.ThisKeyword ||
      ts.forEachChild(node, (child) => (mentionsInstance(child) ? true : undefined)) === true;
    return (
      ts.isPropertyAccessExpression(expression) &&
      expression.name.text === 'on' &&
      this.#passesParameter(expression.expression, parameter) &&
      args.length === 2 &&
      event !== undefined &&
      ts.isStringLiteral(event) &&
      listener !== undefined &&
      ts.isArrowFunction(listener) &&
      !mentionsInstance(listener)
    );
  }

  #parameterizedSql(
    calls: readonly ts.CallExpression[],
    method: 'execute' | 'first',
    operation: RegExp,
  ): ParameterizedSqlCall | undefined {
    const matches = calls.flatMap((call): ParameterizedSqlCall[] => {
      const expression = call.expression;
      const query = call.arguments[method === 'first' ? 1 : 0];
      if (
        !ts.isPropertyAccessExpression(expression) ||
        expression.name.text !== method ||
        call.arguments.length !== (method === 'first' ? 2 : 1) ||
        query === undefined ||
        !ts.isTaggedTemplateExpression(query) ||
        !this.#syntax.imported(query.tag, 'drizzle-orm', 'sql') ||
        !ts.isTemplateExpression(query.template)
      )
        return [];
      const { head, templateSpans } = query.template;
      if (
        !operation.test(head.text) ||
        [head, ...templateSpans.map(({ literal }) => literal)].some(({ text }) =>
          text.includes('?'),
        )
      )
        return [];
      const parameters = templateSpans.map(({ expression }) => expression);
      const text =
        head.text +
        templateSpans.map(({ literal }, index) => `?${index + 1}${literal.text}`).join('');
      return [{ call, query: text, parameters }];
    });
    return matches.length === 1 ? matches[0] : undefined;
  }

  #postgresClaimBindings(
    parameters: readonly ts.Expression[],
    bindings: NonNullable<ReturnType<typeof SqlWorkCorrelation.correlateLocked>>['bindings'],
  ): boolean {
    const workspace = parameters[bindings.selectPartition];
    const updateWorkspace = parameters[bindings.updatePartition];
    const now = parameters[bindings.due];
    const expired = parameters[bindings.expired];
    const token = parameters[bindings.token];
    const expires = parameters[bindings.expires];
    if (
      new Set(Object.values(bindings)).size !== parameters.length ||
      workspace === undefined ||
      updateWorkspace === undefined ||
      now === undefined ||
      expired === undefined ||
      token === undefined ||
      !ts.isIdentifier(token) ||
      expires === undefined ||
      this.#postgresScalar(workspace) !== ts.SyntaxKind.StringKeyword ||
      this.#postgresScalar(now) !== ts.SyntaxKind.NumberKeyword ||
      !this.#syntax.sameLocalValue(workspace, updateWorkspace) ||
      !this.#syntax.sameLocalValue(now, expired) ||
      !ts.isBinaryExpression(expires) ||
      expires.operatorToken.kind !== ts.SyntaxKind.PlusToken ||
      !this.#syntax.sameLocalValue(now, expires.left)
    )
      return false;
    const duration = this.#syntax.constantNumber(expires.right);
    const generated = this.#syntax.precedingConst(token, token.text);
    return (
      duration !== undefined &&
      Number.isSafeInteger(duration) &&
      duration > 0 &&
      generated !== undefined &&
      ts.isCallExpression(generated) &&
      generated.arguments.length === 0 &&
      this.#syntax.imported(generated.expression, 'node:crypto', 'randomUUID')
    );
  }

  #postgresScalar(
    expression: ts.Expression,
  ): ts.SyntaxKind.NumberKeyword | ts.SyntaxKind.StringKeyword | undefined {
    const local = this.#syntax.localValue(expression);
    if (local === undefined) return undefined;
    const { declaration, path } = local;
    if (ts.isVariableDeclaration(declaration)) {
      const source = declaration.initializer;
      return path.length === 0 &&
        source !== undefined &&
        ts.isCallExpression(source) &&
        source.arguments.length === 0 &&
        ts.isPropertyAccessExpression(source.expression) &&
        source.expression.name.text === 'now' &&
        ts.isIdentifier(source.expression.expression) &&
        this.#syntax.isGlobal(source.expression.expression, 'Date')
        ? ts.SyntaxKind.NumberKeyword
        : undefined;
    }
    const type = declaration.type;
    if (path.length === 0) return this.#scalarKeyword(type);
    if (
      path.length !== 1 ||
      type === undefined ||
      !ts.isTypeReferenceNode(type) ||
      !ts.isIdentifier(type.typeName)
    )
      return undefined;
    const imported = this.#syntax.imports(type.typeName, true);
    const source =
      imported === undefined
        ? type.getSourceFile()
        : this.#syntax.importFile(type.typeName, imported.module);
    const definitions = source?.statements.filter(
      (node): node is ts.InterfaceDeclaration =>
        ts.isInterfaceDeclaration(node) &&
        node.name.text === (imported?.name ?? type.typeName.getText()),
    );
    const definition = definitions?.length === 1 ? definitions[0] : undefined;
    const fields = definition?.members.filter(
      (node): node is ts.PropertySignature =>
        ts.isPropertySignature(node) && ts.isIdentifier(node.name) && node.name.text === path[0],
    );
    return fields?.length === 1 && fields[0]?.questionToken === undefined
      ? this.#scalarKeyword(fields[0]?.type)
      : undefined;
  }

  #scalarKeyword(
    type: ts.TypeNode | undefined,
  ): ts.SyntaxKind.NumberKeyword | ts.SyntaxKind.StringKeyword | undefined {
    const kind = type?.kind;
    return kind === ts.SyntaxKind.StringKeyword || kind === ts.SyntaxKind.NumberKeyword
      ? kind
      : undefined;
  }

  #postgresTransaction(
    write: ts.CallExpression,
  ): { call: ts.CallExpression; method: ts.MethodDeclaration } | undefined {
    const operation = ts.findAncestor(write.parent, ts.isFunctionLike);
    const call = operation?.parent;
    const expression = write.expression;
    const awaited = write.parent;
    const statement = awaited.parent;
    if (
      operation === undefined ||
      !ts.isArrowFunction(operation) ||
      !ts.isBlock(operation.body) ||
      !ts.isAwaitExpression(awaited) ||
      !ts.isExpressionStatement(statement) ||
      statement.parent !== operation.body ||
      call === undefined ||
      !ts.isCallExpression(call) ||
      !ts.isPropertyAccessExpression(call.expression) ||
      call.expression.name.text !== 'transaction' ||
      call.arguments.length !== 2 ||
      call.arguments[1] !== operation ||
      this.#postgresExecutor(call) === undefined ||
      !ts.isPropertyAccessExpression(expression) ||
      !this.#passesParameter(expression.expression, operation.parameters[0])
    )
      return undefined;
    const suffix = operation.body.statements.slice(
      operation.body.statements.indexOf(statement) + 1,
    );
    const [exit] = suffix;
    if (
      suffix.length > 1 ||
      (exit !== undefined &&
        (!ts.isReturnStatement(exit) ||
          (exit.expression !== undefined && !ts.isStringLiteral(exit.expression))))
    )
      return undefined;
    const owner = this.#importedPostgresClass(call, 'database-postgres');
    const method = owner === undefined ? undefined : this.#staticMethod(owner, 'transaction');
    const [lease, transaction] = method?.body?.statements ?? [];
    const [client] =
      lease !== undefined && ts.isVariableStatement(lease)
        ? lease.declarationList.declarations
        : [];
    const [returned] =
      transaction !== undefined && ts.isTryStatement(transaction)
        ? transaction.tryBlock.statements
        : [];
    if (
      method === undefined ||
      method.parameters.length !== 3 ||
      method.body?.statements.length !== 2 ||
      transaction === undefined ||
      !ts.isTryStatement(transaction) ||
      transaction.catchClause !== undefined ||
      transaction.tryBlock.statements.length !== 1 ||
      client?.initializer === undefined ||
      returned === undefined ||
      !ts.isReturnStatement(returned) ||
      returned.expression === undefined
    )
      return undefined;
    const connect = this.#syntax.awaitedInvocation(client.initializer);
    const delegated = this.#syntax.awaitedInvocation(returned.expression);
    if (
      connect === undefined ||
      connect.arguments.length !== 0 ||
      !ts.isPropertyAccessExpression(connect.expression) ||
      connect.expression.name.text !== 'connect' ||
      delegated === undefined ||
      !ts.isPropertyAccessExpression(delegated.expression) ||
      delegated.expression.name.text !== 'transaction' ||
      delegated.arguments.length !== 2 ||
      !delegated.arguments.every((argument, index) =>
        this.#passesParameter(argument, method.parameters[index + 1]),
      )
    )
      return undefined;
    const pool = this.#syntax.localValue(connect.expression.expression);
    const factory = delegated.expression.expression;
    const connection = ts.isCallExpression(factory)
      ? this.#syntax.localValue(factory.arguments[0])
      : undefined;
    if (
      pool?.declaration !== method.parameters[0] ||
      pool?.path.join('.') !== '$client' ||
      !ts.isCallExpression(factory) ||
      !this.#syntax.imported(factory.expression, 'drizzle-orm/node-postgres', 'drizzle') ||
      connection?.declaration !== client ||
      connection?.path.length !== 0
    )
      return undefined;
    return { call, method };
  }

  #postgresExecutor(call: ts.CallExpression): PostgresExecutor | undefined {
    const executor = call.arguments[0];
    const method = ts.findAncestor(call.parent, ts.isMethodDeclaration);
    const owner = method?.parent;
    if (
      executor === undefined ||
      !ts.isPropertyAccessExpression(executor) ||
      executor.questionDotToken !== undefined ||
      executor.expression.kind !== ts.SyntaxKind.ThisKeyword ||
      method === undefined ||
      method.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.StaticKeyword) ||
      owner === undefined ||
      !ts.isClassDeclaration(owner)
    )
      return undefined;
    const constructors = owner.members.filter(ts.isConstructorDeclaration);
    const constructor = constructors.length === 1 ? constructors[0] : undefined;
    const parameter = constructor?.parameters.find(
      ({ name, modifiers }) =>
        ts.isIdentifier(name) &&
        name.text === executor.name.text &&
        modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ReadonlyKeyword),
    );
    if (
      constructor?.body?.statements.length !== 0 ||
      parameter === undefined ||
      !this.#postgresExecutorType(parameter.type)
    )
      return undefined;
    return { owner, argumentIndex: constructor.parameters.indexOf(parameter) };
  }

  #postgresExecutorType(type: ts.TypeNode | undefined): boolean {
    if (type === undefined || !ts.isTypeReferenceNode(type) || !ts.isIdentifier(type.typeName))
      return false;
    if (this.#nodePgDatabase(type)) return true;
    const imported = this.#syntax.imports(type.typeName, true);
    const source =
      imported === undefined
        ? type.getSourceFile()
        : this.#postgresSource(type.typeName, imported.module, 'database-postgres');
    const aliases = source?.statements.filter(
      (node): node is ts.TypeAliasDeclaration =>
        ts.isTypeAliasDeclaration(node) &&
        node.name.text === (imported?.name ?? type.typeName.getText()) &&
        (imported === undefined ||
          node.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword) === true),
    );
    const alias = aliases?.length === 1 ? aliases[0]?.type : undefined;
    if (alias === undefined) return false;
    if (!ts.isIntersectionTypeNode(alias)) return this.#nodePgDatabase(alias);
    const parts = alias.types.filter((part) => !this.#nodePgDatabase(part));
    const [client] = parts;
    const member =
      client !== undefined && ts.isTypeLiteralNode(client) && client.members.length === 1
        ? client.members[0]
        : undefined;
    return (
      alias.types.length === 2 &&
      parts.length === 1 &&
      member !== undefined &&
      ts.isPropertySignature(member) &&
      member.name.getText() === '$client'
    );
  }

  #nodePgDatabase(type: ts.TypeNode): boolean {
    if (!ts.isTypeReferenceNode(type) || !ts.isIdentifier(type.typeName)) return false;
    const binding = this.#syntax.imports(type.typeName, true);
    return binding?.name === 'NodePgDatabase' && binding.module === 'drizzle-orm/node-postgres';
  }

  #passesParameter(
    argument: ts.Expression,
    parameter: ts.ParameterDeclaration | undefined,
  ): boolean {
    const reference = this.#syntax.localValue(argument);
    return (
      parameter !== undefined && reference?.declaration === parameter && reference.path.length === 0
    );
  }

  #importedPostgresClass(
    call: ts.CallExpression,
    entry: 'postgres-query' | 'database-postgres',
  ): ts.ClassDeclaration | undefined {
    const access = call.expression;
    if (!ts.isPropertyAccessExpression(access) || !ts.isIdentifier(access.expression))
      return undefined;
    const owner = access.expression;
    const imported = this.#syntax.imports(owner);
    if (imported === undefined) return undefined;
    const source = this.#postgresSource(owner, imported.module, entry);
    const definitions = source?.statements.filter(
      (node): node is ts.ClassDeclaration =>
        ts.isClassDeclaration(node) &&
        node.name?.text === imported.name &&
        node.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword) === true,
    );
    return definitions?.length === 1 ? definitions[0] : undefined;
  }

  #postgresSource(
    owner: ts.Identifier,
    imported: string,
    entry: 'postgres-query' | 'database-postgres',
  ): ts.SourceFile | undefined {
    return (
      this.#syntax.importFile(owner, imported) ??
      (imported === `@narys/shared/architecture/infrastructure/adapters/postgres/${entry}`
        ? this.#source(
            `packages/shared/src/feature/architecture/infrastructure/adapters/postgres/${entry}.ts`,
          )
        : undefined)
    );
  }

  #postgresAdapter(call: ts.CallExpression): ts.MethodDeclaration | undefined {
    const definition = this.#importedPostgresClass(call, 'postgres-query');
    if (definition === undefined) return undefined;
    const first = this.#staticSqlMethod(definition, 'first');
    const rows = this.#staticSqlMethod(definition, 'rows');
    if (
      first === undefined ||
      rows === undefined ||
      !ts.isElementAccessExpression(first.value) ||
      !ts.isNumericLiteral(first.value.argumentExpression) ||
      first.value.argumentExpression.text !== '0' ||
      !ts.isPropertyAccessExpression(rows.value) ||
      rows.value.name.text !== 'rows'
    )
      return undefined;
    const read = this.#syntax.awaitedInvocation(first.value.expression);
    const execute = this.#syntax.awaitedInvocation(rows.value.expression);
    if (
      read === undefined ||
      execute === undefined ||
      !ts.isPropertyAccessExpression(read.expression) ||
      read.expression.expression.kind !== ts.SyntaxKind.ThisKeyword ||
      read.expression.name.text !== 'rows' ||
      !ts.isPropertyAccessExpression(execute.expression) ||
      execute.expression.name.text !== 'execute' ||
      read.arguments.length !== 2 ||
      execute.arguments.length !== 1 ||
      !read.arguments.every((argument, index) =>
        this.#passesParameter(argument, first.method.parameters[index]),
      ) ||
      !this.#passesParameter(execute.expression.expression, rows.method.parameters[0]) ||
      execute.arguments[0] === undefined ||
      !this.#passesParameter(execute.arguments[0], rows.method.parameters[1])
    )
      return undefined;
    return first.method;
  }

  #staticSqlMethod(
    owner: ts.ClassDeclaration,
    name: string,
  ): { method: ts.MethodDeclaration; value: ts.Expression } | undefined {
    const method = this.#staticMethod(owner, name);
    const [statement] = method?.body?.statements ?? [];
    return method !== undefined &&
      method.parameters.length === 2 &&
      method.body?.statements.length === 1 &&
      statement !== undefined &&
      ts.isReturnStatement(statement) &&
      statement.expression !== undefined
      ? { method, value: statement.expression }
      : undefined;
  }

  #staticMethod(owner: ts.ClassDeclaration, name: string): ts.MethodDeclaration | undefined {
    const methods = owner.members.filter(
      (member): member is ts.MethodDeclaration =>
        ts.isMethodDeclaration(member) &&
        ts.isIdentifier(member.name) &&
        member.name.text === name &&
        member.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.StaticKeyword) === true,
    );
    return methods.length === 1 ? methods[0] : undefined;
  }
}
