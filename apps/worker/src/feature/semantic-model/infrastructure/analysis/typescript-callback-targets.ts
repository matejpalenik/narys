import ts from 'typescript';
import { TypeScriptParameterReferences } from './typescript-parameter-references';

/** A callback argument traced to a parameter's direct invocation for one method call. */
export interface TypeScriptCallbackBinding {
  readonly entry: ts.CallExpression;
  readonly target: ts.ArrowFunction | ts.FunctionExpression;
  readonly evidence: readonly ts.Node[];
}

/** Resolves literal callbacks supplied to a private method on its own receiver. */
export class TypeScriptCallbackTargets {
  private readonly stable = new Map<ts.MethodDeclaration, boolean>();
  private readonly parameterCalls = new Map<
    ts.ParameterDeclaration,
    readonly ts.CallExpression[]
  >();

  constructor(private readonly checker: ts.TypeChecker) {}

  bindings(
    bodies: readonly ts.ConciseBody[],
  ): ReadonlyMap<ts.CallExpression, readonly TypeScriptCallbackBinding[]> {
    const bindings = new Map<ts.CallExpression, TypeScriptCallbackBinding[]>();
    const visit = (node: ts.Node): void => {
      // Each nested body is analyzed separately by its own canonical callable.
      if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
      if (
        ts.isCallExpression(node) &&
        node.arguments.some((argument) => this.literalCallback(argument) !== undefined)
      ) {
        const method = this.privateMethod(node);
        if (method !== undefined && method.body !== undefined) {
          for (const [index, argument] of node.arguments.entries()) {
            const parameter = method.parameters[index];
            const target = this.literalCallback(argument);
            if (parameter === undefined || target === undefined) continue;
            for (const site of this.directCalls(method.body, parameter)) {
              const previous = bindings.get(site) ?? [];
              previous.push({ entry: node, target, evidence: [node, parameter, site, target] });
              bindings.set(site, previous);
            }
          }
        }
      }
      node.forEachChild(visit);
    };
    for (const body of bodies) visit(body);
    return bindings;
  }

  private privateMethod(call: ts.CallExpression): ts.MethodDeclaration | undefined {
    const access = call.expression;
    if (
      !ts.isPropertyAccessExpression(access) ||
      access.expression.kind !== ts.SyntaxKind.ThisKeyword ||
      call.questionDotToken !== undefined ||
      access.questionDotToken !== undefined ||
      call.arguments.some(ts.isSpreadElement)
    )
      return undefined;
    const declaration = this.checker.getResolvedSignature(call)?.getDeclaration();
    if (
      declaration === undefined ||
      !ts.isMethodDeclaration(declaration) ||
      declaration.body === undefined ||
      this.checker.getSymbolAtLocation(access.name)?.valueDeclaration !== declaration ||
      !ts.isClassDeclaration(declaration.parent) ||
      this.lexicalClass(access) !== declaration.parent ||
      declaration.parent.heritageClauses?.some(
        ({ token }) => token === ts.SyntaxKind.ExtendsKeyword,
      ) ||
      !declaration.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.PrivateKeyword) ||
      declaration.modifiers.some(({ kind }) => kind === ts.SyntaxKind.StaticKeyword) ||
      declaration.parameters.some(
        ({ name, initializer, dotDotDotToken }) =>
          !ts.isIdentifier(name) ||
          name.text === 'this' ||
          initializer !== undefined ||
          dotDotDotToken !== undefined,
      )
    )
      return undefined;
    return this.stableMethod(declaration, declaration.parent) ? declaration : undefined;
  }

  private stableMethod(method: ts.MethodDeclaration, owner: ts.ClassDeclaration): boolean {
    const earlier = this.stable.get(method);
    if (earlier !== undefined) return earlier;
    const symbol = this.checker.getSymbolAtLocation(method.name);
    if (symbol === undefined) return false;
    const name = symbol.getName();
    const unsafe = (node: ts.Node): true | undefined => {
      if (
        ts.isPropertyAccessExpression(node) &&
        node.name.text === name &&
        this.checker.getSymbolAtLocation(node.name)?.valueDeclaration === method
      ) {
        if (!ts.isCallExpression(node.parent) || node.parent.expression !== node) return true;
      }
      if (
        node.kind === ts.SyntaxKind.ThisKeyword &&
        this.lexicalClass(node) === owner &&
        (!ts.isPropertyAccessExpression(node.parent) || node.parent.expression !== node)
      )
        return true;
      return node.forEachChild(unsafe);
    };
    const stable = owner.forEachChild(unsafe) === undefined;
    this.stable.set(method, stable);
    return stable;
  }

  private lexicalClass(node: ts.Node): ts.ClassLikeDeclaration | undefined {
    for (
      let enclosing: ts.Node | undefined = node.parent;
      enclosing !== undefined;
      enclosing = enclosing.parent
    ) {
      if (ts.isClassLike(enclosing)) return enclosing;
      if (ts.isFunctionExpression(enclosing) || ts.isFunctionDeclaration(enclosing))
        return undefined;
      if (ts.isMethodDeclaration(enclosing) && !ts.isClassLike(enclosing.parent)) return undefined;
    }
    return undefined;
  }

  private literalCallback(
    argument: ts.Expression,
  ): TypeScriptCallbackBinding['target'] | undefined {
    while (ts.isParenthesizedExpression(argument)) argument = argument.expression;
    return ts.isArrowFunction(argument) || ts.isFunctionExpression(argument) ? argument : undefined;
  }

  private directCalls(
    body: ts.Block,
    parameter: ts.ParameterDeclaration,
  ): readonly ts.CallExpression[] {
    const earlier = this.parameterCalls.get(parameter);
    if (earlier !== undefined) return earlier;
    const calls: ts.CallExpression[] = [];
    for (const { node } of TypeScriptParameterReferences.find(this.checker, body, parameter)) {
      const call = node.parent;
      if (!ts.isCallExpression(call) || call.expression !== node) {
        this.parameterCalls.set(parameter, []);
        return [];
      }
      calls.push(call);
    }
    this.parameterCalls.set(parameter, calls);
    return calls;
  }
}
