import ts from 'typescript';
import type { OnboardingHandoff, OnboardingLocator, RouteEntry } from './onboarding-evidence';
import type { OnboardingProgram, SourceCall, SourceFrame } from './onboarding-program';

/** Proves the first-map worker's source-defined outputs through its actual receiver bindings. */
export class OnboardingWorkflowEvidence {
  constructor(
    private readonly program: OnboardingProgram,
    private readonly locate: (node: ts.Node, end?: number) => OnboardingLocator,
  ) {}

  /** Ties a rendered default-client sign-in choice to the mounted auth provider. */
  signIn(
    root: string,
    clients: readonly {
      readonly path: readonly SourceCall[];
      readonly wiring: readonly ts.Node[];
    }[],
    source: ReadonlyMap<string, string>,
  ): readonly OnboardingHandoff[] {
    const prefix = root === '.' ? '' : root + '/';
    const manifest = source.get(prefix + 'package.json');
    if (!manifest || !/"better-auth"\s*:\s*"[^"\s]+"/.test(manifest)) return [];
    const routes = this.program.files.filter((file) => {
      const path = this.program.path(file);
      return (
        path.startsWith(prefix) &&
        /^(?:src\/)?app\/api\/auth\/\[\.\.\.[^/]+\]\/route\.ts$/.test(path.slice(prefix.length))
      );
    });
    const [route] = routes;
    if (!route || routes.length !== 1) return [];
    const delegation = this.program
      .reachableNodes(route, ts.isCallExpression)
      .find(
        (call) =>
          this.program.imported(call.expression, 'better-auth/next-js', 'toNextJsHandler') &&
          ts.isVariableDeclaration(call.parent) &&
          ts.isObjectBindingPattern(call.parent.name) &&
          call.parent.name.elements.some(({ name }) => name.getText() === 'POST') &&
          ts.isVariableStatement(call.parent.parent.parent) &&
          call.parent.parent.parent.modifiers?.some(
            ({ kind }) => kind === ts.SyntaxKind.ExportKeyword,
          ),
      );
    const handler = delegation?.arguments[0];
    if (!delegation || !handler || !ts.isArrowFunction(handler) || !ts.isBlock(handler.body))
      return [];
    const request = handler.parameters[0]?.name;
    if (!request) return [];
    const dispatch = this.program
      .reachableNodes(handler.body, ts.isCallExpression)
      .find(
        (call) =>
          this.memberCall(call, 'handler') &&
          this.sameDeclaration(call.arguments[0], request) &&
          ts.isReturnStatement(call.parent),
      );
    if (!dispatch || !ts.isPropertyAccessExpression(dispatch.expression)) return [];
    const receiver = dispatch.expression.expression;
    if (!ts.isIdentifier(receiver)) return [];
    const auth = this.assignedIn(route, receiver);
    if (!auth || !ts.isCallExpression(auth)) return [];
    const configuration = this.authConfiguration(
      this.program.target({ node: auth, frame: { body: handler } }),
    );
    if (!configuration) return [];
    return clients.flatMap(({ path, wiring }) => {
      const action = path.at(-1);
      const called = action?.node.expression;
      if (
        !action ||
        !called ||
        !ts.isPropertyAccessExpression(called) ||
        called.name.text !== 'social' ||
        !ts.isPropertyAccessExpression(called.expression) ||
        called.expression.name.text !== 'signIn'
      )
        return [];
      const client = this.program.access(
        { expression: called.expression.expression, frame: action.frame },
        0,
        false,
      ).expression;
      if (
        !ts.isCallExpression(client) ||
        client.arguments.length !== 0 ||
        !this.program.imported(client.expression, 'better-auth/react', 'createAuthClient')
      )
        return [];
      const options = action.node.arguments[0];
      const provider =
        options &&
        ts.isObjectLiteralExpression(options) &&
        this.program.property(options, 'provider');
      if (!provider || !ts.isStringLiteral(provider)) return [];
      const configured = this.program.property(configuration.providers, provider.text);
      if (!configured || !ts.isObjectLiteralExpression(configured)) return [];
      const origin = this.locate(action.node);
      const target = this.locate(configured, configured.getStart() + 1);
      return [
        {
          kind: 'sign-in-provider',
          source: { role: 'Browser', label: 'Start ' + provider.text + ' sign-in', anchor: origin },
          target: {
            role: 'Web server',
            label: 'Configure ' + provider.text + ' sign-in',
            anchor: target,
          },
          evidence: [
            { role: 'sign-in', ...origin },
            { role: 'provider', ...target },
            { role: 'mounted-handler', ...this.locate(delegation.expression) },
            { role: 'request-dispatch', ...this.locate(dispatch) },
            { role: 'auth-instance', ...this.locate(auth) },
            { role: 'session-storage', ...this.locate(configuration.database) },
            ...wiring.map((item) => ({ role: 'client-binding', ...this.locate(item) })),
          ],
        },
      ];
    });
  }

  /** Checks the protected operation and the concrete request session it consumes. */
  sessionReads(
    routes: readonly RouteEntry[],
    storedWork: readonly OnboardingHandoff[],
  ): readonly OnboardingHandoff[] {
    return routes.flatMap<OnboardingHandoff>((route) => {
      const configuring = route.method === 'POST';
      if ((!configuring && route.method !== 'GET') || !route.declaration.body) return [];
      const calls = this.program.calls({ body: route.declaration });
      for (const call of calls) {
        if (!this.memberCall(call.node, configuring ? 'configure' : 'read')) continue;
        const view = this.program.target(call);
        const input = call.node.arguments[0];
        if (!view || !input || !ts.isObjectLiteralExpression(input)) continue;
        const forwardedSession = this.forwardedProperty(input, 'sessionId', configuring);
        const sessionInput = forwardedSession
          ? this.program.access({ expression: forwardedSession, frame: call.frame }, 0, false)
              .expression
          : undefined;
        const session =
          sessionInput &&
          ts.isBinaryExpression(sessionInput) &&
          sessionInput.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
            ? sessionInput.left
            : sessionInput;
        if (
          !session ||
          !ts.isPropertyAccessExpression(session) ||
          session.name.text !== 'sessionId' ||
          !ts.isPropertyAccessExpression(session.expression) ||
          session.expression.name.text !== 'session'
        )
          continue;
        const serviceValue = this.program.access(
          { expression: session.expression.expression, frame: call.frame },
          0,
          false,
        ).expression;
        if (!ts.isCallExpression(serviceValue)) continue;
        const services = this.program.target({ node: serviceValue, frame: call.frame });
        if (!services || ts.isSourceFile(services.body)) continue;
        const lookup = this.program
          .calls(services)
          .find(({ node }) => this.memberCall(node, 'getSession'));
        const lookupPath = lookup?.node.expression;
        if (
          !lookup ||
          !lookupPath ||
          !ts.isPropertyAccessExpression(lookupPath) ||
          !ts.isPropertyAccessExpression(lookupPath.expression) ||
          lookupPath.expression.name.text !== 'api'
        )
          continue;
        const request = route.declaration.parameters[0]?.name;
        const headers = lookup.node.arguments[0];
        const webHeaders = serviceValue.arguments[0];
        const providedHeaders =
          headers &&
          ts.isObjectLiteralExpression(headers) &&
          this.program.property(headers, 'headers');
        const supplied = services.body.parameters[0]?.name;
        if (
          !request ||
          !supplied ||
          !webHeaders ||
          !ts.isPropertyAccessExpression(webHeaders) ||
          webHeaders.name.text !== 'headers' ||
          !this.sameDeclaration(webHeaders.expression, request) ||
          !providedHeaders ||
          !this.sameDeclaration(providedHeaders, supplied)
        )
          continue;
        const authBinding = this.program.declaration(lookupPath.expression.expression);
        if (
          !authBinding ||
          !ts.isBindingElement(authBinding) ||
          !ts.isObjectBindingPattern(authBinding.parent) ||
          !ts.isVariableDeclaration(authBinding.parent.parent)
        )
          continue;
        const cache = authBinding.parent.parent.initializer;
        if (!cache || !ts.isIdentifier(cache)) continue;
        const configurationObject = this.assignedIn(cache.getSourceFile(), cache);
        const auth =
          configurationObject &&
          ts.isObjectLiteralExpression(configurationObject) &&
          this.program.property(
            configurationObject,
            authBinding.propertyName?.getText() ?? authBinding.name.getText(),
          );
        const configured =
          auth &&
          ts.isCallExpression(auth) &&
          this.authConfiguration(this.program.target({ node: auth, frame: services }));
        if (!configured || !auth) continue;
        const lookupValue = this.variable(lookup.node);
        if (!lookupValue || !this.sessionAssigned(services.body, lookupValue.name)) continue;
        const from = this.locate(lookup.node);
        const target = this.locate(configured.database);
        const common = [
          {
            role: 'request-entry',
            ...this.locate(route.declaration, route.declaration.body?.getStart()),
          },
          { role: 'header-forwarding', ...this.locate(serviceValue) },
          { role: 'session-forwarding', ...this.locate(sessionInput ?? session) },
          { role: 'auth-instance', ...this.locate(auth) },
          ...(route.registration
            ? [{ role: 'route-registration', ...this.locate(route.registration) }]
            : []),
        ];
        if (configuring) {
          const gate = this.configuredWrite(
            route,
            input,
            call,
            view,
            session.expression.expression,
            storedWork,
          );
          if (!gate) continue;
          const entry = this.locate(route.declaration, route.declaration.body.getStart());
          const authorize = this.locate(gate.authorize);
          const validation = this.requestValidation(call, input);
          return [
            {
              kind: 'workspace-configure-guard',
              source: { role: 'Web server', label: route.method + ' ' + route.path, anchor: entry },
              target: {
                role: 'Web server',
                label: 'Check maintainer permission to configure',
                anchor: authorize,
              },
              ...(validation && { validation }),
              evidence: [
                ...common,
                { role: 'session-lookup', ...from },
                { role: 'configure-gate', ...authorize },
                { role: 'configure-call', ...this.locate(call.node) },
                { role: 'maintainer-guard', ...this.locate(gate.guard) },
                { role: 'repository-check', ...this.locate(gate.repositoryCheck) },
                { ...gate.write, role: 'queued-write' },
              ],
            },
          ];
        }
        const gate = this.gatedRead(view);
        if (!gate) continue;
        const permission = this.locate(gate.authorize);
        const read = this.locate(gate.read);
        return [
          {
            kind: 'workspace-session',
            source: {
              role: 'Web server',
              label: 'Resolve workspace request session',
              anchor: from,
            },
            target: { role: 'SQLite', label: 'Use application session storage', anchor: target },
            evidence: [
              ...common,
              { role: 'session-lookup', ...from },
              { role: 'session-storage', ...target },
            ],
          },
          {
            kind: 'protected-workspace-read',
            source: { role: 'Web server', label: 'Check workspace access', anchor: permission },
            target: { role: 'SQLite', label: 'Read authorized workspace data', anchor: read },
            evidence: [
              ...common,
              { role: 'permission-gate', ...permission },
              { role: 'deny-branch', ...this.locate(gate.guard) },
              { role: 'repository-check', ...this.locate(gate.repositoryCheck) },
              { role: 'protected-read', ...read },
            ],
          },
        ];
      }
      return [];
    });
  }

  private requestValidation(call: SourceCall, input: ts.ObjectLiteralExpression) {
    const statement = ts.findAncestor(call.node, ts.isStatement);
    if (!statement || !ts.isBlock(statement.parent)) return undefined;
    for (const property of input.properties) {
      if (
        !ts.isSpreadAssignment(property) ||
        !ts.isPropertyAccessExpression(property.expression) ||
        property.expression.name.text !== 'data'
      )
        continue;
      const parsed = this.program.declaration(property.expression.expression);
      if (
        !parsed ||
        !ts.isVariableDeclaration(parsed) ||
        !parsed.initializer ||
        !ts.isCallExpression(parsed.initializer) ||
        !ts.isPropertyAccessExpression(parsed.initializer.expression) ||
        parsed.initializer.expression.name.text !== 'safeParse'
      )
        continue;
      const binding = this.program.declaration(parsed.initializer.expression.expression);
      if (!binding || !ts.isVariableDeclaration(binding) || !binding.initializer) continue;
      let schema = binding.initializer;
      if (
        ts.isCallExpression(schema) &&
        ts.isPropertyAccessExpression(schema.expression) &&
        schema.expression.name.text === 'strict'
      )
        schema = schema.expression.expression;
      if (
        !ts.isCallExpression(schema) ||
        !ts.isPropertyAccessExpression(schema.expression) ||
        schema.expression.name.text !== 'object' ||
        !this.program.imported(schema.expression.expression, 'zod', 'z')
      )
        continue;
      for (const guard of statement.parent.statements) {
        if (
          !ts.isIfStatement(guard) ||
          guard.getStart() >= statement.getStart() ||
          guard.getStart() <= parsed.end ||
          guard.elseStatement
        )
          continue;
        const condition = guard.expression;
        if (
          !ts.isPrefixUnaryExpression(condition) ||
          condition.operator !== ts.SyntaxKind.ExclamationToken ||
          !ts.isPropertyAccessExpression(condition.operand) ||
          condition.operand.name.text !== 'success' ||
          this.program.declaration(condition.operand.expression) !== parsed
        )
          continue;
        const rejection =
          ts.isBlock(guard.thenStatement) && guard.thenStatement.statements.length === 1
            ? guard.thenStatement.statements[0]
            : guard.thenStatement;
        if (!rejection || !ts.isReturnStatement(rejection)) continue;
        return { guard: this.locate(condition), rejection: this.locate(rejection) };
      }
    }
    return undefined;
  }

  private assignedIn(file: ts.SourceFile, identifier: ts.Identifier): ts.Expression | undefined {
    const writes = this.program
      .nodes(file, ts.isBinaryExpression)
      .filter(
        (node) =>
          node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          this.sameDeclaration(node.left, identifier),
      );
    return writes.length === 1 ? writes[0]?.right : undefined;
  }

  private authConfiguration(frame: SourceFrame | undefined) {
    if (!frame) return undefined;
    const constructor = this.program
      .calls(frame)
      .find(
        ({ node }) =>
          this.program.imported(node.expression, 'better-auth', 'betterAuth') &&
          ts.isReturnStatement(node.parent),
      );
    const config = constructor?.node.arguments[0];
    if (
      !config ||
      !ts.isObjectLiteralExpression(config) ||
      this.program.property(config, 'basePath')
    )
      return undefined;
    const providers = this.program.property(config, 'socialProviders');
    const database = this.program.property(config, 'database');
    const options = database && ts.isCallExpression(database) && database.arguments[1];
    const provider =
      options &&
      ts.isObjectLiteralExpression(options) &&
      this.program.property(options, 'provider');
    if (
      !providers ||
      !ts.isObjectLiteralExpression(providers) ||
      !database ||
      !ts.isCallExpression(database) ||
      !this.program.imported(
        database.expression,
        '@better-auth/drizzle-adapter',
        'drizzleAdapter',
      ) ||
      !provider ||
      !ts.isStringLiteral(provider) ||
      provider.text !== 'sqlite'
    )
      return undefined;
    return { providers, database };
  }

  private sessionAssigned(body: SourceFrame['body'], result: ts.BindingName): boolean {
    const block = ts.isSourceFile(body) ? undefined : body.body;
    if (!block) return false;
    const returns = this.program.reachableNodes(block, ts.isReturnStatement);
    if (returns.length !== 1) return false;
    const returned = returns[0]?.expression;
    const session =
      returned &&
      ts.isObjectLiteralExpression(returned) &&
      this.program.property(returned, 'session');
    if (!session) return false;
    const binding = this.program.declaration(session);
    if (!binding || !ts.isVariableDeclaration(binding) || binding.initializer) return false;
    const writes = this.program
      .nodes(block, ts.isBinaryExpression)
      .filter(
        (node) =>
          node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          this.sameDeclaration(node.left, binding.name),
      );
    if (writes.length === 0) return false;
    let derived = false;
    for (const assignment of writes) {
      if (
        ts.isIdentifier(assignment.right) &&
        assignment.right.text === 'undefined' &&
        !this.program.declaration(assignment.right)
      )
        continue;
      if (
        assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
        !ts.isIdentifier(assignment.left) ||
        !ts.isObjectLiteralExpression(assignment.right)
      )
        return false;
      const identity = this.program.property(assignment.right, 'sessionId');
      if (!(
        identity &&
        ts.isPropertyAccessExpression(identity) &&
        identity.name.text === 'id' &&
        ts.isPropertyAccessExpression(identity.expression) &&
        identity.expression.name.text === 'session' &&
        this.sameDeclaration(identity.expression.expression, result)
      ))
        return false;
      derived = true;
    }
    return derived;
  }

  /** Allows explicit optional fields when neither spread branch can overwrite the requested key. */
  private forwardedProperty(
    object: ts.ObjectLiteralExpression,
    key: string,
    allowCheckedBody = false,
  ): ts.Expression | undefined {
    const name = (node: ts.ObjectLiteralElementLike) =>
      node.name && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))
        ? node.name.text
        : undefined;
    const matches = object.properties.filter((node) => name(node) === key);
    const field = matches.length === 1 ? matches[0] : undefined;
    if (!field || (!ts.isPropertyAssignment(field) && !ts.isShorthandPropertyAssignment(field)))
      return undefined;
    for (const entry of object.properties) {
      if (ts.isSpreadAssignment(entry)) {
        if (
          allowCheckedBody &&
          this.checkedBodyFields(entry.expression)?.every((name) => name !== key)
        )
          continue;
        const condition = ts.isParenthesizedExpression(entry.expression)
          ? entry.expression.expression
          : entry.expression;
        if (
          !ts.isConditionalExpression(condition) ||
          ![condition.whenTrue, condition.whenFalse].every(
            (branch) =>
              ts.isObjectLiteralExpression(branch) &&
              branch.properties.every((field) => name(field) !== undefined && name(field) !== key),
          )
        )
          return undefined;
      } else if (name(entry) === undefined) return undefined;
    }
    return ts.isPropertyAssignment(field) ? field.initializer : field.name;
  }

  private checkedBodyFields(expression: ts.Expression): readonly string[] | undefined {
    if (!ts.isPropertyAccessExpression(expression) || expression.name.text !== 'data')
      return undefined;
    const body = this.program.declaration(expression.expression);
    if (
      !body ||
      !ts.isVariableDeclaration(body) ||
      !body.initializer ||
      !ts.isCallExpression(body.initializer)
    )
      return undefined;
    const parse = body.initializer.expression;
    if (!ts.isPropertyAccessExpression(parse) || parse.name.text !== 'safeParse') return undefined;
    const schema = ts.isParenthesizedExpression(parse.expression)
      ? parse.expression.expression
      : parse.expression;
    const branches = ts.isConditionalExpression(schema)
      ? [schema.whenTrue, schema.whenFalse]
      : [schema];
    const fields = branches.map((branch) => {
      const definition = this.program.declaration(branch);
      const strict = definition && ts.isVariableDeclaration(definition) && definition.initializer;
      if (
        !strict ||
        !ts.isCallExpression(strict) ||
        !ts.isPropertyAccessExpression(strict.expression) ||
        strict.expression.name.text !== 'strict'
      )
        return undefined;
      const factory = strict.expression.expression;
      if (
        !ts.isCallExpression(factory) ||
        !ts.isPropertyAccessExpression(factory.expression) ||
        factory.expression.name.text !== 'object' ||
        !this.program.imported(factory.expression.expression, 'zod', 'z')
      )
        return undefined;
      const shape = factory.arguments[0];
      if (!shape || !ts.isObjectLiteralExpression(shape)) return undefined;
      return shape.properties.map(({ name }) =>
        name && (ts.isIdentifier(name) || ts.isStringLiteral(name)) ? name.text : undefined,
      );
    });
    const names = fields.flatMap((branch) => branch ?? [undefined]);
    return names.every((name) => name !== undefined) ? names : undefined;
  }

  private configuredWrite(
    route: RouteEntry,
    input: ts.ObjectLiteralExpression,
    call: SourceCall,
    frame: SourceFrame,
    services: ts.Expression,
    storedWork: readonly OnboardingHandoff[],
  ) {
    if (ts.isSourceFile(frame.body) || !frame.body.body || !ts.isBlock(frame.body.body))
      return undefined;
    const member = call.node.expression;
    if (
      !ts.isPropertyAccessExpression(member) ||
      !ts.isPropertyAccessExpression(member.expression) ||
      member.expression.name.text !== 'commands' ||
      !this.sameExpression(member.expression.expression, services)
    )
      return undefined;
    const workspace = this.forwardedProperty(input, 'workspaceId', true);
    const workspaceBinding = workspace && this.program.declaration(workspace);
    if (
      !workspaceBinding ||
      !ts.isBindingElement(workspaceBinding) ||
      !ts.isObjectBindingPattern(workspaceBinding.parent) ||
      !ts.isVariableDeclaration(workspaceBinding.parent.parent)
    )
      return undefined;
    const lookup = workspaceBinding.parent.parent.initializer;
    const context = route.declaration.parameters[1]?.name;
    if (
      !context ||
      !lookup ||
      !ts.isAwaitExpression(lookup) ||
      !ts.isPropertyAccessExpression(lookup.expression) ||
      lookup.expression.name.text !== 'params' ||
      !this.sameDeclaration(lookup.expression.expression, context)
    )
      return undefined;
    const repository = this.forwardedProperty(input, 'repositoryId', true);
    if (repository) {
      if (
        !ts.isPropertyAccessExpression(repository) ||
        repository.name.text !== 'repositoryId' ||
        !this.sameExpression(repository.expression, services)
      )
        return undefined;
    } else if (
      !input.properties.some(
        (entry) =>
          ts.isSpreadAssignment(entry) &&
          this.checkedBodyFields(entry.expression)?.includes('repositoryId'),
      )
    )
      return undefined;
    const parameter = frame.body.parameters[0]?.name;
    if (!parameter) return undefined;
    const reach = this.program.calls(frame);
    const invoke = this.locate(call.node);
    for (const candidate of reach) {
      const { node } = candidate;
      const options = node.arguments[0];
      const permission =
        options &&
        ts.isObjectLiteralExpression(options) &&
        this.forwardedProperty(options, 'permission');
      if (
        !this.memberCall(node, 'authorize') ||
        !options ||
        !ts.isObjectLiteralExpression(options) ||
        !permission ||
        !ts.isStringLiteral(permission) ||
        permission.text !== 'configure' ||
        !['workspaceId', 'repositoryId', 'sessionId'].every((key) => {
          const value = this.forwardedProperty(options, key);
          return (
            value &&
            ts.isPropertyAccessExpression(value) &&
            value.name.text === key &&
            this.sameDeclaration(value.expression, parameter)
          );
        })
      )
        continue;
      const decision = this.variable(node);
      const gate = this.program.target(candidate);
      if (
        !decision ||
        !gate ||
        !ts.isVariableDeclarationList(decision.parent) ||
        !ts.isVariableStatement(decision.parent.parent) ||
        decision.parent.parent.parent !== frame.body.body
      )
        continue;
      const guard = frame.body.body.statements.find(
        (item) =>
          ts.isIfStatement(item) &&
          item.pos >= decision.end &&
          this.deniesNonMaintainers(item, decision.name),
      );
      const repositoryCheck = this.program
        .calls(gate)
        .find(
          (entry) =>
            this.memberCall(entry.node, 'verify') && this.program.target(entry) !== undefined,
        );
      if (!guard || !repositoryCheck) continue;
      for (const proof of storedWork) {
        if (
          proof.kind !== 'api-sqlite' ||
          !proof.evidence.some(
            (item) =>
              item.role === 'write-path' &&
              item.path === invoke.path &&
              item.startByte === invoke.startByte,
          )
        )
          continue;
        const write = proof.evidence.find(({ role }) => role === 'write-effect');
        const routesToWrite = reach.filter((entry) => {
          const anchor = this.locate(entry.node);
          return proof.evidence.some(
            (item) =>
              item.role === 'write-path' &&
              item.path === anchor.path &&
              item.startByte === anchor.startByte,
          );
        });
        if (
          write &&
          routesToWrite.length > 0 &&
          routesToWrite.every(({ node }) => node.pos >= guard.end)
        )
          return { authorize: node, guard, repositoryCheck: repositoryCheck.node, write };
      }
    }
    return undefined;
  }

  private deniesNonMaintainers(guard: ts.IfStatement, decision: ts.BindingName): boolean {
    const condition = guard.expression;
    const branch =
      ts.isBlock(guard.thenStatement) && guard.thenStatement.statements.length === 1
        ? guard.thenStatement.statements[0]
        : guard.thenStatement;
    if (
      !branch ||
      !ts.isReturnStatement(branch) ||
      !branch.expression ||
      !ts.isObjectLiteralExpression(branch.expression) ||
      !ts.isBinaryExpression(condition) ||
      condition.operatorToken.kind !== ts.SyntaxKind.BarBarToken
    )
      return false;
    const denied = this.program.property(branch.expression, 'kind');
    const [kind, role] = [condition.left, condition.right];
    if (
      !denied ||
      !ts.isStringLiteral(denied) ||
      denied.text !== 'denied' ||
      !ts.isBinaryExpression(kind) ||
      !ts.isBinaryExpression(role)
    )
      return false;
    const not = (item: ts.BinaryExpression, property: string, value: string) =>
      item.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken &&
      ts.isPropertyAccessExpression(item.left) &&
      item.left.name.text === property &&
      ts.isStringLiteral(item.right) &&
      item.right.text === value;
    return (
      not(kind, 'kind', 'allow') &&
      not(role, 'role', 'maintainer') &&
      ts.isPropertyAccessExpression(kind.left) &&
      this.sameDeclaration(kind.left.expression, decision) &&
      ts.isPropertyAccessExpression(role.left) &&
      ts.isPropertyAccessExpression(role.left.expression) &&
      role.left.expression.name.text === 'grant' &&
      this.sameDeclaration(role.left.expression.expression, decision)
    );
  }

  private gatedRead(frame: SourceFrame) {
    if (ts.isSourceFile(frame.body) || !frame.body.body || !ts.isBlock(frame.body.body))
      return undefined;
    const { statements } = frame.body.body;
    const calls = this.program.calls(frame);
    for (const call of calls) {
      const options = call.node.arguments[0];
      const permission =
        options &&
        ts.isObjectLiteralExpression(options) &&
        this.forwardedProperty(options, 'permission');
      if (
        !this.memberCall(call.node, 'authorize') ||
        !permission ||
        !ts.isStringLiteral(permission) ||
        permission.text !== 'read'
      )
        continue;
      const decision = this.variable(call.node);
      const authorized = this.program.target(call);
      if (!decision || !authorized) continue;
      const parameter = frame.body.parameters[0]?.name;
      if (
        !parameter ||
        !options ||
        !ts.isObjectLiteralExpression(options) ||
        !['workspaceId', 'sessionId'].every((key) => {
          const value = this.forwardedProperty(options, key);
          return (
            !!value &&
            ts.isPropertyAccessExpression(value) &&
            value.name.text === key &&
            this.sameDeclaration(value.expression, parameter)
          );
        })
      )
        continue;
      const repositoryCheck = this.program
        .calls(authorized)
        .find(
          (entry) =>
            this.memberCall(entry.node, 'verify') && this.program.target(entry) !== undefined,
        );
      if (!repositoryCheck) continue;
      const guard = statements.find((item) => {
        if (
          !ts.isIfStatement(item) ||
          !ts.isBinaryExpression(item.expression) ||
          item.expression.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken ||
          !ts.isReturnStatement(item.thenStatement)
        )
          return false;
        const { left, right } = item.expression;
        return (
          ts.isPropertyAccessExpression(left) &&
          left.name.text === 'kind' &&
          this.sameDeclaration(left.expression, decision.name) &&
          ts.isStringLiteral(right) &&
          right.text === 'allow'
        );
      });
      const read = calls.find(
        (entry) =>
          this.memberCall(entry.node, 'read') &&
          guard &&
          entry.node.pos > guard.end - 1 &&
          this.program.target(entry) !== undefined &&
          this.contains(
            entry.node,
            (node) =>
              ts.isPropertyAccessExpression(node) &&
              node.name.text === 'grant' &&
              this.sameDeclaration(node.expression, decision.name),
          ),
      );
      if (guard && read)
        return {
          authorize: call.node,
          guard,
          read: read.node,
          repositoryCheck: repositoryCheck.node,
        };
    }
    return undefined;
  }

  /** Traces the wired managed call and the worker's guarded publication path. */
  managed(entries: readonly SourceCall[]): readonly OnboardingHandoff[] {
    const paths = this.program.trace(entries);
    const observed = paths.flatMap((path) => {
      const call = path.at(-1);
      if (!call || !this.memberCall(call.node, 'observe')) return [];
      const checked = this.checkedOutput(call);
      return checked ? [checked] : [];
    })[0];
    const results: OnboardingHandoff[] = [];
    for (const path of paths) {
      const call = path.at(-1);
      if (!call) continue;
      if (this.memberCall(call.node, 'reserve')) {
        const provider = this.managedProvider(call);
        if (provider) results.push(provider);
      }
      if (observed && this.memberCall(call.node, 'publish')) {
        const publication = this.sealedPublication(call, observed);
        if (publication) results.push(publication);
      }
    }
    return results;
  }

  private managedProvider(call: SourceCall): OnboardingHandoff | undefined {
    const frame = this.program.target(call);
    const receiver = frame?.receiver?.expression;
    if (!frame || !receiver || !ts.isNewExpression(receiver)) return undefined;
    const sdk = receiver.arguments?.[0];
    const settings = receiver.arguments?.[1];
    if (
      !sdk ||
      !ts.isNewExpression(sdk) ||
      !this.program.imported(sdk.expression, 'openai', 'default') ||
      !settings ||
      !ts.isObjectLiteralExpression(settings)
    )
      return undefined;
    const connection = sdk.arguments?.[0];
    const credential =
      connection &&
      ts.isObjectLiteralExpression(connection) &&
      this.program.property(connection, 'apiKey');
    const model = this.program.property(settings, 'model');
    if (!credential || !model) return undefined;
    const invoked = this.providerInvocation(frame);
    if (!invoked) return undefined;
    const session = this.program.calls(invoked).find(({ node }) => {
      const request = node.arguments[0];
      const agent =
        request && ts.isObjectLiteralExpression(request) && this.program.property(request, 'agent');
      const binding =
        agent && ts.isObjectLiteralExpression(agent) && this.program.property(agent, 'model');
      if (
        !this.memberCall(node, 'create') ||
        !ts.isPropertyAccessExpression(node.expression) ||
        !binding ||
        binding.getText() !== 'this.config.model'
      )
        return false;
      const client = this.program.access(
        { expression: node.expression.expression, frame: invoked },
        0,
        false,
      ).expression;
      return client.getText() === 'this.client.beta.agents.sessions';
    });
    if (!session) return undefined;
    const owner = frame.body.parent;
    if (!ts.isClassDeclaration(owner)) return undefined;
    const constructor = owner.members.find(ts.isConstructorDeclaration);
    const clientParameter = constructor?.parameters[0];
    if (
      !constructor ||
      !clientParameter ||
      !this.readonlyParameter(clientParameter, 'client') ||
      !this.readonlyParameter(constructor.parameters[1], 'config')
    )
      return undefined;
    const source = this.locate(call.node);
    const target = this.locate(credential);
    return {
      kind: 'managed-provider',
      source: { role: 'Worker', label: 'Create a managed extraction session', anchor: source },
      target: {
        role: 'Model providers',
        label: 'Use the configured OpenAI client',
        anchor: target,
      },
      evidence: [
        { role: 'managed-invocation', ...source },
        { role: 'provider-credential', ...target },
        { role: 'provider-client', ...this.locate(sdk.expression) },
        { role: 'selected-model', ...this.locate(model) },
        {
          role: 'session-request',
          ...this.locate(session.node, session.node.arguments[0]?.getStart()),
        },
        { role: 'client-binding', ...this.locate(clientParameter) },
      ],
    };
  }

  private readonlyParameter(parameter: ts.ParameterDeclaration | undefined, name: string): boolean {
    return (
      !!parameter &&
      ts.isIdentifier(parameter.name) &&
      parameter.name.text === name &&
      (parameter.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ReadonlyKeyword) ?? false)
    );
  }

  private providerInvocation(frame: SourceFrame): SourceFrame | undefined {
    const wrapped = this.program
      .calls(frame)
      .find(
        ({ node }) => this.memberCall(node, 'providerCall') && ts.isReturnStatement(node.parent),
      );
    const callback = wrapped?.node.arguments[0];
    if (
      !wrapped ||
      !callback ||
      !ts.isArrowFunction(callback) ||
      !ts.isCallExpression(callback.body)
    )
      return undefined;
    const wrapper = this.program.target(wrapped);
    const parameter = wrapper && !ts.isSourceFile(wrapper.body) && wrapper.body.parameters[0]?.name;
    if (
      !wrapper ||
      !parameter ||
      !this.program
        .calls(wrapper)
        .some(
          ({ node }) =>
            this.sameDeclaration(node.expression, parameter) &&
            ts.isAwaitExpression(node.parent) &&
            ts.isReturnStatement(node.parent.parent),
        )
    )
      return undefined;
    return this.program.target({ node: callback.body, frame });
  }

  /** Ties the selected provider artifact to the same candidate supplied to independent admission. */
  private checkedOutput(call: SourceCall) {
    const observed = this.program.target(call);
    const invocation = observed && this.providerInvocation(observed);
    if (!invocation || ts.isSourceFile(invocation.body) || !invocation.body.body) return undefined;
    const turn = invocation.body.parameters[0]?.name;
    if (!turn || !ts.isIdentifier(turn)) return undefined;
    const path = (value: ts.Expression | undefined, field: string) =>
      !!value &&
      ts.isPropertyAccessExpression(value) &&
      value.name.text === field &&
      this.sameDeclaration(value.expression, turn);
    const calls = this.program.calls(invocation);
    const retrieve = calls.find(
      ({ node }) =>
        this.memberCall(node, 'retrieve') &&
        path(node.arguments[0], 'turnId') &&
        this.boundSession(node.arguments[1], turn),
    );
    const saved = retrieve && this.variable(retrieve.node);
    if (!saved) return undefined;
    const body = invocation.body.body;
    const status = this.program
      .reachableNodes(body, ts.isIfStatement)
      .find(
        (guard) =>
          ts.isBinaryExpression(guard.expression) &&
          guard.expression.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken &&
          ts.isPropertyAccessExpression(guard.expression.left) &&
          guard.expression.left.name.text === 'status' &&
          this.sameDeclaration(guard.expression.left.expression, saved.name) &&
          ts.isStringLiteral(guard.expression.right) &&
          guard.expression.right.text === 'completed' &&
          ts.isReturnStatement(guard.thenStatement),
      );
    const list = calls.find(
      ({ node }) =>
        this.memberCall(node, 'list') &&
        path(node.arguments[0], 'sessionId') &&
        ts.isForOfStatement(node.parent),
    );
    if (!list || !status || status.pos >= list.node.pos || !ts.isForOfStatement(list.node.parent))
      return undefined;
    const loop = list.node.parent;
    const item =
      ts.isVariableDeclarationList(loop.initializer) && loop.initializer.declarations[0]?.name;
    if (!item || !ts.isIdentifier(item)) return undefined;
    const match = this.program.reachableNodes(loop.statement, ts.isIfStatement).find((guard) => {
      const condition = guard.expression;
      if (
        !ts.isBinaryExpression(condition) ||
        condition.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken
      )
        return false;
      const checks = [condition.left, condition.right];
      return (
        ['turn_id', 'path'].every((field, index) => {
          const check = checks[index];
          return (
            !!check &&
            ts.isBinaryExpression(check) &&
            check.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
            ts.isPropertyAccessExpression(check.left) &&
            check.left.name.text === field &&
            this.sameDeclaration(check.left.expression, item) &&
            path(check.right, index === 0 ? 'turnId' : 'artifactPath')
          );
        }) &&
        ts.isExpressionStatement(guard.thenStatement) &&
        ts.isCallExpression(guard.thenStatement.expression) &&
        this.memberCall(guard.thenStatement.expression, 'push') &&
        this.sameDeclaration(guard.thenStatement.expression.arguments[0], item)
      );
    });
    const collect =
      match && ts.isExpressionStatement(match.thenStatement) && match.thenStatement.expression;
    if (
      !collect ||
      !ts.isCallExpression(collect) ||
      !ts.isPropertyAccessExpression(collect.expression)
    )
      return undefined;
    const acceptedArtifacts = collect.expression.expression;
    const content = calls.find(({ node }) => {
      const id = node.arguments[0];
      if (
        !this.memberCall(node, 'content') ||
        !this.boundSession(node.arguments[1], turn) ||
        !id ||
        !ts.isPropertyAccessExpression(id) ||
        id.name.text !== 'id'
      )
        return false;
      const choice = this.program.access({ expression: id.expression }, 0, false).expression;
      return (
        ts.isElementAccessExpression(choice) &&
        this.sameExpression(choice.expression, acceptedArtifacts) &&
        ts.isNumericLiteral(choice.argumentExpression) &&
        choice.argumentExpression.text === '0'
      );
    });
    const response = content && this.variable(content.node);
    const write =
      response &&
      calls.find(({ node }) => {
        if (
          !this.memberCall(node, 'write') ||
          !ts.isAwaitExpression(node.parent) ||
          !ts.isPropertyAssignment(node.parent.parent) ||
          node.parent.parent.name.getText() !== 'artifact' ||
          !ts.isObjectLiteralExpression(node.parent.parent.parent) ||
          !ts.isReturnStatement(node.parent.parent.parent.parent)
        )
          return false;
        const argument = node.arguments[0];
        const bytes =
          argument && this.program.access({ expression: argument }, 0, false).expression;
        const buffer = bytes && ts.isNewExpression(bytes) && bytes.arguments?.[0];
        return (
          !!buffer &&
          ts.isAwaitExpression(buffer) &&
          ts.isCallExpression(buffer.expression) &&
          this.memberCall(buffer.expression, 'arrayBuffer') &&
          ts.isPropertyAccessExpression(buffer.expression.expression) &&
          this.sameDeclaration(buffer.expression.expression.expression, response.name)
        );
      });
    const result = this.variable(call.node);
    if (!match || !content || !write || !result) return undefined;
    const check = this.program.calls(call.frame).find(({ node }) => {
      if (!this.memberCall(node, 'check')) return false;
      const arg = node.arguments[0];
      const candidate = arg && this.program.access({ expression: arg }, 0, false).expression;
      if (!candidate || !ts.isObjectLiteralExpression(candidate)) return false;
      const artifact = this.program.property(candidate, 'artifact');
      const boundTurn = this.program.property(candidate, 'turn');
      return (
        !!artifact &&
        ts.isPropertyAccessExpression(artifact) &&
        artifact.name.text === 'artifact' &&
        this.sameDeclaration(artifact.expression, result.name) &&
        this.sameExpression(boundTurn, call.node.arguments[0])
      );
    });
    const admission = check && this.program.target(check);
    const verifiable =
      admission &&
      this.program.calls(admission).find(({ node }) => this.memberCall(node, 'verifyFragment'));
    if (!check || !admission || !verifiable) return undefined;
    return { call, check, match, content, write, verifiable };
  }

  private boundSession(options: ts.Expression | undefined, expected: ts.Identifier): boolean {
    const value =
      options &&
      ts.isObjectLiteralExpression(options) &&
      this.program.property(options, 'session_id');
    return (
      !!value &&
      ts.isPropertyAccessExpression(value) &&
      value.name.text === 'sessionId' &&
      this.sameDeclaration(value.expression, expected)
    );
  }

  private sealedPublication(
    call: SourceCall,
    observed: NonNullable<ReturnType<OnboardingWorkflowEvidence['checkedOutput']>>,
  ): OnboardingHandoff | undefined {
    const enclosing = call.node.parent.parent;
    if (
      !ts.isIfStatement(enclosing) ||
      !ts.isBinaryExpression(enclosing.expression) ||
      enclosing.expression.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken
    )
      return undefined;
    const { left, right } = enclosing.expression;
    if (
      !ts.isStringLiteral(right) ||
      right.text !== 'ready' ||
      !ts.isExpressionStatement(enclosing.thenStatement) ||
      enclosing.thenStatement.expression !== call.node
    )
      return undefined;
    const prepared = this.program.declaration(left);
    const stage = prepared && ts.isVariableDeclaration(prepared) ? prepared.initializer : undefined;
    if (
      !stage ||
      !ts.isConditionalExpression(stage) ||
      !ts.isCallExpression(stage.whenTrue) ||
      !this.memberCall(stage.whenTrue, 'stageProjection')
    )
      return undefined;
    const args = stage.whenTrue.arguments[0];
    if (
      !args ||
      !ts.isObjectLiteralExpression(args) ||
      !['lease', 'map', 'graph', 'coverage'].every((name, index) =>
        this.sameExpression(
          this.program.property(args, name),
          call.node.arguments[index + Number(index > 0)],
        ),
      )
    )
      return undefined;
    const input = call.node.arguments[2];
    const map = input && this.program.declaration(input);
    if (
      !map ||
      !ts.isBindingElement(map) ||
      !ts.isObjectBindingPattern(map.parent) ||
      !ts.isVariableDeclaration(map.parent.parent)
    )
      return undefined;
    const compose = map.parent.parent.initializer;
    if (
      !compose ||
      !ts.isAwaitExpression(compose) ||
      !ts.isCallExpression(compose.expression) ||
      !this.memberCall(compose.expression, 'compose') ||
      !this.program.target({ node: compose.expression, frame: call.frame })
    )
      return undefined;
    if (observed.call.node.getSourceFile() !== call.node.getSourceFile()) return undefined;
    const checking = observed.check.node.expression;
    const composing = compose.expression.expression;
    if (
      !ts.isPropertyAccessExpression(checking) ||
      !ts.isPropertyAccessExpression(composing) ||
      checking.expression.getText() !== composing.expression.getText()
    )
      return undefined;
    const writer = this.program.target(call);
    if (!writer) return undefined;
    const commit = this.program
      .calls(writer)
      .find(({ node }) => this.memberCall(node, 'transaction'));
    const action = commit?.node.arguments[0];
    if (!action || !ts.isArrowFunction(action) || !ts.isBlock(action.body)) return undefined;
    const checks = this.program.reachableNodes(action.body, ts.isIfStatement);
    const seal = checks.find(
      (check) =>
        this.contains(
          check.expression,
          (node) =>
            ts.isPrefixUnaryExpression(node) &&
            node.operator === ts.SyntaxKind.ExclamationToken &&
            ts.isPropertyAccessExpression(node.operand) &&
            node.operand.name.text === 'sealed',
        ) &&
        this.contains(
          check.expression,
          (node) => ts.isCallExpression(node) && this.memberCall(node, 'matchesStage'),
        ) &&
        this.contains(check.thenStatement, ts.isThrowStatement),
    );
    const generation = this.program
      .reachableNodes(action.body, ts.isCallExpression)
      .find(
        (node) =>
          this.memberCall(node, 'values') &&
          ts.isPropertyAccessExpression(node.expression) &&
          ts.isCallExpression(node.expression.expression) &&
          this.memberCall(node.expression.expression, 'insert') &&
          node.expression.expression.arguments[0]?.getText() === 'repositoryMapPublication',
      );
    const guard = checks.find(
      (node) =>
        this.contains(
          node.expression,
          (part) =>
            ts.isCallExpression(part) &&
            this.memberCall(part, 'where') &&
            part.arguments.some((argument) => argument.getText() === 'binding'),
        ) &&
        this.contains(
          node.expression,
          (part) => ts.isPropertyAccessExpression(part) && part.name.text === 'changes',
        ) &&
        this.contains(node.thenStatement, ts.isThrowStatement),
    );
    const fenceCall = this.program
      .reachableNodes(action.body, ts.isCallExpression)
      .find((node) => this.memberCall(node, 'workspaceBinding'));
    const fence = fenceCall && this.program.target({ node: fenceCall, frame: writer });
    const pointer =
      fence &&
      this.program
        .calls(fence)
        .find(
          ({ node }) =>
            this.program.imported(node.expression, 'drizzle-orm', 'isNull') &&
            node.arguments[0]?.getText() === 'architectureWorkspace.currentRevision',
        );
    if (
      !seal ||
      !generation ||
      !guard ||
      !pointer ||
      seal.pos >= generation.pos ||
      generation.pos >= guard.pos
    )
      return undefined;
    const source = this.locate(compose.expression);
    const target = this.locate(generation);
    return {
      kind: 'sealed-publication',
      source: { role: 'Worker', label: 'Compose checked extraction records', anchor: source },
      target: { role: 'SQLite', label: 'Expose sealed map generation', anchor: target },
      evidence: [
        { role: 'admitted-output', ...source },
        { role: 'turn-artifact-match', ...this.locate(observed.match.expression) },
        { role: 'artifact-read', ...this.locate(observed.content.node) },
        { role: 'artifact-output', ...this.locate(observed.write.node) },
        { role: 'candidate-admission', ...this.locate(observed.check.node) },
        { role: 'independent-verification', ...this.locate(observed.verifiable.node) },
        { role: 'promotion', ...target },
        { role: 'checked-projection', ...this.locate(stage.whenTrue) },
        { role: 'same-projection', ...this.locate(call.node) },
        { role: 'seal-guard', ...this.locate(seal.expression) },
        { role: 'workspace-fence', ...this.locate(guard.expression) },
        { role: 'empty-pointer-fence', ...this.locate(pointer.node) },
      ],
    };
  }

  /** Matches the accepted run, its pinned tree read, and the same inventory consumed by indexing. */
  inventory(entries: readonly SourceCall[]): readonly OnboardingHandoff[] {
    return this.program.trace(entries).flatMap((path) => {
      const call = path.at(-1);
      if (!call || !this.memberCall(call.node, 'inventory')) return [];
      const frame = this.program.target(call);
      const run = call.node.arguments[0];
      if (!frame || !run || ts.isSourceFile(frame.body)) return [];
      const parameter = frame.body.parameters[0]?.name;
      if (!parameter || !ts.isIdentifier(parameter)) return [];
      const tree = this.program.calls(frame).find(({ node }) => {
        const command = node.arguments[1];
        return (
          this.memberCall(node, 'git') &&
          command &&
          ts.isArrayLiteralExpression(command) &&
          this.isCommand(command, ['ls-tree', '-r', '-t', '--full-tree', '-z']) &&
          this.runCommit(command.elements[5], parameter)
        );
      });
      if (!tree) return [];
      const directory = tree.node.arguments[0];
      const open =
        directory && this.program.access({ expression: directory, frame }, 0, false).expression;
      if (
        !open ||
        !ts.isCallExpression(open) ||
        !this.memberCall(open, 'open') ||
        !this.sameDeclaration(open.arguments[0], parameter) ||
        this.program.target({ node: open, frame }) === undefined
      )
        return [];
      const treeResult = this.variable(tree.node);
      if (!treeResult) return [];
      const rows = this.program.calls(frame).find(({ node }) => {
        if (!this.memberCall(node, 'push')) return false;
        const row = node.arguments[0];
        return (
          !!row &&
          ts.isObjectLiteralExpression(row) &&
          this.program.property(row, 'path') !== undefined &&
          this.program.property(row, 'objectId') !== undefined &&
          this.program.property(row, 'mode') !== undefined
        );
      });
      if (
        !rows ||
        !ts.isPropertyAccessExpression(rows.node.expression) ||
        !this.contains(
          rows.frame.body,
          (node) =>
            ts.isCallExpression(node) &&
            this.memberCall(node, 'subarray') &&
            ts.isPropertyAccessExpression(node.expression) &&
            this.sameDeclaration(node.expression.expression, treeResult.name),
        )
      )
        return [];
      const entries = rows.node.expression.expression;
      const writer = this.program
        .calls(frame)
        .find(
          ({ node }) =>
            this.memberCall(node, 'write') &&
            ts.isReturnStatement(node.parent) &&
            this.contains(
              node,
              (part) =>
                ts.isObjectLiteralExpression(part) &&
                this.runCommit(this.program.property(part, 'commit'), parameter) &&
                this.sameExpression(this.program.property(part, 'entries'), entries),
            ),
        );
      if (!writer) return [];
      const digest = this.variable(call.node);
      if (!digest) return [];
      const read = this.program
        .calls(call.frame)
        .find(
          ({ node }) =>
            this.memberCall(node, 'readInventory') &&
            this.sameExpression(node.arguments[0], run) &&
            this.sameDeclaration(node.arguments[1], digest.name),
        );
      const inventory = read && this.variable(read.node);
      const index =
        inventory &&
        this.program
          .calls(call.frame)
          .find(
            ({ node }) =>
              this.memberCall(node, 'index') &&
              this.sameExpression(node.arguments[0], run) &&
              this.sameDeclaration(node.arguments[1], inventory.name) &&
              this.sameDeclaration(node.arguments[3], digest.name),
          );
      if (!read || !index) return [];

      const origin = this.locate(call.node);
      const target = this.locate(tree.node);
      return [
        {
          kind: 'pinned-inventory',
          source: { role: 'Worker', label: 'Inventory accepted source', anchor: origin },
          target: { role: 'GitHub', label: 'Read the pinned Git tree', anchor: target },
          evidence: [
            { role: 'inventory-invocation', ...origin },
            { role: 'tree-read', ...target },
            { role: 'pinned-repository', ...this.locate(open) },
            { role: 'tracked-entry', ...this.locate(rows.node) },
            { role: 'inventory-output', ...this.locate(writer.node) },
            { role: 'index-input', ...this.locate(read.node) },
            { role: 'index-input', ...this.locate(index.node) },
          ],
        },
      ];
    });
  }

  private memberCall(node: ts.CallExpression, name: string): boolean {
    return ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === name;
  }

  private isCommand(command: ts.ArrayLiteralExpression, prefix: readonly string[]): boolean {
    return (
      command.elements.length === prefix.length + 1 &&
      prefix.every((part, index) => {
        const element = command.elements[index];
        return element && ts.isStringLiteral(element) && element.text === part;
      })
    );
  }

  private runCommit(expression: ts.Expression | undefined, run: ts.Identifier): boolean {
    return (
      !!expression &&
      ts.isPropertyAccessExpression(expression) &&
      expression.name.text === 'commit' &&
      ts.isPropertyAccessExpression(expression.expression) &&
      expression.expression.name.text === 'source' &&
      this.sameDeclaration(expression.expression.expression, run)
    );
  }

  private sameDeclaration(expression: ts.Expression | undefined, name: ts.BindingName): boolean {
    return (
      !!expression &&
      ts.isIdentifier(name) &&
      this.program.declaration(expression) === this.program.declaration(name) &&
      this.program.declaration(name) !== undefined
    );
  }

  private sameExpression(
    candidate: ts.Expression | undefined,
    exemplar: ts.Expression | undefined,
  ): boolean {
    if (!candidate || !exemplar) return false;
    if (ts.isIdentifier(exemplar)) return this.sameDeclaration(candidate, exemplar);
    return (
      ts.isPropertyAccessExpression(exemplar) &&
      ts.isPropertyAccessExpression(candidate) &&
      candidate.name.text === exemplar.name.text &&
      this.sameExpression(candidate.expression, exemplar.expression)
    );
  }

  private variable(node: ts.Node): ts.VariableDeclaration | undefined {
    let value = node;
    while (ts.isAwaitExpression(value.parent) || ts.isConditionalExpression(value.parent))
      value = value.parent;
    return ts.isVariableDeclaration(value.parent) && value.parent.initializer === value
      ? value.parent
      : undefined;
  }

  private contains(node: ts.Node, predicate: (node: ts.Node) => boolean): boolean {
    return (
      predicate(node) ||
      ts.forEachChild(node, (child) => this.contains(child, predicate) || undefined) === true
    );
  }
}
