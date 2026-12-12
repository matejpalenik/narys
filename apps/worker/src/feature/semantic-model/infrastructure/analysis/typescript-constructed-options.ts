import ts from 'typescript';
import type { TypeScriptClassUses } from './typescript-class-uses';
import { TypeScriptFlowExpressions } from './typescript-flow-expressions';
import { TypeScriptParameterReferences } from './typescript-parameter-references';

interface Value {
  readonly expression: ts.Expression;
  readonly evidence: readonly ts.Node[];
}

interface ConstructedValue extends Value {
  readonly expression: ts.NewExpression;
  readonly concrete: ts.ClassDeclaration;
  readonly factoryCall: ts.CallExpression | undefined;
}

interface SuppliedOption {
  readonly value: ts.Expression;
  readonly evidence: readonly ts.Node[];
}

interface SiblingOptions {
  readonly object: ts.ObjectLiteralExpression;
  readonly uses: ReadonlyMap<string, readonly ts.PropertyAccessExpression[]>;
}

/** One exact options field used as the receiver of a contextual call. */
interface ConstructedOption {
  readonly constructor: ts.ConstructorDeclaration;
  readonly parameter: ts.ParameterDeclaration;
  readonly owner: ts.ClassDeclaration;
  readonly object: ts.ObjectLiteralExpression;
  readonly entryMethod: string;
  readonly slot: string;
  readonly member: string;
}

/** Checks fresh dependencies supplied through worker options and closed helper constructors. */
export class TypeScriptConstructedOptions {
  readonly #checker: ts.TypeChecker;
  readonly #classes: TypeScriptClassUses;

  public constructor(checker: ts.TypeChecker, classes: TypeScriptClassUses) {
    this.#checker = checker;
    this.#classes = classes;
  }

  /** Resolves a field after checking who can observe or change the supplied options. */
  public read({
    constructor,
    parameter,
    owner,
    object,
    entryMethod,
    slot,
    member,
  }: ConstructedOption): ConstructedValue | undefined {
    if (
      constructor.parameters.some(
        ({ name, initializer, dotDotDotToken }) =>
          !ts.isIdentifier(name) || initializer !== undefined || dotDotDotToken !== undefined,
      )
    )
      return undefined;
    const field = this.#option(object, slot, false);
    if (field === undefined || field === 'absent') return undefined;
    const callbacks = new Map<string, readonly ts.Node[]>();
    const uses = new Map<string, ts.PropertyAccessExpression[]>();
    const readsOption = (use: ts.PropertyAccessExpression, excluded?: string): boolean => {
      if (!this.#safeOptionUse(use, object, callbacks, excluded)) return false;
      const property = use.parent;
      if (!ts.isPropertyAccessExpression(property)) return false;
      const current = uses.get(property.name.text) ?? [];
      current.push(property);
      uses.set(property.name.text, current);
      return true;
    };
    if (
      !this.#classes.preservesInstances(owner) ||
      !this.#safeClass(owner, (use) => {
        if (use.name.text === entryMethod && this.#invocation(use) === undefined) return false;
        return (
          this.#checker.getSymbolAtLocation(use.name)?.valueDeclaration !== parameter ||
          readsOption(use)
        );
      })
    )
      return undefined;
    const retained = this.#retainedOptions(constructor, parameter, (use) => readsOption(use, slot));
    if (retained === undefined) return undefined;
    const selected = this.#checkedInstance(field.value, member, { object, uses });
    if (
      selected === undefined ||
      !this.#preservesOtherInstances(selected) ||
      uses
        .get(slot)
        ?.some((use) => this.#classes.directMethod(use, selected.concrete, true) === undefined)
    )
      return undefined;
    return {
      ...selected,
      evidence: [
        parameter,
        object,
        ...field.evidence,
        ...retained,
        ...[...callbacks.values()].flat(),
        ...selected.evidence,
      ],
    };
  }

  #option(
    object: ts.ObjectLiteralExpression,
    key: string,
    followSpread: boolean,
    seen: ReadonlySet<ts.Node> = new Set(),
  ): SuppliedOption | 'absent' | undefined {
    if (seen.has(object)) return undefined;
    const visited = new Set(seen).add(object);
    if (
      object.properties.some(
        (node) =>
          !ts.isSpreadAssignment(node) &&
          (!(ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) ||
            (!ts.isIdentifier(node.name) && !ts.isStringLiteral(node.name)) ||
            node.name.text === '__proto__'),
      )
    )
      return undefined;
    for (const node of [...object.properties].reverse()) {
      if (ts.isSpreadAssignment(node)) {
        if (!followSpread) return undefined;
        const spread = ts.isObjectLiteralExpression(node.expression)
          ? { expression: node.expression, evidence: [node.expression] }
          : this.#factoryResult(node.expression, true);
        if (spread === undefined || !ts.isObjectLiteralExpression(spread.expression))
          return undefined;
        const field = this.#option(spread.expression, key, true, visited);
        if (field !== 'absent')
          return field && { ...field, evidence: [node, ...spread.evidence, ...field.evidence] };
        continue;
      }
      if (
        (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) &&
        (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
        node.name.text === key
      )
        return {
          evidence: [node],
          value: ts.isPropertyAssignment(node) ? node.initializer : node.name,
        };
    }
    return 'absent';
  }

  #safeOptionUse(
    options: ts.PropertyAccessExpression,
    argument: ts.ObjectLiteralExpression,
    callbacks: Map<string, readonly ts.Node[]>,
    excluded?: string,
  ): boolean {
    const field = options.parent;
    if (
      !ts.isPropertyAccessExpression(field) ||
      field.expression !== options ||
      field.name.text === excluded ||
      ['constructor', 'prototype', '__proto__'].includes(field.name.text) ||
      TypeScriptFlowExpressions.writesMember(field)
    )
      return false;
    const call = this.#invocation(field);
    if (call === undefined) return true;
    const key = field.name.text;
    if (callbacks.has(key)) return true;
    const supplied = this.#option(argument, key, true);
    if (supplied === undefined || supplied === 'absent') return false;
    const callback = this.#receiverFreeCallback(supplied.value);
    if (callback === undefined) return false;
    callbacks.set(key, [...supplied.evidence, callback]);
    return true;
  }

  #receiverFreeCallback(value: ts.Expression): ts.Node | undefined {
    const declaration = ts.isIdentifier(value)
      ? this.#constant(value)?.initializer
      : ts.isPropertyAccessExpression(value)
        ? this.#staticMethod(value, value)
        : value;
    if (declaration === undefined) return undefined;
    if (ts.isArrowFunction(declaration)) return declaration;
    if (!ts.isFunctionExpression(declaration) && !ts.isMethodDeclaration(declaration))
      return undefined;
    const unsafe = (node: ts.Node): true | undefined => {
      if (
        (node.kind === ts.SyntaxKind.ThisKeyword && ts.isExpression(node)) ||
        (ts.isIdentifier(node) && node.text === 'eval')
      )
        return true;
      return node.forEachChild(unsafe);
    };
    return declaration.body !== undefined && unsafe(declaration) !== true ? declaration : undefined;
  }

  #factoryResult(
    expression: ts.Expression,
    instanceMethod: boolean,
    awaited = false,
  ): Value | undefined {
    if (!ts.isCallExpression(expression) || ts.isCallChain(expression)) return undefined;
    const access = expression.expression;
    if (!ts.isPropertyAccessExpression(access)) return undefined;
    const declared = this.#checker.getResolvedSignature(expression)?.getDeclaration();
    if (
      declared === undefined ||
      !ts.isMethodDeclaration(declared) ||
      declared.asteriskToken !== undefined ||
      (!awaited && declared.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.AsyncKeyword))
    )
      return undefined;
    const staticallySupplied = this.#staticMethod(access) === declared;
    const receiver =
      !staticallySupplied && instanceMethod
        ? this.#checkedInstance(access.expression, access.name.text)
        : undefined;
    if (
      !staticallySupplied &&
      (receiver === undefined ||
        declared.parent !== receiver.concrete ||
        !this.#preservesOtherInstances(receiver))
    )
      return undefined;
    const body = declared.body;
    const returned = body?.statements.at(-1);
    if (
      body === undefined ||
      returned === undefined ||
      !ts.isReturnStatement(returned) ||
      returned.expression === undefined ||
      !body.statements.slice(0, -1).every(ts.isVariableStatement)
    )
      return undefined;
    return {
      expression: returned.expression,
      evidence: [expression, declared, ...(receiver?.evidence ?? [])],
    };
  }

  #staticMethod(
    access: ts.PropertyAccessExpression,
    captured?: ts.PropertyAccessExpression,
  ): ts.MethodDeclaration | undefined {
    const owner = this.#classes.declaration(access.expression);
    const declaration = this.#checker.getSymbolAtLocation(access.name)?.valueDeclaration;
    return owner !== undefined &&
      declaration !== undefined &&
      ts.isMethodDeclaration(declaration) &&
      declaration.parent === owner &&
      declaration.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.StaticKeyword) &&
      this.#safeClass(owner, () => true, captured)
      ? declaration
      : undefined;
  }

  #retainedOptions(
    constructor: ts.ConstructorDeclaration,
    parameter: ts.ParameterDeclaration,
    read: (access: ts.PropertyAccessExpression) => boolean,
  ): readonly ts.Node[] | undefined {
    const body = constructor.body;
    if (body === undefined) return undefined;
    const [statement] = body.statements;
    if (statement === undefined) return [];
    if (body.statements.length !== 1 || !ts.isExpressionStatement(statement)) return undefined;
    const assignment = statement.expression;
    if (
      !ts.isBinaryExpression(assignment) ||
      assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isPropertyAccessExpression(assignment.left) ||
      assignment.left.expression.kind !== ts.SyntaxKind.ThisKeyword ||
      !ts.isNewExpression(assignment.right)
    )
      return undefined;
    const { left, right } = assignment;
    const [input] = right.arguments ?? [];
    if (
      input === undefined ||
      !ts.isIdentifier(input) ||
      right.arguments?.length !== 1 ||
      this.#checker.getSymbolAtLocation(input)?.valueDeclaration !== parameter
    )
      return undefined;
    const localField = this.#checker.getSymbolAtLocation(left.name)?.valueDeclaration;
    const helper = this.#classes.classOf(right);
    const capture = helper?.members.find(ts.isConstructorDeclaration);
    const [options] = capture?.parameters ?? [];
    if (
      localField === undefined ||
      !ts.isPropertyDeclaration(localField) ||
      !localField.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ReadonlyKeyword) ||
      helper === undefined ||
      capture === undefined ||
      capture.body?.statements.length !== 0 ||
      capture.parameters.length !== 1 ||
      options === undefined ||
      !ts.isParameterPropertyDeclaration(options, capture) ||
      !options.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ReadonlyKeyword) ||
      !this.#classes.preservesInstances(helper, right) ||
      !this.#safeClass(
        helper,
        (use) =>
          this.#checker.getSymbolAtLocation(use.name)?.valueDeclaration !== options || read(use),
      )
    )
      return undefined;
    const unsafe = (node: ts.Node): true | undefined => {
      if (
        ts.isPropertyAccessExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ThisKeyword &&
        node !== left &&
        this.#checker.getSymbolAtLocation(node.name)?.valueDeclaration === localField &&
        this.#classes.directMethod(node, helper) === undefined
      )
        return true;
      return node.forEachChild(unsafe);
    };
    return constructor.parent.forEachChild(unsafe) === true ? undefined : [right, helper];
  }

  #checkedInstance(
    expression: ts.Expression,
    member: string,
    options?: SiblingOptions,
  ): ConstructedValue | undefined {
    const identifier = ts.isIdentifier(expression) ? expression : undefined;
    const symbol = identifier && this.#classes.symbol(identifier);
    const variable = identifier && this.#constant(identifier);
    const supplied = identifier === undefined ? expression : variable?.initializer;
    const awaited = supplied !== undefined && ts.isAwaitExpression(supplied);
    const initial = awaited ? supplied.expression : supplied;
    if (initial === undefined) return undefined;
    const factory = this.#factoryResult(
      initial,
      options !== undefined && identifier === undefined,
      awaited,
    );
    const allocation = factory?.expression ?? initial;
    if (allocation === undefined || !ts.isNewExpression(allocation)) return undefined;
    const owner = this.#classes.classOf(allocation);
    const symbolOfClass = owner?.name && this.#classes.symbol(owner.name);
    if (
      owner === undefined ||
      (awaited &&
        (symbolOfClass === undefined ||
          this.#checker.getPropertyOfType(
            this.#checker.getDeclaredTypeOfSymbol(symbolOfClass),
            'then',
          ) !== undefined)) ||
      !this.#safeClass(
        owner,
        (use) =>
          (!awaited || use.name.text !== 'then') &&
          (use.name.text !== member || !!this.#invocation(use)),
      )
    )
      return undefined;
    const evidence: ts.Node[] = [allocation, owner, ...(factory?.evidence ?? [])];
    const value = {
      expression: allocation,
      concrete: owner,
      evidence,
      factoryCall: factory !== undefined && ts.isCallExpression(initial) ? initial : undefined,
    };
    if (identifier === undefined) return value;
    if (
      variable === undefined ||
      !ts.isVariableDeclarationList(variable.parent) ||
      (variable.parent.flags & ts.NodeFlags.Const) === 0 ||
      !ts.isVariableStatement(variable.parent.parent) ||
      !ts.isBlock(variable.parent.parent.parent) ||
      variable.getSourceFile() !== identifier.getSourceFile() ||
      variable.getEnd() > identifier.getStart()
    )
      return undefined;
    evidence.push(variable);
    const unsafe = (node: ts.Node): true | undefined => {
      if (ts.isTypeNode(node)) return undefined;
      if (ts.isIdentifier(node) && node.text === 'eval') return true;
      if (ts.isIdentifier(node) && node !== identifier && node !== variable.name) {
        const parent = node.parent;
        const found =
          ts.isShorthandPropertyAssignment(parent) && parent.name === node
            ? this.#checker.getShorthandAssignmentValueSymbol(parent)
            : this.#checker.getSymbolAtLocation(node);
        if (found === symbol) {
          const call = this.#classes.directMethod(node, owner);
          if (call !== undefined) evidence.push(call);
          else {
            const retained = options && this.#retainedInSibling(node, owner, options);
            if (retained === undefined) return true;
            evidence.push(...retained);
          }
        }
      }
      return node.forEachChild(unsafe);
    };
    return unsafe(variable.parent.parent.parent) === true ? undefined : value;
  }

  #retainedInSibling(
    reference: ts.Identifier,
    concrete: ts.ClassDeclaration,
    { object, uses }: SiblingOptions,
  ): readonly ts.Node[] | undefined {
    const call = reference.parent;
    const property = call.parent;
    if (
      !ts.isCallExpression(call) ||
      call.arguments.some(ts.isSpreadElement) ||
      !ts.isPropertyAssignment(property) ||
      property.parent !== object ||
      property.initializer !== call ||
      (!ts.isIdentifier(property.name) && !ts.isStringLiteral(property.name))
    )
      return undefined;
    const supplied = this.#option(object, property.name.text, false);
    if (!supplied || supplied === 'absent' || supplied.value !== call) return undefined;
    const factory = this.#factoryResult(call, true);
    const method = this.#checker.getResolvedSignature(call)?.getDeclaration();
    const usesArguments = (node: ts.Node): true | undefined =>
      ts.isIdentifier(node) && node.text === 'arguments' ? true : node.forEachChild(usesArguments);
    if (
      factory === undefined ||
      !ts.isNewExpression(factory.expression) ||
      method === undefined ||
      !ts.isMethodDeclaration(method) ||
      method.body?.statements.length !== 1 ||
      method.parameters.some(
        ({ name, initializer, dotDotDotToken }) =>
          !ts.isIdentifier(name) || initializer !== undefined || dotDotDotToken !== undefined,
      ) ||
      usesArguments(method.body) === true
    )
      return undefined;
    const parameter = method.parameters[call.arguments.indexOf(reference)];
    const helper = this.#classes.classOf(factory.expression);
    const constructor = helper?.members.find(ts.isConstructorDeclaration);
    if (
      parameter === undefined ||
      helper === undefined ||
      constructor?.body?.statements.length !== 0 ||
      !this.#preservesOtherInstances({
        concrete: helper,
        expression: factory.expression,
        factoryCall: call,
      })
    )
      return undefined;
    const [use, ...otherUses] = TypeScriptParameterReferences.find(
      this.#checker,
      method.body,
      parameter,
    );
    const args = factory.expression.arguments;
    if (
      use === undefined ||
      use.captured ||
      otherUses.length !== 0 ||
      args?.some(ts.isSpreadElement)
    )
      return undefined;
    const index = args?.indexOf(use.node) ?? -1;
    const retained = constructor.parameters[index];
    if (
      retained === undefined ||
      !ts.isParameterPropertyDeclaration(retained, constructor) ||
      !retained.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ReadonlyKeyword) ||
      constructor.parameters.some(
        ({ name, initializer, dotDotDotToken }) =>
          !ts.isIdentifier(name) || initializer !== undefined || dotDotDotToken !== undefined,
      ) ||
      uses
        .get(property.name.text)
        ?.some((site) => this.#classes.directMethod(site, helper, true) === undefined)
    )
      return undefined;
    const calls = new Set<ts.Node>();
    const checked = this.#safeClass(helper, (site) => {
      if (this.#classes.symbol(site.name)?.valueDeclaration !== retained) return true;
      const read =
        this.#classes.directMethod(site, concrete, true) ??
        this.#boundRead(site, concrete, retained);
      if (read === undefined) return false;
      calls.add(read);
      return true;
    });
    return checked
      ? [...factory.evidence, factory.expression, retained, helper, ...calls]
      : undefined;
  }

  #preservesOtherInstances({
    concrete,
    expression,
    factoryCall,
  }: Pick<ConstructedValue, 'concrete' | 'expression' | 'factoryCall'>): boolean {
    return (
      this.#classes.preservesInstances(concrete, expression) &&
      (factoryCall === undefined || this.#classes.preservesFactoryResults(concrete, factoryCall))
    );
  }

  #boundRead(
    site: ts.PropertyAccessExpression,
    concrete: ts.ClassDeclaration,
    retained: ts.ParameterDeclaration,
  ): ts.CallExpression | undefined {
    const parent = site.parent;
    const bind =
      ts.isPropertyAccessExpression(parent) && parent.expression === site
        ? parent.parent
        : ts.isCallExpression(parent)
          ? parent.expression
          : undefined;
    if (bind === undefined || !ts.isPropertyAccessExpression(bind) || bind.name.text !== 'bind')
      return undefined;
    const call = this.#invocation(bind);
    const method = bind.expression;
    const [argument] = call?.arguments ?? [];
    if (
      call === undefined ||
      call.arguments.length !== 1 ||
      argument === undefined ||
      !ts.isPropertyAccessExpression(argument) ||
      !ts.isPropertyAccessExpression(method) ||
      !ts.isPropertyAccessExpression(method.expression) ||
      this.#classes.instanceMethod(concrete, method.name.text) === undefined ||
      !this.#classes.isFunctionBind(call)
    )
      return undefined;
    return [method.expression, argument].every(
      (access) =>
        access.expression.kind === ts.SyntaxKind.ThisKeyword &&
        this.#classes.symbol(access.name)?.valueDeclaration === retained,
    )
      ? call
      : undefined;
  }

  #constant(node: ts.Identifier): ts.VariableDeclaration | undefined {
    const variable = this.#classes.symbol(node)?.valueDeclaration;
    return variable !== undefined &&
      ts.isVariableDeclaration(variable) &&
      ts.isVariableDeclarationList(variable.parent) &&
      (variable.parent.flags & ts.NodeFlags.Const) !== 0 &&
      variable.getSourceFile() === node.getSourceFile() &&
      variable.getEnd() < node.getStart()
      ? variable
      : undefined;
  }

  #invocation(member: ts.PropertyAccessExpression): ts.CallExpression | undefined {
    const parent = member.parent;
    return ts.isCallExpression(parent) && parent.expression === member ? parent : undefined;
  }

  #safeClass(
    owner: ts.ClassDeclaration,
    read: (access: ts.PropertyAccessExpression) => boolean,
    captured?: ts.PropertyAccessExpression,
  ): boolean {
    if (!this.#classes.hasPlainConstruction(owner)) return false;
    const unsafe = (node: ts.Node): true | undefined => {
      if (ts.isIdentifier(node) && node.text === 'eval') return true;
      if (node.kind === ts.SyntaxKind.ThisKeyword && ts.isExpression(node)) {
        const access = node.parent;
        if (
          !ts.isPropertyAccessExpression(access) ||
          access.expression !== node ||
          !this.#classes.preservesMethodAccess(access, owner) ||
          !read(access)
        )
          return true;
      }
      return node.forEachChild(unsafe);
    };
    return unsafe(owner) !== true && this.#classes.preservesMethods(owner, captured);
  }
}
