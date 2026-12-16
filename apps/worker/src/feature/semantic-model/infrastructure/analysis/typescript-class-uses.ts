import ts from 'typescript';
import { TypeScriptFlowExpressions } from './typescript-flow-expressions';

type ClassReference = ts.Identifier | ts.ElementAccessExpression;

/** Checks how the analyzed source can use the class object before proving a method target. */
export class TypeScriptClassUses {
  #classUses: ReadonlyMap<ts.ClassDeclaration, readonly ClassReference[]> | undefined;
  #methodCalls: ReadonlyMap<ts.MethodDeclaration, readonly ts.CallExpression[]> | undefined;
  readonly #closedInstances: WeakMap<ts.ClassDeclaration, boolean> = new WeakMap<
    ts.ClassDeclaration,
    boolean
  >();
  readonly #arrowFields: WeakMap<ts.ParameterDeclaration, boolean> = new WeakMap<
    ts.ParameterDeclaration,
    boolean
  >();
  readonly #checker: ts.TypeChecker;
  readonly #retained = new WeakMap<ts.NewExpression, boolean>();
  #nativeBindUnchanged: boolean | undefined;
  readonly #program: ts.Program;

  public constructor(program: ts.Program) {
    this.#program = program;

    this.#checker = program.getTypeChecker();
  }

  /** Rejects source class shapes that can replace the constructor or its methods. */
  public hasPlainConstruction(owner: ts.ClassDeclaration): boolean {
    const substitutesReceiver = (node: ts.Node): true | undefined => {
      if (ts.isFunctionLike(node) || ts.isClassLike(node)) return undefined;
      if (ts.isReturnStatement(node) && node.expression !== undefined) return true;
      return node.forEachChild(substitutesReceiver);
    };
    if (
      owner.heritageClauses?.some(({ token }) => token === ts.SyntaxKind.ExtendsKeyword) ||
      ts.getDecorators(owner)?.length ||
      owner.members.some(
        (member) =>
          ts.isClassStaticBlockDeclaration(member) ||
          (ts.isConstructorDeclaration(member) &&
            member.body?.forEachChild(substitutesReceiver) === true) ||
          (member.name !== undefined && ts.isComputedPropertyName(member.name)) ||
          (ts.canHaveDecorators(member) && !!ts.getDecorators(member)?.length) ||
          (ts.isFunctionLike(member) &&
            member.parameters.some((parameter) => !!ts.getDecorators(parameter)?.length)),
      )
    )
      return false;
    return true;
  }

  /** Checks that uses of the class object preserve its members and prototype. */
  public preservesMethods(
    owner: ts.ClassDeclaration,
    captured?: ts.PropertyAccessExpression,
    canExtend = false,
  ): boolean {
    return this.#uses(owner).every((node) => {
      const value = this.#valueAt(node);
      if (ts.isNewExpression(value.parent) && value.parent.expression === value) return true;
      if (
        canExtend &&
        ts.isExpressionWithTypeArguments(value.parent) &&
        value.parent.expression === value &&
        ts.isHeritageClause(value.parent.parent) &&
        value.parent.parent.token === ts.SyntaxKind.ExtendsKeyword
      )
        return true;
      if (!ts.isPropertyAccessExpression(value.parent) || value.parent.expression !== value)
        return false;
      if (value.parent === captured) return true;
      if (this.#readsStaticStrings(value.parent, owner)) return true;
      const call = value.parent.parent;
      return (
        ts.isCallExpression(call) &&
        call.expression === value.parent &&
        this.#checker.getResolvedSignature(call)?.declaration?.parent === owner
      );
    });
  }

  #readsStaticStrings(access: ts.PropertyAccessExpression, owner: ts.ClassDeclaration): boolean {
    const field = this.symbol(access.name)?.valueDeclaration;
    if (
      field === undefined ||
      !ts.isPropertyDeclaration(field) ||
      field.parent !== owner ||
      field.initializer === undefined ||
      !field.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.StaticKeyword) ||
      !field.modifiers.some(({ kind }) => kind === ts.SyntaxKind.ReadonlyKeyword) ||
      TypeScriptFlowExpressions.writesMember(access)
    )
      return false;
    const data = ts.isAsExpression(field.initializer)
      ? field.initializer.expression
      : field.initializer;
    return ts.isArrayLiteralExpression(data) && data.elements.every(ts.isStringLiteral);
  }

  /** Checks that allocations outside an independently checked lifetime stay within direct calls. */
  public preservesInstances(
    owner: ts.ClassDeclaration,
    checkedAllocation?: ts.NewExpression,
  ): boolean {
    const checked = checkedAllocation === undefined ? this.#closedInstances.get(owner) : undefined;
    if (checked !== undefined) return checked;
    const stable = this.everyAllocation(
      owner,
      (allocation) => allocation === checkedAllocation || this.#closedValue(allocation, owner),
    );
    if (checkedAllocation === undefined) this.#closedInstances.set(owner, stable);
    return stable;
  }

  /** Applies a use check to the allocations of this known class. */
  public everyAllocation(
    owner: ts.ClassDeclaration,
    check: (allocation: ts.NewExpression) => boolean,
  ): boolean {
    return this.#uses(owner).every((node) => {
      const value = this.#valueAt(node);
      const allocation = value.parent;
      return (
        !ts.isNewExpression(allocation) || allocation.expression !== value || check(allocation)
      );
    });
  }

  /** Checks that other known calls to a factory keep its returned instances within direct uses. */
  public preservesFactoryResults(owner: ts.ClassDeclaration, selected: ts.CallExpression): boolean {
    const target = this.#checker.getResolvedSignature(selected)?.getDeclaration();
    if (target === undefined || !ts.isMethodDeclaration(target)) return false;
    this.#methodCalls ??= this.#indexMethodCalls();
    const calls = this.#methodCalls.get(target);
    return (
      calls !== undefined &&
      calls.every((call) => {
        const value = ts.isAwaitExpression(call.parent) ? call.parent : call;
        return call === selected || this.#closedValue(value, owner);
      })
    );
  }

  #indexMethodCalls(): ReadonlyMap<ts.MethodDeclaration, readonly ts.CallExpression[]> {
    const index = new Map<ts.MethodDeclaration, ts.CallExpression[]>();
    const visit = (node: ts.Node): void => {
      if (ts.isTypeNode(node)) return;
      if (ts.isCallExpression(node)) {
        const target = this.#checker.getResolvedSignature(node)?.getDeclaration();
        if (target !== undefined && ts.isMethodDeclaration(target)) {
          const sites = index.get(target) ?? [];
          sites.push(node);
          index.set(target, sites);
        }
      }
      node.forEachChild(visit);
    };
    for (const source of this.#program.getSourceFiles())
      if (!source.isDeclarationFile) visit(source);
    return index;
  }

  public plainReceiver(owner: ts.ClassDeclaration): boolean {
    if (!this.hasPlainConstruction(owner) || !this.preservesMethods(owner)) return false;
    const constructor = owner.members.find(ts.isConstructorDeclaration);
    if (
      constructor &&
      (constructor.body?.statements.length !== 0 ||
        constructor.parameters.some((p) => p.initializer))
    )
      return false;
    const escapes = (node: ts.Node): true | undefined => {
      if (node.kind === ts.SyntaxKind.ThisKeyword) {
        const field = node.parent;
        if (!ts.isPropertyAccessExpression(field) || field.expression !== node) return true;
        const use = field.parent;
        const method = ts.isPropertyAccessExpression(use) && use.expression === field ? use : field;
        if (!ts.isCallExpression(method.parent) || method.parent.expression !== method) return true;
      }
      return node.forEachChild(escapes);
    };
    return !escapes(owner);
  }

  /** A readonly reference is stable only while every holder keeps it inside checked calls. */
  public retainsDependency(reference: ts.Expression, depth = 0): boolean {
    const use = reference.parent;
    if (
      depth >= 16 ||
      !ts.isNewExpression(use) ||
      !use.arguments ||
      use.arguments.some(ts.isSpreadElement)
    )
      return false;
    const owner = this.classOf(use);
    if (!owner || !this.plainReceiver(owner)) return false;
    const constructor = owner.members.find(ts.isConstructorDeclaration);
    const field = constructor?.parameters[use.arguments.indexOf(reference)];
    if (
      !constructor ||
      !field ||
      !ts.isParameterPropertyDeclaration(field, constructor) ||
      !(ts.getCombinedModifierFlags(field) & ts.ModifierFlags.Readonly)
    )
      return false;
    if (ts.isExpressionStatement(use.parent)) return true;
    const cached = this.#retained.get(use);
    if (cached !== undefined) return cached;
    // Cycles and exhausted chains cannot establish a closed use.
    this.#retained.set(use, false);
    const safe = this.#closedValue(use, owner, depth + 1);
    this.#retained.set(use, safe);
    return safe;
  }

  #closedValue(value: ts.Expression, owner: ts.ClassDeclaration, retentionDepth?: number): boolean {
    if (this.directMethod(value, owner) !== undefined) return true;
    const declaration = value.parent;
    if (
      !ts.isVariableDeclaration(declaration) ||
      !ts.isIdentifier(declaration.name) ||
      !ts.isVariableDeclarationList(declaration.parent) ||
      (declaration.parent.flags & ts.NodeFlags.Const) === 0 ||
      !ts.isVariableStatement(declaration.parent.parent) ||
      (!ts.isBlock(declaration.parent.parent.parent) &&
        (retentionDepth === undefined ||
          !ts.isSourceFile(declaration.parent.parent.parent) ||
          declaration.parent.parent.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)))
    )
      return false;
    const { name } = declaration;
    const symbol = this.symbol(name);
    if (symbol === undefined) return false;
    const unsafe = (node: ts.Node): true | undefined => {
      if (ts.isTypeNode(node)) return undefined;
      if (ts.isIdentifier(node) && node.text === 'eval') return true;
      if (
        ts.isIdentifier(node) &&
        node !== name &&
        node.text === name.text &&
        this.#unalias(this.symbol(node)) === symbol &&
        this.directMethod(node, owner) === undefined &&
        (retentionDepth === undefined || !this.retainsDependency(node, retentionDepth))
      )
        return true;
      return node.forEachChild(unsafe);
    };
    return unsafe(declaration.parent.parent.parent) !== true;
  }

  /** Checks an invocation on a receiver against a method body on its own class. */
  public directMethod(
    value: ts.Expression,
    owner: ts.ClassDeclaration,
    throughInterface = false,
  ): ts.CallExpression | undefined {
    const member = value.parent;
    if (!ts.isPropertyAccessExpression(member) || member.expression !== value) return undefined;
    const call = member.parent;
    if (!ts.isCallExpression(call) || call.expression !== member) return undefined;
    const declaration = this.#checker.getResolvedSignature(call)?.getDeclaration();
    if (declaration === undefined) return undefined;
    if (
      ts.isMethodDeclaration(declaration) &&
      declaration.parent === owner &&
      declaration.body !== undefined
    )
      return call;
    if (!throughInterface || !ts.isMethodSignature(declaration)) return undefined;
    return this.instanceMethod(owner, member.name.text) === undefined ? undefined : call;
  }

  /** Finds an own executable method compatible with a checked interface dispatch. */
  public instanceMethod(
    owner: ts.ClassDeclaration,
    name: string,
  ): ts.MethodDeclaration | undefined {
    const implementations = owner.members.filter(
      (candidate): candidate is ts.MethodDeclaration =>
        ts.isMethodDeclaration(candidate) &&
        candidate.body !== undefined &&
        (ts.isIdentifier(candidate.name) || ts.isStringLiteral(candidate.name)) &&
        candidate.name.text === name &&
        !candidate.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.StaticKeyword),
    );
    return implementations.length === 1 ? implementations[0] : undefined;
  }

  /** Checks the library declaration used to bind a method to its receiver. */
  public isFunctionBind(call: ts.CallExpression): boolean {
    const declaration = this.#checker.getResolvedSignature(call)?.getDeclaration();
    return (
      declaration !== undefined &&
      ts.isMethodSignature(declaration) &&
      ts.isInterfaceDeclaration(declaration.parent) &&
      ['Function', 'CallableFunction'].includes(declaration.parent.name.text) &&
      this.#program.isSourceFileDefaultLibrary(declaration.getSourceFile()) &&
      this.#hasUnchangedNativeBind()
    );
  }

  #hasUnchangedNativeBind(): boolean {
    if (this.#nativeBindUnchanged !== undefined) return this.#nativeBindUnchanged;
    const reflectiveMembers = new Set([
      'constructor',
      'prototype',
      '__proto__',
      'getPrototypeOf',
      'setPrototypeOf',
    ]);
    const reachesPrototype = (node: ts.Node): true | undefined => {
      if (ts.isTypeNode(node)) return undefined;
      if (ts.isIdentifier(node) && node.text === 'Function') {
        const declaration = this.symbol(node)?.valueDeclaration;
        if (
          declaration !== undefined &&
          this.#program.isSourceFileDefaultLibrary(declaration.getSourceFile())
        )
          return true;
      }
      if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
        const key = ts.isPropertyAccessExpression(node) ? node.name : node.argumentExpression;
        if (ts.isIdentifier(key) || ts.isStringLiteralLike(key)) {
          if (reflectiveMembers.has(key.text)) return true;
          if (key.text === 'bind' && TypeScriptFlowExpressions.writesMember(node)) return true;
        }
      }
      if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
        const key = node.propertyName ?? node.name;
        if (
          (ts.isIdentifier(key) || ts.isStringLiteralLike(key)) &&
          reflectiveMembers.has(key.text)
        )
          return true;
      }
      if (ts.isIdentifier(node) && node.text === 'eval') return true;
      return node.forEachChild(reachesPrototype);
    };
    this.#nativeBindUnchanged = this.#program
      .getSourceFiles()
      .every((source) => source.isDeclarationFile || reachesPrototype(source) !== true);
    return this.#nativeBindUnchanged;
  }

  /** Requires calls through the current instance to preserve its method declarations. */
  public preservesMethodAccess(
    member: ts.PropertyAccessExpression,
    owner: ts.ClassDeclaration,
  ): boolean {
    if (['constructor', 'prototype', '__proto__'].includes(member.name.text)) return false;
    const parent = member.parent;
    const declaration = this.#checker.getSymbolAtLocation(member.name)?.valueDeclaration;
    if (ts.isCallExpression(parent) && parent.expression === member)
      return (
        this.directMethod(member.expression, owner) !== undefined ||
        (declaration !== undefined &&
          ts.isParameter(declaration) &&
          this.#arrowField(owner, declaration))
      );
    return (
      declaration === undefined ||
      !ts.isMethodDeclaration(declaration) ||
      declaration.parent !== owner
    );
  }

  /** Locates the unchanged arrow supplied to a readonly constructor field. */
  public suppliedArrow(
    member: ts.PropertyAccessExpression,
    owner: ts.ClassDeclaration,
    allocation: ts.NewExpression,
  ):
    { readonly parameter: ts.ParameterDeclaration; readonly target: ts.ArrowFunction } | undefined {
    const parameter = this.symbol(member.name)?.valueDeclaration;
    if (
      parameter === undefined ||
      !ts.isParameter(parameter) ||
      !ts.isConstructorDeclaration(parameter.parent) ||
      !this.#arrowField(owner, parameter)
    )
      return undefined;
    const target = this.#arrowArgument(allocation, parameter.parent.parameters.indexOf(parameter));
    return target === undefined ? undefined : { parameter, target };
  }

  #arrowField(owner: ts.ClassDeclaration, parameter: ts.ParameterDeclaration): boolean {
    const previous = this.#arrowFields.get(parameter);
    if (previous !== undefined) return previous;
    const constructor = parameter.parent;
    if (
      !ts.isConstructorDeclaration(constructor) ||
      constructor.parent !== owner ||
      constructor.parameters.some(
        ({ name, initializer, dotDotDotToken }) =>
          !ts.isIdentifier(name) || initializer !== undefined || dotDotDotToken !== undefined,
      ) ||
      !ts.isParameterPropertyDeclaration(parameter, constructor) ||
      !parameter.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ReadonlyKeyword)
    )
      return false;
    const index = constructor.parameters.indexOf(parameter);
    const allocations = this.#uses(owner).flatMap((node) => {
      const value = this.#valueAt(node);
      const allocation = value.parent;
      return ts.isNewExpression(allocation) && allocation.expression === value ? [allocation] : [];
    });
    const escapes = (node: ts.Node): true | undefined => {
      if (
        ts.isPropertyAccessExpression(node) &&
        this.#checker.getSymbolAtLocation(node.name)?.valueDeclaration === parameter &&
        (!ts.isCallExpression(node.parent) || node.parent.expression !== node)
      )
        return true;
      return node.forEachChild(escapes);
    };
    const valid =
      allocations.length > 0 &&
      allocations.every((allocation) => this.#arrowArgument(allocation, index) !== undefined) &&
      owner.forEachChild(escapes) !== true;
    this.#arrowFields.set(parameter, valid);
    return valid;
  }

  #arrowArgument(allocation: ts.NewExpression, index: number): ts.ArrowFunction | undefined {
    const args = allocation.arguments;
    const argument = args?.[index];
    if (argument === undefined || args?.some(ts.isSpreadElement)) return undefined;
    const target = TypeScriptFlowExpressions.unwrap(argument);
    return ts.isArrowFunction(target) ? target : undefined;
  }

  #valueAt(node: ClassReference): ts.Expression {
    const parent = node.parent;
    return ts.isPropertyAccessExpression(parent) && parent.name === node ? parent : node;
  }

  #uses(owner: ts.ClassDeclaration): readonly ClassReference[] {
    this.#classUses ??= this.#indexClassUses();
    return this.#classUses.get(owner) ?? [];
  }

  #indexClassUses(): ReadonlyMap<ts.ClassDeclaration, readonly ClassReference[]> {
    const index = new Map<ts.ClassDeclaration, ClassReference[]>();
    const visit = (node: ts.Node): void => {
      if (ts.isTypeNode(node) || ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
        return;
      if (ts.isIdentifier(node) || ts.isElementAccessExpression(node)) {
        const owner = this.declaration(node);
        if (owner !== undefined && node !== owner.name) {
          const uses = index.get(owner) ?? [];
          uses.push(node);
          index.set(owner, uses);
        }
      }
      node.forEachChild(visit);
    };
    for (const source of this.#program.getSourceFiles())
      if (!source.isDeclarationFile) visit(source);
    return index;
  }

  /** Follows an allocation to its exact non-inherited class. */
  public classOf(allocation: ts.NewExpression): ts.ClassDeclaration | undefined {
    const owner = this.declaration(allocation.expression);
    return owner !== undefined &&
      !owner.heritageClauses?.some(({ token }) => token === ts.SyntaxKind.ExtendsKeyword)
      ? owner
      : undefined;
  }

  /** Follows a value reference to its source class declaration. */
  public declaration(node: ts.Node): ts.ClassDeclaration | undefined {
    const reference = ts.isElementAccessExpression(node)
      ? this.#namespaceMember(node)
      : this.symbol(node);
    const symbol = this.#unalias(reference);
    const owner = symbol?.valueDeclaration;
    return owner !== undefined && ts.isClassDeclaration(owner) ? owner : undefined;
  }

  #namespaceMember(node: ts.ElementAccessExpression): ts.Symbol | undefined {
    const key = node.argumentExpression;
    if (!ts.isStringLiteralLike(key)) return undefined;
    const namespace = this.#unalias(this.symbol(node.expression));
    return namespace !== undefined && (namespace.flags & ts.SymbolFlags.Module) !== 0
      ? this.#checker.getExportsOfModule(namespace).find((member) => member.getName() === key.text)
      : undefined;
  }

  #unalias(reference: ts.Symbol | undefined): ts.Symbol | undefined {
    return reference !== undefined && (reference.flags & ts.SymbolFlags.Alias) !== 0
      ? this.#checker.getAliasedSymbol(reference)
      : reference;
  }

  /** Looks up a written value, including object shorthand. */
  public symbol(node: ts.Node): ts.Symbol | undefined {
    return ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
      ? this.#checker.getShorthandAssignmentValueSymbol(node.parent)
      : this.#checker.getSymbolAtLocation(node);
  }
}
