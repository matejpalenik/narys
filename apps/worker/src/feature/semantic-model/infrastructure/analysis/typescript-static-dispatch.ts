import ts from 'typescript';
import { TypeScriptRuntimeExpression } from '../../application/typescript-runtime-expression';
import { TypeScriptClassUses } from './typescript-class-uses';
import { TypeScriptFlowExpressions } from './typescript-flow-expressions';

interface DispatchAlternatives {
  readonly writes: ReadonlySet<ts.Symbol>;
  readonly allocationWrites: ReadonlyMap<ts.NewExpression, ReadonlySet<string | undefined>>;
  readonly allocationMembers: ReadonlySet<ts.Declaration>;
  readonly overrides: ReadonlySet<ts.Symbol>;
  readonly fieldInputs: ReadonlyMap<ts.Symbol, FieldInput>;
  readonly arguments: ReadonlyMap<ts.ParameterDeclaration, readonly (ts.Expression | undefined)[]>;
  readonly receiverInputs: ReadonlyMap<
    ts.MethodDeclaration,
    readonly (ts.Expression | undefined)[]
  >;
}

interface CallInputs {
  readonly arguments: Map<ts.ParameterDeclaration, (ts.Expression | undefined)[]>;
  readonly receivers: Map<ts.MethodDeclaration, (ts.Expression | undefined)[]>;
}

interface MemberWrite {
  readonly receiver: ts.Expression;
  readonly name: string | undefined;
  readonly member: ts.Symbol | undefined;
}

interface DescriptorValue {
  readonly descriptor: ts.Expression | undefined;
}

interface WriteIndex {
  readonly bindings: Set<ts.Symbol>;
  readonly stored: Map<ts.Symbol, (ts.Expression | undefined)[]>;
  readonly members: MemberWrite[];
  readonly descriptors: (DescriptorValue & { readonly member: ts.Symbol })[];
}

interface FieldInput {
  readonly parameter: ts.ParameterDeclaration;
  readonly assignment: ts.BinaryExpression;
}

interface ReceiverCheck {
  readonly name: string;
  readonly target: ts.Symbol;
  readonly alternatives: DispatchAlternatives;
  readonly checking: Set<ts.Symbol>;
  readonly evidence: Set<ts.Node>;
  remaining: number;
}

/** Rejects known alternatives before the compiler's selected signature can stand for a call target. */
export class TypeScriptStaticDispatch {
  static readonly #maxInputs = 16;
  static readonly #maxReceiverChecks = 64;
  readonly #program: ts.Program;
  readonly #checker: ts.TypeChecker;
  #classes: TypeScriptClassUses | undefined;
  #alternatives: DispatchAlternatives | undefined;

  public constructor(program: ts.Program) {
    this.#program = program;
    this.#checker = program.getTypeChecker();
  }

  /** Returns the source evidence for entering this implementation, or withholds confirmation. */
  public evidence(
    call: ts.CallExpression | ts.NewExpression,
    target: ts.Symbol,
    declaration: ts.SignatureDeclaration,
  ): readonly ts.Node[] | undefined {
    const alternatives = (this.#alternatives ??= this.#indexAlternatives());
    if (alternatives.writes.has(target)) return undefined;
    const evidence = new Set<ts.Node>();
    if ('asteriskToken' in declaration && declaration.asteriskToken !== undefined) {
      const advance = this.#generatorAdvance(call, declaration);
      if (advance === undefined) return undefined;
      evidence.add(advance);
    }
    const expression = call.expression;
    if (ts.isIdentifier(expression)) return [...evidence];
    if (!ts.isPropertyAccessExpression(expression) || ts.isPropertyAccessChain(expression))
      return undefined;
    const receiver = TypeScriptFlowExpressions.unwrap(expression.expression);
    if (
      alternatives.overrides.has(target) &&
      !this.#exactAllocation(receiver, target, alternatives.writes)
    )
      return undefined;
    const checked: ReceiverCheck = {
      name: expression.name.text,
      target,
      alternatives,
      checking: new Set(),
      evidence,
      remaining: TypeScriptStaticDispatch.#maxReceiverChecks,
    };
    return this.#matchesReceiver(receiver, checked) ? [...checked.evidence] : undefined;
  }

  #generatorAdvance(
    call: ts.CallExpression | ts.NewExpression,
    generator: ts.FunctionLikeDeclaration,
  ): ts.Node | undefined {
    // Calling a generator creates an iterator. A synchronous spread consumes
    // it, but a loop can exit early and next() advances only one step.
    const use = call.parent;
    const isAsync = ts
      .getModifiers(generator)
      ?.some(({ kind }) => kind === ts.SyntaxKind.AsyncKeyword);
    if (ts.isSpreadElement(use) && !isAsync) return use;
    let advance: ts.Node;
    if (
      ts.isForOfStatement(use) &&
      use.expression === call &&
      (!isAsync || use.awaitModifier !== undefined)
    )
      advance = use;
    else if (
      ts.isPropertyAccessExpression(use) &&
      use.name.text === 'next' &&
      ts.isCallExpression(use.parent) &&
      use.parent.expression === use &&
      !ts.isCallChain(use.parent)
    )
      advance = use.parent;
    else return undefined;
    const body = generator.body;
    if (body === undefined || !ts.isBlock(body)) return undefined;
    const last = body.statements.at(-1);
    const suspends = (node: ts.Node): true | undefined => {
      if (ts.isFunctionLike(node)) return undefined;
      if (ts.isYieldExpression(node) && (node.parent !== last || !ts.isExpressionStatement(last)))
        return true;
      return node.forEachChild(suspends);
    };
    return suspends(body) ? undefined : advance;
  }

  #matchesReceiver(value: ts.Expression, check: ReceiverCheck): boolean {
    if (check.remaining <= 0) return false;
    check.remaining -= 1;
    const node = TypeScriptRuntimeExpression.unwrap(value);
    if (ts.isConditionalExpression(node))
      return (
        this.#matchesReceiver(node.whenTrue, check) && this.#matchesReceiver(node.whenFalse, check)
      );
    const type = this.#checker.getTypeAtLocation(node);
    if (
      type.isUnionOrIntersection() ||
      (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0 ||
      !this.#sameDeclaration(this.#checker.getPropertyOfType(type, check.name), check.target)
    )
      return false;
    if (node.kind === ts.SyntaxKind.ThisKeyword)
      return this.#thisOwner(node, check) !== undefined && this.#permitsOpenReceiver(check);
    if ((type.flags & ts.TypeFlags.TypeParameter) !== 0) return false;
    if (ts.isNewExpression(node)) {
      const written = check.alternatives.allocationWrites.get(node);
      if (
        written?.has(check.name) === true ||
        written?.has(undefined) === true ||
        this.#constructionOwner(node, check.alternatives.writes) === undefined
      )
        return false;
      check.evidence.add(node);
      return true;
    }
    if (ts.isCallExpression(node)) return this.#matchesFactory(node, check);
    const symbol = this.#receiverSymbol(node);
    const declaration = symbol?.valueDeclaration;
    if (
      symbol === undefined ||
      declaration === undefined ||
      declaration.getSourceFile().isDeclarationFile ||
      check.alternatives.writes.has(symbol) ||
      check.checking.has(symbol)
    )
      return false;
    check.checking.add(symbol);
    try {
      return this.#matchesDeclaration(node, symbol, declaration, check);
    } finally {
      check.checking.delete(symbol);
    }
  }

  #matchesDeclaration(
    node: ts.Expression,
    symbol: ts.Symbol,
    declaration: ts.Declaration,
    check: ReceiverCheck,
  ): boolean {
    const qualifier = ts.isPropertyAccessExpression(node)
      ? TypeScriptFlowExpressions.unwrap(node.expression)
      : undefined;
    const namespace = qualifier === undefined || this.#namespace(qualifier);
    if (ts.isSourceFile(declaration) || ts.isModuleDeclaration(declaration)) return namespace;
    if (ts.isClassDeclaration(declaration))
      return namespace && this.#classUses().hasPlainConstruction(declaration);
    if (ts.isVariableDeclaration(declaration))
      return namespace && this.#matchesInitializer(declaration.initializer, check);
    // A field read through `this` has no single allocation. A visible write to
    // that field can replace either an initializer or a parameter property.
    if (qualifier !== undefined && check.alternatives.allocationMembers.has(declaration))
      return false;
    if (ts.isParameter(declaration)) {
      if (
        qualifier !== undefined &&
        (!ts.isConstructorDeclaration(declaration.parent) ||
          !ts.isParameterPropertyDeclaration(declaration, declaration.parent) ||
          this.#thisOwner(qualifier, check) !== declaration.parent.parent)
      )
        return false;
      return this.#matchesParameter(declaration, check);
    }
    if (
      !ts.isPropertyDeclaration(declaration) ||
      qualifier === undefined ||
      this.#thisOwner(qualifier, check) !== declaration.parent
    )
      return false;
    const field = check.alternatives.fieldInputs.get(symbol);
    if (field === undefined) return this.#matchesInitializer(declaration.initializer, check);
    check.evidence.add(field.assignment);
    return this.#matchesParameter(field.parameter, check);
  }

  #matchesInitializer(initializer: ts.Expression | undefined, check: ReceiverCheck): boolean {
    if (initializer === undefined || !this.#matchesReceiver(initializer, check)) return false;
    check.evidence.add(initializer);
    return true;
  }

  #matchesParameter(parameter: ts.ParameterDeclaration, check: ReceiverCheck): boolean {
    const owner = this.#checker.getTypeAtLocation(parameter.name).getSymbol()?.valueDeclaration;
    if (
      parameter.dotDotDotToken !== undefined ||
      parameter.questionToken !== undefined ||
      owner === undefined ||
      !ts.isClassDeclaration(owner) ||
      owner.getSourceFile().isDeclarationFile ||
      !this.#classUses().hasPlainConstruction(owner)
    )
      return false;
    if (
      parameter.initializer !== undefined &&
      !this.#matchesInitializer(parameter.initializer, check)
    )
      return false;
    const inputs = check.alternatives.arguments.get(parameter) ?? [];
    if (inputs.length === 0 && !this.#permitsOpenReceiver(check)) return false;
    if (
      inputs.length > TypeScriptStaticDispatch.#maxInputs ||
      !inputs.every(
        (input) =>
          input !== undefined &&
          !ts.isSpreadElement(input) &&
          this.#matchesInitializer(input, check),
      )
    )
      return false;
    check.evidence.add(parameter.type ?? parameter.name);
    return true;
  }

  #permitsOpenReceiver(check: ReceiverCheck): boolean {
    return (
      check.target.declarations?.some((declaration) =>
        check.alternatives.allocationMembers.has(declaration),
      ) !== true
    );
  }

  #matchesFactory(call: ts.CallExpression, check: ReceiverCheck): boolean {
    const origin = this.#factoryReturn(call, check.alternatives.writes);
    if (origin === undefined || check.checking.has(origin.symbol)) return false;
    check.checking.add(origin.symbol);
    try {
      return this.#matchesInitializer(origin.value, check);
    } finally {
      check.checking.delete(origin.symbol);
    }
  }

  #factoryReturn(
    call: ts.CallExpression,
    writes: ReadonlySet<ts.Symbol>,
  ): { readonly symbol: ts.Symbol; readonly value: ts.Expression } | undefined {
    const callee = TypeScriptFlowExpressions.unwrap(call.expression);
    if (!ts.isIdentifier(callee) || ts.isCallChain(call)) return undefined;
    const symbol = this.#receiverSymbol(callee);
    const declaration = symbol?.valueDeclaration;
    if (
      symbol === undefined ||
      declaration === undefined ||
      declaration.getSourceFile().isDeclarationFile ||
      writes.has(symbol)
    )
      return undefined;
    const factory = ts.isFunctionDeclaration(declaration)
      ? declaration
      : ts.isVariableDeclaration(declaration)
        ? declaration.initializer
        : undefined;
    if (
      factory === undefined ||
      !(
        ts.isFunctionDeclaration(factory) ||
        ts.isFunctionExpression(factory) ||
        ts.isArrowFunction(factory)
      ) ||
      this.#checker.getResolvedSignature(call)?.getDeclaration() !== factory
    )
      return undefined;
    const body = factory.body;
    if (body === undefined) return undefined;
    let returned: ts.Expression | undefined;
    if (ts.isBlock(body)) {
      const [statement] = body.statements;
      if (
        body.statements.length !== 1 ||
        statement === undefined ||
        !ts.isReturnStatement(statement)
      )
        return undefined;
      returned = statement.expression;
    } else returned = body;
    return returned === undefined ? undefined : { symbol, value: returned };
  }

  #receiverSymbol(value: ts.Expression): ts.Symbol | undefined {
    if (!ts.isIdentifier(value) && !ts.isPropertyAccessExpression(value)) return undefined;
    const symbol =
      ts.isIdentifier(value) &&
      ts.isShorthandPropertyAssignment(value.parent) &&
      value.parent.name === value
        ? this.#checker.getShorthandAssignmentValueSymbol(value.parent)
        : this.#checker.getSymbolAtLocation(
            ts.isPropertyAccessExpression(value) ? value.name : value,
          );
    return symbol === undefined ? undefined : this.#unaliased(symbol);
  }

  #sameDeclaration(member: ts.Symbol | undefined, target: ts.Symbol): boolean {
    return (
      member === target ||
      member?.declarations?.some(
        (declaration) => target.declarations?.includes(declaration) === true,
      ) === true
    );
  }

  #thisOwner(value: ts.Expression, check: ReceiverCheck): ts.ClassDeclaration | undefined {
    if (value.kind !== ts.SyntaxKind.ThisKeyword) return undefined;
    const holder = ts.findAncestor(
      value,
      (node) => ts.isFunctionLike(node) && !ts.isArrowFunction(node),
    );
    const owner = holder?.parent;
    if (
      owner === undefined ||
      !ts.isClassDeclaration(owner) ||
      !this.#classUses().hasPlainConstruction(owner)
    )
      return undefined;
    if (holder !== undefined && ts.isMethodDeclaration(holder)) {
      const inputs = check.alternatives.receiverInputs.get(holder) ?? [];
      if (inputs.length > TypeScriptStaticDispatch.#maxInputs) return undefined;
      for (const input of inputs) {
        if (input === undefined) return undefined;
        const origin = this.#constantOrigin(input);
        if (
          !ts.isNewExpression(origin) ||
          this.#constructionOwner(origin, check.alternatives.writes) !== owner
        )
          return undefined;
        check.evidence.add(input);
        check.evidence.add(origin);
      }
    }
    return owner;
  }

  #namespace(value: ts.Expression): boolean {
    const symbol = this.#receiverSymbol(value);
    const declaration = symbol?.valueDeclaration;
    if (
      symbol === undefined ||
      declaration === undefined ||
      this.#alternatives?.writes.has(symbol) === true ||
      !(ts.isSourceFile(declaration) || ts.isModuleDeclaration(declaration))
    )
      return false;
    return !ts.isPropertyAccessExpression(value) || this.#namespace(value.expression);
  }

  #classUses(): TypeScriptClassUses {
    return (this.#classes ??= new TypeScriptClassUses(this.#program));
  }

  #constructionOwner(
    value: ts.NewExpression,
    writes: ReadonlySet<ts.Symbol>,
  ): ts.ClassDeclaration | undefined {
    const callee = TypeScriptFlowExpressions.unwrap(value.expression);
    const symbol = this.#receiverSymbol(callee);
    const owner = symbol?.valueDeclaration;
    if (
      symbol === undefined ||
      owner === undefined ||
      !ts.isClassDeclaration(owner) ||
      owner.getSourceFile().isDeclarationFile ||
      writes.has(symbol) ||
      this.#checker.getTypeAtLocation(value).getSymbol() !== symbol ||
      (ts.isPropertyAccessExpression(callee) && !this.#namespace(callee.expression)) ||
      !this.#classUses().hasPlainConstruction(owner)
    )
      return undefined;
    return owner;
  }

  #exactAllocation(
    receiver: ts.Expression,
    target: ts.Symbol,
    writes: ReadonlySet<ts.Symbol>,
  ): boolean {
    const variable = this.#receiverSymbol(receiver)?.valueDeclaration;
    const value =
      variable !== undefined &&
      ts.isVariableDeclaration(variable) &&
      ts.isVariableDeclarationList(variable.parent) &&
      (variable.parent.flags & ts.NodeFlags.Const) !== 0
        ? variable.initializer
        : receiver;
    if (value === undefined || !ts.isNewExpression(value)) return false;
    const owner = this.#constructionOwner(value, writes);
    if (
      owner === undefined ||
      owner.members.some(ts.isConstructorDeclaration) ||
      !target.declarations?.some((declaration) => declaration.parent === owner)
    )
      return false;
    const classes = this.#classUses();
    return classes.preservesMethods(owner, undefined, true) && classes.preservesInstances(owner);
  }

  #indexAlternatives(): DispatchAlternatives {
    const writeIndex: WriteIndex = {
      bindings: new Set(),
      stored: new Map(),
      members: [],
      descriptors: [],
    };
    const overrides = new Set<ts.Symbol>();
    const initialized = new Map<ts.Symbol, FieldInput[]>();
    const fieldInputs = new Map<ts.Symbol, FieldInput>();
    const inputs: CallInputs = { arguments: new Map(), receivers: new Map() };
    const recordWrite = (expression: ts.Expression, value?: ts.Expression) =>
      this.#recordWrite(expression, writeIndex, value);
    const visit = (node: ts.Node): void => {
      if (ts.isTypeNode(node)) return;
      if (ts.isClassLike(node)) this.#recordOverrides(node, overrides);
      else if (ts.isCallExpression(node) || ts.isNewExpression(node))
        this.#recordCall(node, inputs, writeIndex);
      else if (ts.isPropertyAssignment(node)) this.#recordEscape(node.initializer, inputs);
      else if (ts.isShorthandPropertyAssignment(node)) this.#recordEscape(node.name, inputs);
      else if (ts.isPropertyDeclaration(node) && node.initializer !== undefined)
        this.#recordEscape(node.initializer, inputs);
      else if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
      ) {
        const target = TypeScriptRuntimeExpression.unwrap(node.left);
        if (
          node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target))
        )
          this.#recordEscape(node.right, inputs);
        const initialization = this.#readonlyInitialization(node);
        if (initialization === undefined)
          recordWrite(
            node.left,
            node.operatorToken.kind === ts.SyntaxKind.EqualsToken ? node.right : undefined,
          );
        else {
          this.#storeWrite(
            initialization.field,
            writeIndex,
            initialization.assignment.right,
            false,
          );
          const parameters = initialized.get(initialization.field) ?? [];
          parameters.push(initialization);
          initialized.set(initialization.field, parameters);
        }
      } else if (ts.isDeleteExpression(node)) recordWrite(node.expression);
      else if (ts.isForOfStatement(node) || ts.isForInStatement(node)) {
        if (!ts.isVariableDeclarationList(node.initializer)) recordWrite(node.initializer);
      } else if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
        if (
          node.operator === ts.SyntaxKind.PlusPlusToken ||
          node.operator === ts.SyntaxKind.MinusMinusToken
        )
          recordWrite(node.operand);
      }
      ts.forEachChild(node, visit);
    };
    for (const source of this.#program.getSourceFiles())
      if (!source.isDeclarationFile) visit(source);
    const writes = writeIndex.bindings;
    for (const [field, parameters] of initialized) {
      const [input] = parameters;
      const parameter =
        input === undefined ? undefined : this.#checker.getSymbolAtLocation(input.parameter.name);
      if (
        parameters.length !== 1 ||
        input === undefined ||
        parameter === undefined ||
        writes.has(parameter)
      )
        writes.add(field);
      else fieldInputs.set(field, input);
    }
    for (const { member, descriptor } of writeIndex.descriptors) {
      const origins =
        descriptor === undefined
          ? []
          : this.#literalMemberOrigins(descriptor, 'value', writeIndex, inputs.arguments);
      for (const origin of origins.length === 0 ? [undefined] : origins)
        this.#storeWrite(member, writeIndex, origin, false);
    }
    const allocationMembers = new Set<ts.Declaration>();
    const allocationWrites = this.#attributeMemberWrites(
      writeIndex,
      inputs.arguments,
      allocationMembers,
    );
    return {
      writes,
      allocationWrites,
      allocationMembers,
      overrides,
      fieldInputs,
      arguments: inputs.arguments,
      receiverInputs: inputs.receivers,
    };
  }

  #recordCall(
    call: ts.CallExpression | ts.NewExpression,
    inputs: CallInputs,
    writes: WriteIndex,
  ): void {
    const argumentsAtCall = call.arguments ?? [];
    for (const argument of argumentsAtCall) this.#recordEscape(argument, inputs);
    const declaration = this.#implementationSignature(call);
    if (declaration === undefined) return;
    if (declaration.getSourceFile().isDeclarationFile) {
      if (
        ts.isCallExpression(call) &&
        this.#program.isSourceFileDefaultLibrary(declaration.getSourceFile())
      )
        this.#recordLibraryCall(call, declaration, inputs, writes);
      return;
    }
    if (
      ts.isMethodDeclaration(declaration) &&
      ts.isIdentifier(TypeScriptRuntimeExpression.unwrap(call.expression))
    )
      this.#recordReceiver(declaration, undefined, inputs);
    this.#recordInputs(declaration, argumentsAtCall, inputs.arguments);
  }

  #recordEscape(value: ts.Expression, inputs: CallInputs): void {
    const callable = this.#functionValue(value);
    if (callable === undefined) return;
    this.#recordInputs(callable, [], inputs.arguments, true);
    if (ts.isMethodDeclaration(callable)) this.#recordReceiver(callable, undefined, inputs);
  }

  #recordReceiver(
    method: ts.MethodDeclaration,
    receiver: ts.Expression | undefined,
    inputs: CallInputs,
  ): void {
    const earlier = inputs.receivers.get(method) ?? [];
    if (earlier.length <= TypeScriptStaticDispatch.#maxInputs && !earlier.includes(receiver))
      earlier.push(receiver);
    inputs.receivers.set(method, earlier);
  }

  #recordInputs(
    declaration: ts.SignatureDeclaration,
    argumentsAtCall: readonly ts.Expression[],
    inputs: CallInputs['arguments'],
    unbound = false,
  ): void {
    const firstSpread = argumentsAtCall.findIndex(ts.isSpreadElement);
    const parameters = declaration.parameters.filter(
      ({ name }) => !ts.isIdentifier(name) || name.text !== 'this',
    );
    for (const [index, parameter] of parameters.entries()) {
      const earlier = inputs.get(parameter) ?? [];
      if (earlier.length > TypeScriptStaticDispatch.#maxInputs) continue;
      const written = argumentsAtCall[index];
      const supplied =
        firstSpread !== -1 && index >= firstSpread
          ? undefined
          : written !== undefined && !ts.isOmittedExpression(written)
            ? written
            : unbound
              ? undefined
              : parameter.initializer;
      if (!earlier.includes(supplied)) earlier.push(supplied);
      inputs.set(parameter, earlier);
    }
  }

  #recordLibraryCall(
    call: ts.CallExpression,
    declaration: ts.SignatureDeclaration,
    inputs: CallInputs,
    writes: WriteIndex,
  ): void {
    const method = declaration.name;
    if (method === undefined || !ts.isIdentifier(method)) return;
    const group = declaration.parent;
    if (ts.isInterfaceDeclaration(group)) {
      if (group.name.text === 'ObjectConstructor')
        this.#recordObjectWrites(call, method.text, writes);
      else if (
        (group.name.text === 'Function' || group.name.text === 'CallableFunction') &&
        (method.text === 'call' || method.text === 'apply' || method.text === 'bind')
      ) {
        const access = this.#constantOrigin(call.expression);
        if (
          !(ts.isPropertyAccessExpression(access) || ts.isElementAccessExpression(access)) ||
          this.#accessKey(access) !== method.text
        )
          return;
        const target = this.#functionValue(access.expression);
        if (target === undefined) return;
        const [thisArgument, ...argumentsAtCall] = call.arguments;
        const spread = thisArgument !== undefined && ts.isSpreadElement(thisArgument);
        if (ts.isMethodDeclaration(target))
          this.#recordReceiver(target, spread ? undefined : thisArgument, inputs);
        if (spread) {
          this.#recordInputs(target, [], inputs.arguments, true);
          return;
        }
        if (method.text === 'call' || method.text === 'bind')
          this.#recordInputs(target, argumentsAtCall, inputs.arguments, method.text === 'bind');
        else {
          const [args] = argumentsAtCall;
          const array = args === undefined ? undefined : TypeScriptRuntimeExpression.unwrap(args);
          if (array !== undefined && ts.isArrayLiteralExpression(array))
            this.#recordInputs(target, array.elements, inputs.arguments);
          else this.#recordInputs(target, [], inputs.arguments, true);
        }
      }
    } else if (
      ts.isModuleBlock(group) &&
      ts.isModuleDeclaration(group.parent) &&
      group.parent.name.text === 'Reflect'
    ) {
      const [receiver, key, value, explicitReceiver] = call.arguments;
      if (receiver === undefined) return;
      if (method.text === 'setPrototypeOf') this.#recordMemberWrite(writes, receiver, undefined);
      if (
        method.text === 'set' ||
        method.text === 'defineProperty' ||
        method.text === 'deleteProperty'
      ) {
        const name = this.#literalKey(key);
        const stored =
          method.text === 'set'
            ? value
            : method.text === 'defineProperty'
              ? { descriptor: value }
              : undefined;
        this.#recordMemberWrite(writes, receiver, name, stored);
        if (method.text === 'set' && explicitReceiver !== undefined)
          this.#recordMemberWrite(writes, explicitReceiver, name, value);
      }
    }
  }

  #functionValue(value: ts.Expression): ts.FunctionLikeDeclaration | undefined {
    const expression = TypeScriptRuntimeExpression.unwrap(value);
    const source =
      this.#aliasedFunction(expression) ??
      (ts.isArrowFunction(expression) || ts.isFunctionExpression(expression)
        ? expression
        : this.#receiverSymbol(expression)?.valueDeclaration);
    if (
      source === undefined ||
      !(
        ts.isFunctionDeclaration(source) ||
        ts.isMethodDeclaration(source) ||
        ts.isArrowFunction(source) ||
        ts.isFunctionExpression(source)
      )
    )
      return undefined;
    const declaration = this.#implementationDeclaration(source);
    return declaration !== undefined && 'body' in declaration && declaration.body !== undefined
      ? declaration
      : undefined;
  }

  #constantOrigin(expression: ts.Expression): ts.Expression {
    let node = TypeScriptRuntimeExpression.unwrap(expression);
    const seen = new Set<ts.Node>();
    while (ts.isIdentifier(node) && seen.size < TypeScriptStaticDispatch.#maxReceiverChecks) {
      const declaration = this.#receiverSymbol(node)?.valueDeclaration;
      if (
        declaration === undefined ||
        seen.has(declaration) ||
        !ts.isVariableDeclaration(declaration) ||
        !ts.isVariableDeclarationList(declaration.parent) ||
        (declaration.parent.flags & ts.NodeFlags.Const) === 0 ||
        declaration.initializer === undefined
      )
        break;
      seen.add(declaration);
      node = TypeScriptRuntimeExpression.unwrap(declaration.initializer);
    }
    return node;
  }

  #recordObjectWrites(call: ts.CallExpression, method: string, index: WriteIndex): void {
    const [receiver, ...sources] = call.arguments;
    if (receiver === undefined) return;
    if (method === 'setPrototypeOf') {
      this.#recordMemberWrite(index, receiver, undefined);
      return;
    }
    if (method === 'defineProperty') {
      this.#recordMemberWrite(index, receiver, this.#literalKey(sources[0]), {
        descriptor: sources[1],
      });
      return;
    }
    if (method !== 'assign' && method !== 'defineProperties') return;
    for (const source of sources) {
      const object = TypeScriptRuntimeExpression.unwrap(source);
      if (!ts.isObjectLiteralExpression(object)) {
        this.#recordMemberWrite(index, receiver, undefined);
        continue;
      }
      for (const property of object.properties) {
        const value = this.#propertyValue(property);
        this.#recordMemberWrite(
          index,
          receiver,
          this.#propertyKey(property),
          method === 'assign' ? value : { descriptor: value },
        );
      }
    }
  }

  #propertyKey(property: ts.ObjectLiteralElementLike): string | undefined {
    const key = property.name;
    return key !== undefined && ts.isIdentifier(key)
      ? key.text
      : this.#literalKey(
          key !== undefined && ts.isComputedPropertyName(key) ? key.expression : key,
        );
  }

  #propertyValue(property: ts.ObjectLiteralElementLike): ts.Expression | undefined {
    if (ts.isPropertyAssignment(property)) return property.initializer;
    return ts.isShorthandPropertyAssignment(property) ? property.name : undefined;
  }

  #literalKey(key: ts.Expression | undefined): string | undefined {
    if (key === undefined) return undefined;
    const node = TypeScriptRuntimeExpression.unwrap(key);
    return ts.isStringLiteralLike(node) || ts.isNumericLiteral(node) ? node.text : undefined;
  }

  #implementationSignature(
    call: ts.CallExpression | ts.NewExpression,
  ): ts.SignatureDeclaration | undefined {
    // The resolved signature of a typed alias can point at an annotation
    // or a different function named by `typeof`. Follow its value first.
    const signature =
      (ts.isCallExpression(call) ? this.#aliasedFunction(call.expression) : undefined) ??
      this.#checker.getResolvedSignature(call)?.getDeclaration();
    return this.#implementationDeclaration(signature);
  }

  #implementationDeclaration(
    signature: ts.SignatureDeclaration | undefined,
  ): ts.SignatureDeclaration | undefined {
    if (signature === undefined) return undefined;
    if (this.#program.isSourceFileDefaultLibrary(signature.getSourceFile())) return signature;
    if (ts.isConstructorDeclaration(signature)) {
      if (signature.body !== undefined) return signature;
      const bodies = signature.parent.members.filter(
        (member): member is ts.ConstructorDeclaration =>
          ts.isConstructorDeclaration(member) && member.body !== undefined,
      );
      return bodies.length === 1 ? bodies[0] : undefined;
    }
    if (!ts.isFunctionDeclaration(signature) && !ts.isMethodDeclaration(signature))
      return signature;
    if (signature.body !== undefined || signature.name === undefined) return signature;
    const symbol = this.#checker.getSymbolAtLocation(signature.name);
    const bodies = symbol?.declarations?.filter(
      (declaration): declaration is ts.FunctionDeclaration | ts.MethodDeclaration =>
        (ts.isFunctionDeclaration(declaration) || ts.isMethodDeclaration(declaration)) &&
        declaration.body !== undefined,
    );
    return bodies?.length === 1 ? bodies[0] : undefined;
  }

  #aliasedFunction(expression: ts.Expression): ts.FunctionLikeDeclaration | undefined {
    let declaration = this.#receiverSymbol(
      TypeScriptRuntimeExpression.unwrap(expression),
    )?.valueDeclaration;
    if (declaration === undefined || !ts.isVariableDeclaration(declaration)) return undefined;
    const seen = new Set<ts.Declaration>();
    do {
      if (seen.has(declaration) || declaration.initializer === undefined) return undefined;
      seen.add(declaration);
      const value = TypeScriptRuntimeExpression.unwrap(declaration.initializer);
      if (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) return value;
      declaration = this.#receiverSymbol(value)?.valueDeclaration;
      if (declaration === undefined) return undefined;
      if (ts.isFunctionDeclaration(declaration) || ts.isMethodDeclaration(declaration))
        return declaration;
    } while (ts.isVariableDeclaration(declaration));
    return undefined;
  }

  #readonlyInitialization(
    assignment: ts.BinaryExpression,
  ): (FieldInput & { readonly field: ts.Symbol }) | undefined {
    const { left, right, parent } = assignment;
    if (
      assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isPropertyAccessExpression(left) ||
      left.expression.kind !== ts.SyntaxKind.ThisKeyword ||
      !ts.isPrivateIdentifier(left.name) ||
      !ts.isIdentifier(right) ||
      !ts.isExpressionStatement(parent) ||
      !ts.isBlock(parent.parent) ||
      !ts.isConstructorDeclaration(parent.parent.parent)
    )
      return undefined;
    const constructor = parent.parent.parent;
    const field = this.#checker.getSymbolAtLocation(left.name);
    const parameter = this.#checker.getSymbolAtLocation(right);
    const property = field?.valueDeclaration;
    const input = parameter?.valueDeclaration;
    if (
      field === undefined ||
      parameter === undefined ||
      property === undefined ||
      !ts.isPropertyDeclaration(property) ||
      property.parent !== constructor.parent ||
      property.initializer !== undefined ||
      !ts.getModifiers(property)?.some(({ kind }) => kind === ts.SyntaxKind.ReadonlyKeyword) ||
      input === undefined ||
      !ts.isParameter(input) ||
      input.parent !== constructor ||
      input.initializer !== undefined ||
      input.questionToken !== undefined ||
      input.dotDotDotToken !== undefined
    )
      return undefined;
    const type = this.#checker.getTypeAtLocation(property.name);
    const supplied = this.#checker.getTypeAtLocation(input.name);
    return type.getSymbol() !== undefined && type.getSymbol() === supplied.getSymbol()
      ? { field, parameter: input, assignment }
      : undefined;
  }

  #recordOverrides(owner: ts.ClassLikeDeclaration, overrides: Set<ts.Symbol>): void {
    const [base] =
      owner.heritageClauses?.find(({ token }) => token === ts.SyntaxKind.ExtendsKeyword)?.types ??
      [];
    if (base === undefined) return;
    const constructor = this.#checker.getTypeAtLocation(base.expression);
    const symbol = constructor.getSymbol();
    if (symbol === undefined) return;
    const instance = this.#checker.getDeclaredTypeOfSymbol(symbol);
    for (const member of owner.members) {
      const { name } = member;
      if (name === undefined || (!ts.isIdentifier(name) && !ts.isStringLiteralLike(name))) continue;
      const types = new Set<ts.Type>([
        ts.canHaveModifiers(member) &&
        ts.getModifiers(member)?.some(({ kind }) => kind === ts.SyntaxKind.StaticKeyword)
          ? constructor
          : instance,
      ]);
      for (const type of types) {
        const inherited = this.#checker.getPropertyOfType(type, name.text);
        if (inherited !== undefined) overrides.add(this.#unaliased(inherited));
        if (type.isClassOrInterface())
          for (const ancestor of this.#checker.getBaseTypes(type)) types.add(ancestor);
      }
    }
  }

  #recordWrite(expression: ts.Expression, index: WriteIndex, value?: ts.Expression): void {
    const target = TypeScriptRuntimeExpression.unwrap(expression);
    if (ts.isArrayLiteralExpression(target)) {
      for (const member of target.elements) this.#recordWrite(member, index);
    } else if (ts.isObjectLiteralExpression(target)) {
      for (const member of target.properties) {
        if (ts.isPropertyAssignment(member)) this.#recordWrite(member.initializer, index);
        else if (ts.isShorthandPropertyAssignment(member)) {
          const binding = this.#checker.getShorthandAssignmentValueSymbol(member);
          if (binding !== undefined)
            this.#storeWrite(this.#unaliased(binding), index, undefined, true);
        } else if (ts.isSpreadAssignment(member)) this.#recordWrite(member.expression, index);
      }
    } else if (ts.isSpreadElement(target)) {
      this.#recordWrite(target.expression, index, value);
    } else if (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)) {
      this.#recordMemberWrite(
        index,
        target.expression,
        ts.isPropertyAccessExpression(target)
          ? target.name.text
          : this.#literalKey(target.argumentExpression),
        value,
        this.#receiverSymbol(target),
      );
    } else {
      const binding = this.#receiverSymbol(target);
      if (binding !== undefined) this.#storeWrite(binding, index, value, true);
    }
  }

  #recordMemberWrite(
    index: WriteIndex,
    receiver: ts.Expression,
    name: string | undefined,
    value?: ts.Expression | DescriptorValue,
    symbol?: ts.Symbol,
  ): void {
    const member =
      symbol ??
      (name === undefined
        ? undefined
        : this.#checker.getPropertyOfType(this.#checker.getTypeAtLocation(receiver), name));
    if (member !== undefined) {
      const selected = this.#unaliased(member);
      if (value !== undefined && 'descriptor' in value)
        index.descriptors.push({ member: selected, descriptor: value.descriptor });
      else this.#storeWrite(selected, index, value, false);
    }
    index.members.push({ receiver, name, member });
  }

  #storeWrite(
    symbol: ts.Symbol,
    index: WriteIndex,
    value: ts.Expression | undefined,
    changesBinding: boolean,
  ): void {
    if (changesBinding) index.bindings.add(symbol);
    const values = index.stored.get(symbol) ?? [];
    values.push(value);
    index.stored.set(symbol, values);
  }

  #attributeMemberWrites(
    index: WriteIndex,
    inputs: DispatchAlternatives['arguments'],
    allocationMembers: Set<ts.Declaration>,
  ): ReadonlyMap<ts.NewExpression, ReadonlySet<string | undefined>> {
    const affected = new Map<ts.NewExpression, Set<string | undefined>>();
    for (const { receiver, name, member } of index.members) {
      const candidates = new Set<ts.Symbol>();
      if (member !== undefined) candidates.add(this.#unaliased(member));
      const visited = new Set<ts.Expression>();
      const pending: (ts.Expression | undefined)[] = [receiver];
      let open = false;
      let found = false;
      for (const value of pending) {
        if (value === undefined) {
          open = true;
          continue;
        }
        const node = TypeScriptFlowExpressions.unwrap(value);
        if (visited.has(node)) continue;
        visited.add(node);
        const type = this.#checker.getTypeAtLocation(node);
        for (const owner of type.isUnionOrIntersection() ? type.types : [type]) {
          const properties =
            name === undefined
              ? owner.getProperties()
              : [this.#checker.getPropertyOfType(owner, name)];
          for (const property of properties)
            if (property !== undefined) candidates.add(this.#unaliased(property));
        }
        if (
          ts.isNewExpression(node) &&
          this.#constructionOwner(node, index.bindings) !== undefined
        ) {
          const names = affected.get(node) ?? new Set<string | undefined>();
          names.add(name);
          affected.set(node, names);
          const members =
            name === undefined
              ? type.getProperties()
              : [this.#checker.getPropertyOfType(type, name)];
          for (const property of members)
            for (const declaration of property?.declarations ?? [])
              allocationMembers.add(declaration);
          found = true;
        } else if (ts.isConditionalExpression(node)) pending.push(node.whenTrue, node.whenFalse);
        else if (
          ts.isAsExpression(node) ||
          ts.isTypeAssertionExpression(node) ||
          ts.isSatisfiesExpression(node) ||
          ts.isNonNullExpression(node)
        )
          pending.push(node.expression);
        else {
          const values = this.#storedOrigins(node, index, inputs);
          if (values.length === 0) open = true;
          else pending.push(...values);
        }
      }
      // Open receiver origins (including prototypes) can affect every compatible use of the member.
      if (open || !found) for (const candidate of candidates) index.bindings.add(candidate);
    }
    return affected;
  }

  #storedOrigins(
    node: ts.Expression,
    index: WriteIndex,
    inputs: DispatchAlternatives['arguments'],
  ): readonly (ts.Expression | undefined)[] {
    const direct = this.#valueOrigins(node, index, inputs);
    const key = this.#accessKey(node);
    if (
      key !== undefined &&
      (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
    )
      return [...direct, ...this.#literalMemberOrigins(node.expression, key, index, inputs)];
    const binding = this.#receiverSymbol(node)?.valueDeclaration;
    if (
      binding === undefined ||
      !ts.isBindingElement(binding) ||
      binding.dotDotDotToken !== undefined ||
      !ts.isObjectBindingPattern(binding.parent) ||
      !ts.isVariableDeclaration(binding.parent.parent) ||
      binding.parent.parent.initializer === undefined
    )
      return direct;
    const name = binding.propertyName ?? binding.name;
    const named = ts.isIdentifier(name)
      ? name.text
      : this.#literalKey(
          ts.isComputedPropertyName(name)
            ? name.expression
            : ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)
              ? name
              : undefined,
        );
    return named === undefined
      ? direct
      : [
          ...direct,
          ...this.#literalMemberOrigins(binding.parent.parent.initializer, named, index, inputs),
          ...(binding.initializer === undefined ? [] : [binding.initializer]),
        ];
  }

  #accessKey(node: ts.Expression): string | undefined {
    if (ts.isPropertyAccessExpression(node)) return node.name.text;
    return ts.isElementAccessExpression(node)
      ? this.#literalKey(node.argumentExpression)
      : undefined;
  }

  #literalMemberOrigins(
    receiver: ts.Expression,
    key: string,
    index: WriteIndex,
    inputs: DispatchAlternatives['arguments'],
  ): readonly (ts.Expression | undefined)[] {
    type Access = { readonly value: ts.Expression | undefined; readonly path: readonly string[] };
    const pending: Access[] = [{ value: receiver, path: [key] }];
    const visited = new Map<ts.Expression, Set<string>>();
    const origins = new Set<ts.Expression | undefined>();
    let remaining = TypeScriptStaticDispatch.#maxReceiverChecks;
    let found = false;
    for (const { value, path } of pending) {
      if (remaining <= 0) {
        origins.add(undefined);
        break;
      }
      remaining -= 1;
      if (value === undefined || path.length === 0) {
        origins.add(value);
        continue;
      }
      const node = TypeScriptRuntimeExpression.unwrap(value);
      const identifier = JSON.stringify(path);
      const paths = visited.get(node) ?? new Set<string>();
      if (paths.has(identifier)) continue;
      paths.add(identifier);
      visited.set(node, paths);
      if (ts.isObjectLiteralExpression(node)) {
        found = true;
        const [name, ...tail] = path;
        let matched = false;
        for (const member of [...node.properties].reverse()) {
          if (ts.isSpreadAssignment(member)) {
            pending.push({ value: member.expression, path });
            matched = true;
            continue;
          }
          const memberKey = this.#propertyKey(member);
          if (memberKey === undefined) {
            origins.add(undefined);
            continue;
          }
          if (memberKey !== name) continue;
          pending.push({ value: this.#propertyValue(member), path: tail });
          matched = true;
          break;
        }
        if (!matched) origins.add(undefined);
        continue;
      }
      if (ts.isConditionalExpression(node)) {
        pending.push({ value: node.whenTrue, path }, { value: node.whenFalse, path });
        continue;
      }
      const memberKey = this.#accessKey(node);
      if (
        memberKey !== undefined &&
        (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
      ) {
        pending.push({ value: node.expression, path: [memberKey, ...path] });
      }
      const written = this.#valueOrigins(node, index, inputs);
      if (written.length === 0 && memberKey === undefined) origins.add(undefined);
      for (const origin of written) pending.push({ value: origin, path });
    }
    return found ? [...origins] : [];
  }

  #valueOrigins(
    node: ts.Expression,
    index: WriteIndex,
    inputs: DispatchAlternatives['arguments'],
  ): readonly (ts.Expression | undefined)[] {
    if (ts.isCallExpression(node)) {
      const returned = this.#factoryReturn(node, index.bindings);
      return returned === undefined ? [] : [returned.value];
    }
    const symbol = this.#receiverSymbol(node);
    if (symbol === undefined) return [];
    const values = [...(index.stored.get(symbol) ?? [])];
    const declaration = symbol.valueDeclaration;
    if (
      declaration !== undefined &&
      (ts.isVariableDeclaration(declaration) || ts.isPropertyDeclaration(declaration)) &&
      declaration.initializer !== undefined
    )
      values.push(declaration.initializer);
    const parameter =
      declaration !== undefined && ts.isParameter(declaration) ? declaration : undefined;
    if (parameter !== undefined) {
      const argumentsAtCalls = inputs.get(parameter) ?? [];
      if (
        argumentsAtCalls.length === 0 ||
        argumentsAtCalls.length > TypeScriptStaticDispatch.#maxInputs
      )
        values.push(undefined);
      else values.push(...argumentsAtCalls);
      if (parameter.initializer !== undefined) values.push(parameter.initializer);
    }
    return values;
  }

  #unaliased(symbol: ts.Symbol): ts.Symbol {
    return (symbol.flags & ts.SymbolFlags.Alias) === 0
      ? symbol
      : this.#checker.getAliasedSymbol(symbol);
  }
}
