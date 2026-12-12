import ts from 'typescript';
import type { TypeScriptClassUses } from './typescript-class-uses';
import { TypeScriptParameterReferences } from './typescript-parameter-references';

/** A callback argument traced to a parameter's direct invocation for one method call. */
export interface TypeScriptCallbackBinding {
  readonly entry: ts.CallExpression;
  readonly site: ts.CallExpression;
  readonly target: ts.ArrowFunction | ts.FunctionExpression;
  readonly evidence: readonly ts.Node[];
}

/** Resolves literal callbacks supplied to a private method on its own receiver. */
export class TypeScriptCallbackTargets {
  readonly #stable: Map<ts.MethodDeclaration, boolean> = new Map<ts.MethodDeclaration, boolean>();
  readonly #parameterCalls: Map<ts.ParameterDeclaration, readonly ts.CallExpression[]> = new Map<
    ts.ParameterDeclaration,
    readonly ts.CallExpression[]
  >();
  readonly #checker: ts.TypeChecker;
  readonly #classes: TypeScriptClassUses;

  public constructor(checker: ts.TypeChecker, classes: TypeScriptClassUses) {
    this.#checker = checker;
    this.#classes = classes;
  }

  public bindings(
    bodies: readonly ts.ConciseBody[],
  ): ReadonlyMap<ts.CallExpression, readonly TypeScriptCallbackBinding[]> {
    const bindings = new Map<ts.CallExpression, TypeScriptCallbackBinding[]>();
    const visit = (node: ts.Node): void => {
      // Each nested body is analyzed separately by its own canonical callable.
      if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
      if (ts.isCallExpression(node)) {
        for (const binding of this.at(node)) {
          const previous = bindings.get(binding.site) ?? [];
          previous.push(binding);
          bindings.set(binding.site, previous);
        }
      }
      node.forEachChild(visit);
    };
    for (const body of bodies) visit(body);
    return bindings;
  }

  /** Traces the literal callbacks supplied and invoked by this exact private method call. */
  public at(entry: ts.CallExpression): readonly TypeScriptCallbackBinding[] {
    if (!entry.arguments.some((argument) => this.#literalCallback(argument) !== undefined))
      return [];
    const method = this.#privateMethod(entry);
    if (method?.body === undefined) return [];
    const result: TypeScriptCallbackBinding[] = [];
    for (const [index, argument] of entry.arguments.entries()) {
      const parameter = method.parameters[index];
      const target = this.#literalCallback(argument);
      if (parameter === undefined || target === undefined) continue;
      for (const site of this.#directCalls(method.body, parameter))
        result.push({ entry, site, target, evidence: [entry, parameter, site, target] });
    }
    return result;
  }

  #privateMethod(call: ts.CallExpression): ts.MethodDeclaration | undefined {
    const access = call.expression;
    if (
      !ts.isPropertyAccessExpression(access) ||
      access.expression.kind !== ts.SyntaxKind.ThisKeyword ||
      call.questionDotToken !== undefined ||
      access.questionDotToken !== undefined ||
      call.arguments.some(ts.isSpreadElement)
    )
      return undefined;
    const declaration = this.#checker.getResolvedSignature(call)?.getDeclaration();
    if (
      declaration === undefined ||
      !ts.isMethodDeclaration(declaration) ||
      declaration.body === undefined ||
      declaration.asteriskToken !== undefined ||
      this.#checker.getSymbolAtLocation(access.name)?.valueDeclaration !== declaration ||
      !ts.isClassDeclaration(declaration.parent) ||
      this.#lexicalClass(access) !== declaration.parent ||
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
    return this.#stableMethod(declaration, declaration.parent) ? declaration : undefined;
  }

  #stableMethod(method: ts.MethodDeclaration, owner: ts.ClassDeclaration): boolean {
    const earlier = this.#stable.get(method);
    if (earlier !== undefined) return earlier;
    const symbol = this.#checker.getSymbolAtLocation(method.name);
    if (symbol === undefined) return false;
    const name = symbol.getName();
    const unsafe = (node: ts.Node): true | undefined => {
      if (ts.isIdentifier(node) && node.text === 'eval') return true;
      if (
        ts.isPropertyAccessExpression(node) &&
        node.name.text === name &&
        this.#checker.getSymbolAtLocation(node.name)?.valueDeclaration === method
      ) {
        if (!ts.isCallExpression(node.parent) || node.parent.expression !== node) return true;
      }
      if (
        node.kind === ts.SyntaxKind.ThisKeyword &&
        ts.isExpression(node) &&
        this.#lexicalClass(node) === owner
      ) {
        const member = node.parent;
        if (!ts.isPropertyAccessExpression(member) || member.expression !== node) return true;
        if (!this.#classes.preservesMethodAccess(member, owner)) return true;
      }
      return node.forEachChild(unsafe);
    };
    const stable =
      this.#classes.hasPlainConstruction(owner) &&
      this.#classes.preservesMethods(owner) &&
      this.#classes.preservesInstances(owner) &&
      owner.forEachChild(unsafe) === undefined;
    this.#stable.set(method, stable);
    return stable;
  }

  #lexicalClass(node: ts.Node): ts.ClassLikeDeclaration | undefined {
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

  #literalCallback(argument: ts.Expression): TypeScriptCallbackBinding['target'] | undefined {
    while (ts.isParenthesizedExpression(argument)) argument = argument.expression;
    return ts.isArrowFunction(argument) || ts.isFunctionExpression(argument) ? argument : undefined;
  }

  #directCalls(body: ts.Block, parameter: ts.ParameterDeclaration): readonly ts.CallExpression[] {
    const earlier = this.#parameterCalls.get(parameter);
    if (earlier !== undefined) return earlier;
    const calls: ts.CallExpression[] = [];
    for (const { node } of TypeScriptParameterReferences.find(this.#checker, body, parameter)) {
      const call = node.parent;
      if (!ts.isCallExpression(call) || call.expression !== node) {
        this.#parameterCalls.set(parameter, []);
        return [];
      }
      calls.push(call);
    }
    this.#parameterCalls.set(parameter, calls);
    return calls;
  }
}
