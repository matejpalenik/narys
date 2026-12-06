import ts from 'typescript';
import { TypeScriptParameterReferences } from './typescript-parameter-references';

/** A possible dispatch backed by one explicit allocation and its concrete dependencies. */
export interface ConstructedReceiverBinding {
  readonly allocation: ts.NewExpression;
  readonly entry: ts.CallExpression;
  readonly target: ts.MethodDeclaration;
  readonly evidence: readonly ts.Node[];
}

interface Value {
  readonly expression: ts.Expression;
  readonly evidence: readonly ts.Node[];
}

interface ForwardedBinding {
  readonly site: ts.CallExpression;
  readonly target: ts.MethodDeclaration;
  readonly evidence: readonly ts.Node[];
}

/** Follows fresh receivers and explicit argument forwarding in pinned TypeScript. */
export class TypeScriptConstructedReceivers {
  private readonly returns = new Map<ts.FunctionDeclaration, ts.Expression | undefined>();

  constructor(private readonly checker: ts.TypeChecker) {}

  /** Locates possible implementation targets independently of semantic findings. */
  bindings(
    bodies: readonly ts.ConciseBody[],
  ): ReadonlyMap<ts.CallExpression, readonly ConstructedReceiverBinding[]> {
    const bindings = new Map<ts.CallExpression, ConstructedReceiverBinding[]>();
    for (const body of bodies) {
      this.visit(body, (entry) => {
        if (!ts.isCallExpression(entry) || !ts.isPropertyAccessExpression(entry.expression)) return;
        const receiver = this.value(entry.expression.expression);
        if (receiver === undefined || !ts.isNewExpression(receiver.expression)) return;
        const allocation = receiver.expression;
        const owner = this.concreteClass(allocation);
        const target =
          owner === undefined ? undefined : this.method(owner, entry.expression.name.text);
        if (
          owner === undefined ||
          target === undefined ||
          this.checker.getResolvedSignature(entry)?.declaration !== target
        )
          return;
        this.follow(allocation, owner, target, entry, [entry, ...receiver.evidence], bindings);
      });
    }
    return bindings;
  }

  private follow(
    allocation: ts.NewExpression,
    owner: ts.ClassDeclaration,
    initial: ts.MethodDeclaration,
    entry: ts.CallExpression,
    receiverEvidence: readonly ts.Node[],
    bindings: Map<ts.CallExpression, ConstructedReceiverBinding[]>,
  ): void {
    const constructor = owner.members.find(ts.isConstructorDeclaration);
    if (
      constructor?.body?.statements.length !== 0 ||
      allocation.arguments?.some(ts.isSpreadElement)
    )
      return;
    const remember = (
      site: ts.CallExpression,
      target: ts.MethodDeclaration,
      evidence: readonly ts.Node[],
    ): void => {
      const current = bindings.get(site) ?? [];
      current.push({ allocation, entry, target, evidence });
      bindings.set(site, current);
    };
    const visit = [{ method: initial, evidence: receiverEvidence }];
    const seen = new Set([initial]);
    for (const { method, evidence } of visit) {
      const body = method.body;
      if (body === undefined) continue;
      this.visit(body, (call) => {
        if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression)) return;
        const { expression, name } = call.expression;
        if (expression.kind === ts.SyntaxKind.ThisKeyword) {
          const next = this.method(owner, name.text);
          if (
            next !== undefined &&
            !seen.has(next) &&
            this.checker.getResolvedSignature(call)?.declaration === next
          ) {
            seen.add(next);
            visit.push({ method: next, evidence: [...evidence, call] });
          }
          return;
        }
        const declared = this.checker.getResolvedSignature(call)?.declaration;
        if (declared === undefined || !ts.isMethodSignature(declared)) return;
        const value = this.dependency(expression, constructor, allocation);
        if (value === undefined || !ts.isNewExpression(value.expression)) return;
        const concrete = this.concreteClass(value.expression);
        const target = concrete === undefined ? undefined : this.method(concrete, name.text);
        if (target === undefined) return;
        const dispatch = [...evidence, call, ...value.evidence, target];
        remember(call, target, dispatch);
        for (const binding of this.forwardedTargets(call, target, owner, (argument) =>
          this.dependency(argument, constructor, allocation),
        ))
          remember(binding.site, binding.target, [...dispatch, ...binding.evidence]);
      });
    }
  }

  /** Carries explicit readonly dependencies through an unmodified rest tuple. */
  private forwardedTargets(
    invocation: ts.CallExpression,
    initial: ts.MethodDeclaration,
    owner: ts.ClassDeclaration,
    dependency: (argument: ts.Expression) => Value | undefined,
  ): readonly ForwardedBinding[] {
    if (invocation.arguments.some(ts.isSpreadElement)) return [];
    const delegates: ts.CallExpression[] = [];
    const visited = new Set([initial]);
    let method = initial;
    for (let step = this.delegate(method); step !== undefined; step = this.delegate(method)) {
      if (visited.has(step.method)) return [];
      visited.add(step.method);
      delegates.push(step.call);
      method = step.method;
    }
    if (
      delegates.length === 0 ||
      method.body === undefined ||
      !ts.isPropertyAccessExpression(invocation.expression) ||
      !this.readonlyPath(invocation.expression.expression, owner)
    )
      return [];
    const body = method.body;
    const parameters = method.parameters.filter(
      ({ name }) => name.kind !== ts.SyntaxKind.Identifier || name.text !== 'this',
    );
    const receivers = new Map<
      ts.ParameterDeclaration,
      { concrete: ts.ClassDeclaration; evidence: readonly ts.Node[] }
    >();
    for (const [index, argument] of invocation.arguments.entries()) {
      const parameter = parameters[index];
      if (
        parameter === undefined ||
        !ts.isIdentifier(parameter.name) ||
        parameter.dotDotDotToken !== undefined ||
        !this.readonlyPath(argument, owner)
      )
        continue;
      const value = dependency(argument);
      if (value === undefined || !ts.isNewExpression(value.expression)) continue;
      const concrete = this.concreteClass(value.expression);
      if (concrete !== undefined)
        receivers.set(parameter, { concrete, evidence: [argument, ...value.evidence] });
    }
    if (receivers.size === 0) return [];
    const bindings: ForwardedBinding[] = [];
    this.visit(body, (site) => {
      if (!ts.isCallExpression(site) || !ts.isPropertyAccessExpression(site.expression)) return;
      const { expression, name } = site.expression;
      if (!ts.isIdentifier(expression)) return;
      const parameter = this.checker.getSymbolAtLocation(expression)?.valueDeclaration;
      if (parameter === undefined || !ts.isParameter(parameter)) return;
      const received = receivers.get(parameter);
      if (received === undefined || !this.canReadParameter(body, parameter, expression)) return;
      const declared = this.checker.getResolvedSignature(site)?.declaration;
      if (declared === undefined || !ts.isMethodSignature(declared)) return;
      const target = this.method(received.concrete, name.text);
      if (target !== undefined)
        bindings.push({
          site,
          target,
          evidence: [...received.evidence, ...delegates, parameter, site, target],
        });
    });
    return bindings;
  }

  private delegate(method: ts.MethodDeclaration) {
    const [parameter] = method.parameters;
    const [statement] = method.body?.statements ?? [];
    if (
      method.parameters.length !== 1 ||
      parameter?.dotDotDotToken === undefined ||
      method.body?.statements.length !== 1 ||
      statement === undefined ||
      !ts.isReturnStatement(statement) ||
      statement.expression === undefined
    )
      return undefined;
    const call = ts.isAwaitExpression(statement.expression)
      ? statement.expression.expression
      : statement.expression;
    if (
      !ts.isCallExpression(call) ||
      call.questionDotToken !== undefined ||
      !ts.isPropertyAccessExpression(call.expression)
    )
      return undefined;
    const [spread] = call.arguments;
    const { expression: allocation, name } = call.expression;
    if (
      call.arguments.length !== 1 ||
      spread === undefined ||
      !ts.isSpreadElement(spread) ||
      !ts.isIdentifier(spread.expression) ||
      !ts.isNewExpression(allocation) ||
      TypeScriptParameterReferences.find(this.checker, method.body, parameter).some(
        ({ node }) => node !== spread.expression,
      ) ||
      this.checker.getSymbolAtLocation(spread.expression)?.valueDeclaration !== parameter
    )
      return undefined;
    const owner = this.concreteClass(allocation);
    const target = owner === undefined ? undefined : this.method(owner, name.text);
    return target !== undefined && this.checker.getResolvedSignature(call)?.declaration === target
      ? { method: target, call }
      : undefined;
  }

  private readonlyPath(expression: ts.Expression, owner: ts.ClassDeclaration): boolean {
    const path = new Map<ts.Declaration, ts.PropertyAccessExpression>();
    let current = expression;
    while (ts.isPropertyAccessExpression(current) && current.questionDotToken === undefined) {
      const declared = this.checker.getSymbolAtLocation(current.name)?.valueDeclaration;
      if (
        declared === undefined ||
        !ts.canHaveModifiers(declared) ||
        !ts.getModifiers(declared)?.some(({ kind }) => kind === ts.SyntaxKind.ReadonlyKeyword)
      )
        return false;
      path.set(declared, current);
      current = current.expression;
    }
    if (path.size === 0 || current.kind !== ts.SyntaxKind.ThisKeyword) return false;
    const unsafe = (node: ts.Node): boolean | undefined => {
      if (ts.isPropertyAccessExpression(node)) {
        const declaration = this.checker.getSymbolAtLocation(node.name)?.valueDeclaration;
        const original = declaration === undefined ? undefined : path.get(declaration);
        if (original !== undefined && node !== original) {
          const next = node.parent;
          if (!ts.isPropertyAccessExpression(next) || next.expression !== node) return true;
          if (original === expression && this.writesMember(next)) return true;
        }
      }
      return node.forEachChild(unsafe);
    };
    return unsafe(owner) !== true;
  }

  private accessesMember(
    node: ts.Node,
    receiver: ts.Expression,
  ): node is ts.PropertyAccessExpression | ts.ElementAccessExpression {
    return (
      (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) &&
      node.expression === receiver
    );
  }

  private writesMember(first: ts.Expression): boolean {
    let subject = first;
    while (true) {
      const outer = subject.parent;
      if (
        this.accessesMember(outer, subject) ||
        ((ts.isParenthesizedExpression(outer) ||
          ts.isAsExpression(outer) ||
          ts.isNonNullExpression(outer) ||
          ts.isTypeAssertionExpression(outer) ||
          ts.isSatisfiesExpression(outer)) &&
          outer.expression === subject)
      )
        subject = outer;
      else break;
    }
    const parent = subject.parent;
    return (
      (ts.isBinaryExpression(parent) &&
        parent.left === subject &&
        parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment) ||
      ts.isDeleteExpression(parent) ||
      ((ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) &&
        (parent.operator === ts.SyntaxKind.PlusPlusToken ||
          parent.operator === ts.SyntaxKind.MinusMinusToken))
    );
  }

  private canReadParameter(
    body: ts.Block,
    parameter: ts.ParameterDeclaration,
    receiver: ts.Identifier,
  ): boolean {
    for (let node = receiver.parent; node !== body; node = node.parent) {
      if (ts.isIterationStatement(node, false)) return false;
    }
    return TypeScriptParameterReferences.find(this.checker, body, parameter).every(
      ({ node, captured }) => !captured && node.getStart() >= receiver.getStart(),
    );
  }

  private dependency(
    expression: ts.Expression,
    constructor: ts.ConstructorDeclaration,
    allocation: ts.NewExpression,
  ): Value | undefined {
    const fields: ts.MemberName[] = [];
    let receiver = expression;
    while (ts.isPropertyAccessExpression(receiver) && receiver.questionDotToken === undefined) {
      fields.unshift(receiver.name);
      receiver = receiver.expression;
    }
    if (receiver.kind !== ts.SyntaxKind.ThisKeyword) return undefined;
    const [field, ...path] = fields;
    const index = constructor.parameters.findIndex(
      (parameter) =>
        field !== undefined &&
        ts.isIdentifier(parameter.name) &&
        parameter.name.text === field.text &&
        ts.isParameterPropertyDeclaration(parameter, constructor) &&
        parameter.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ReadonlyKeyword),
    );
    const parameter = constructor.parameters[index];
    const argument = allocation.arguments?.[index];
    if (parameter === undefined || argument === undefined) return undefined;
    return this.value(
      argument,
      path.map(({ text }) => text),
      [parameter],
    );
  }

  private value(
    expression: ts.Expression,
    properties: readonly string[] = [],
    evidence: readonly ts.Node[] = [],
    seen: ReadonlySet<ts.Node> = new Set(),
  ): Value | undefined {
    if (seen.has(expression)) return undefined;
    const visited = new Set(seen).add(expression);
    if (ts.isParenthesizedExpression(expression) || ts.isAwaitExpression(expression))
      return this.value(expression.expression, properties, evidence, visited);
    if (ts.isPropertyAccessExpression(expression) && expression.questionDotToken === undefined)
      return this.value(
        expression.expression,
        [expression.name.text, ...properties],
        evidence,
        visited,
      );
    if (ts.isIdentifier(expression)) {
      const property = ts.isShorthandPropertyAssignment(expression.parent)
        ? expression.parent
        : undefined;
      const symbol =
        property === undefined
          ? this.checker.getSymbolAtLocation(expression)
          : this.checker.getShorthandAssignmentValueSymbol(property);
      const declaration = symbol?.valueDeclaration;
      if (
        symbol === undefined ||
        declaration === undefined ||
        !ts.isVariableDeclaration(declaration) ||
        declaration.initializer === undefined ||
        !ts.isVariableDeclarationList(declaration.parent) ||
        (declaration.parent.flags & ts.NodeFlags.Const) === 0 ||
        declaration.getSourceFile() !== expression.getSourceFile() ||
        declaration.getEnd() > expression.getStart()
      )
        return undefined;
      const selected = this.value(
        declaration.initializer,
        properties,
        [...evidence, declaration],
        visited,
      );
      return selected !== undefined &&
        ts.isNewExpression(selected.expression) &&
        this.unchanged(declaration, symbol, expression, properties[0])
        ? selected
        : undefined;
    }
    const [property, ...rest] = properties;
    if (property === undefined) return { expression, evidence: [...evidence, expression] };
    if (ts.isCallExpression(expression) && expression.questionDotToken === undefined) {
      const factory = this.checker.getResolvedSignature(expression)?.declaration;
      if (factory === undefined || !ts.isFunctionDeclaration(factory)) return undefined;
      const returned = this.singleReturn(factory);
      return returned === undefined
        ? undefined
        : this.value(returned, properties, [...evidence, expression], visited);
    }
    if (!ts.isObjectLiteralExpression(expression)) return undefined;
    const fields = new Map<string, ts.Expression>();
    for (const field of expression.properties) {
      if (
        (!ts.isPropertyAssignment(field) && !ts.isShorthandPropertyAssignment(field)) ||
        !ts.isIdentifier(field.name) ||
        fields.has(field.name.text)
      )
        return undefined;
      fields.set(field.name.text, ts.isPropertyAssignment(field) ? field.initializer : field.name);
    }
    const selected = fields.get(property);
    return selected === undefined ? undefined : this.value(selected, rest, evidence, visited);
  }

  private unchanged(
    declaration: ts.VariableDeclaration,
    symbol: ts.Symbol,
    reference: ts.Identifier,
    selectedProperty: string | undefined,
  ): boolean {
    const statement = declaration.parent.parent;
    if (!ts.isVariableStatement(statement)) return false;
    const first = declaration.getEnd();
    const last = reference.getStart();
    let intact = true;
    const check = (node: ts.Node): void => {
      if (!intact || node.getEnd() <= first || node.getStart() >= last) return;
      if (ts.isIdentifier(node) && node.text === reference.text) {
        const parent = node.parent;
        const found = ts.isShorthandPropertyAssignment(parent)
          ? this.checker.getShorthandAssignmentValueSymbol(parent)
          : this.checker.getSymbolAtLocation(node);
        if (
          found === symbol &&
          (selectedProperty === undefined ||
            !ts.isPropertyAccessExpression(parent) ||
            parent.expression !== node ||
            parent.name.text === selectedProperty)
        )
          intact = false;
      }
      node.forEachChild(check);
    };
    check(statement.parent);
    return intact;
  }

  private singleReturn(factory: ts.FunctionDeclaration): ts.Expression | undefined {
    if (!this.returns.has(factory) && factory.body !== undefined) {
      const returns: ts.ReturnStatement[] = [];
      this.visit(factory.body, (node) => {
        if (ts.isReturnStatement(node)) returns.push(node);
      });
      this.returns.set(factory, returns.length === 1 ? returns[0]?.expression : undefined);
    }
    return this.returns.get(factory);
  }

  private concreteClass(allocation: ts.NewExpression): ts.ClassDeclaration | undefined {
    const reference = this.checker.getSymbolAtLocation(allocation.expression);
    const symbol =
      reference !== undefined && (reference.flags & ts.SymbolFlags.Alias) !== 0
        ? this.checker.getAliasedSymbol(reference)
        : reference;
    const owner = symbol?.valueDeclaration;
    return owner !== undefined &&
      ts.isClassDeclaration(owner) &&
      !owner.heritageClauses?.some(({ token }) => token === ts.SyntaxKind.ExtendsKeyword)
      ? owner
      : undefined;
  }

  private method(owner: ts.ClassDeclaration, name: string): ts.MethodDeclaration | undefined {
    const members = owner.members.filter(
      (member) =>
        member.name !== undefined && ts.isIdentifier(member.name) && member.name.text === name,
    );
    const [candidate] = members;
    return members.length === 1 &&
      candidate !== undefined &&
      ts.isMethodDeclaration(candidate) &&
      candidate.body !== undefined &&
      !candidate.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.StaticKeyword)
      ? candidate
      : undefined;
  }

  private visit(body: ts.ConciseBody, operation: (node: ts.Node) => void): void {
    const walk = (node: ts.Node): void => {
      if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
      operation(node);
      node.forEachChild(walk);
    };
    walk(body);
  }
}
