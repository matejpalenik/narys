import ts from 'typescript';
import { TypeScriptExpressionValue } from '../../application/typescript-expression-value';
import { TypeScriptRuntimeExpression } from '../../application/typescript-runtime-expression';
import { TypeScriptAllocationUses } from './typescript-allocation-uses';
import { TypeScriptClassUses } from './typescript-class-uses';
import { TypeScriptStoredValues } from './typescript-stored-values';
import { TypeScriptValueReferences, type DeclarationIdentity } from './typescript-value-references';

interface DispatchAlternatives {
  readonly writes: ReadonlySet<DeclarationIdentity>;
  readonly allocationWrites: ReadonlyMap<ts.NewExpression, ReadonlySet<string | undefined>>;
  readonly allocationMembers: ReadonlySet<ts.Declaration>;
  readonly openWrites: ReadonlyMap<string | undefined, ReadonlySet<ts.Type>>;
  readonly overrides: ReadonlySet<DeclarationIdentity>;
  readonly fieldInputs: ReadonlyMap<DeclarationIdentity, FieldInput>;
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
  readonly receiverPath?: readonly string[];
  readonly name: string | undefined;
  readonly member: ts.Symbol | undefined;
  readonly value: ts.Expression | DescriptorValue | undefined;
}

interface DescriptorValue {
  readonly descriptor: ts.Expression | undefined;
}

interface WriteIndex {
  readonly bindings: Set<DeclarationIdentity>;
  readonly returnedReceivers: Map<ts.CallExpression, ts.Expression>;
  readonly stored: Map<DeclarationIdentity, (ts.Expression | undefined)[]>;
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
  readonly checking: Set<DeclarationIdentity>;
  readonly evidence: Set<ts.Node>;
  remaining: number;
}

/** Rejects known alternatives before the compiler's selected signature can stand for a call target. */
export class TypeScriptStaticDispatch {
  static readonly #objectMutators = new Set([
    'assign',
    'defineProperty',
    'defineProperties',
    'setPrototypeOf',
  ]);
  static readonly #maxInputs = 16;
  static readonly #maxReceiverChecks = 64;
  static readonly #maxStoragePasses = 4;
  readonly #program: ts.Program;
  readonly #checker: ts.TypeChecker;
  readonly #references: TypeScriptValueReferences;
  readonly #allocationUses: TypeScriptAllocationUses;
  #classes: TypeScriptClassUses | undefined;
  #alternatives: DispatchAlternatives | undefined;

  public constructor(program: ts.Program) {
    this.#program = program;
    this.#checker = program.getTypeChecker();
    this.#references = new TypeScriptValueReferences(this.#checker);
    this.#allocationUses = new TypeScriptAllocationUses(this.#references);
  }

  /** Returns the source evidence for entering this implementation, or withholds confirmation. */
  public evidence(
    call: ts.CallExpression | ts.NewExpression,
    target: ts.Symbol,
    declaration: ts.SignatureDeclaration,
  ): readonly ts.Node[] | undefined {
    const alternatives = (this.#alternatives ??= this.#indexAlternatives());
    if (alternatives.writes.has(this.#references.identity(target))) return undefined;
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
    const receiver = TypeScriptRuntimeExpression.unwrap(expression.expression);
    if (
      alternatives.overrides.has(this.#references.identity(target)) &&
      !this.#exactAllocation(receiver, target, alternatives)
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
    if (ts.isConditionalExpression(node)) {
      const truth = TypeScriptExpressionValue.of(node.condition).truth;
      return (
        (truth === false || this.#matchesReceiver(node.whenTrue, check)) &&
        (truth === true || this.#matchesReceiver(node.whenFalse, check))
      );
    }
    const type = this.#checker.getTypeAtLocation(node);
    if (
      type.isUnionOrIntersection() ||
      (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0 ||
      !this.#references.sameDeclaration(
        this.#checker.getPropertyOfType(type, check.name),
        check.target,
      )
    )
      return false;
    if (node.kind === ts.SyntaxKind.ThisKeyword)
      return this.#thisOwner(node, check) !== undefined && this.#permitsOpenReceiver(type, check);
    if ((type.flags & ts.TypeFlags.TypeParameter) !== 0) return false;
    if (ts.isNewExpression(node)) {
      const written = check.alternatives.allocationWrites.get(node);
      if (
        written?.has(check.name) === true ||
        written?.has(undefined) === true ||
        (this.#mayReachOpenWrite(type, check.alternatives.openWrites, check.name) &&
          !this.#localAllocation(node, check.alternatives)) ||
        this.#constructionOwner(node, check.alternatives.writes) === undefined
      )
        return false;
      check.evidence.add(node);
      return true;
    }
    if (ts.isCallExpression(node)) return this.#matchesFactory(node, check);
    const symbol = this.#references.symbol(node);
    const declaration = symbol?.valueDeclaration;
    if (
      symbol === undefined ||
      declaration === undefined ||
      declaration.getSourceFile().isDeclarationFile ||
      check.alternatives.writes.has(this.#references.identity(symbol)) ||
      check.checking.has(this.#references.identity(symbol))
    )
      return false;
    check.checking.add(this.#references.identity(symbol));
    try {
      return this.#matchesDeclaration(node, symbol, declaration, check);
    } finally {
      check.checking.delete(this.#references.identity(symbol));
    }
  }

  #matchesDeclaration(
    node: ts.Expression,
    symbol: ts.Symbol,
    declaration: ts.Declaration,
    check: ReceiverCheck,
  ): boolean {
    const qualifier = ts.isPropertyAccessExpression(node)
      ? TypeScriptRuntimeExpression.unwrap(node.expression)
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
    const field = check.alternatives.fieldInputs.get(this.#references.identity(symbol));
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
    const type = this.#checker.getTypeAtLocation(parameter.name);
    const owner = type.getSymbol()?.valueDeclaration;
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
    if (inputs.length === 0 && !this.#permitsOpenReceiver(type, check)) return false;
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

  #permitsOpenReceiver(type: ts.Type, check: ReceiverCheck): boolean {
    return (
      check.target.declarations?.some((declaration) =>
        check.alternatives.allocationMembers.has(declaration),
      ) !== true && !this.#mayReachOpenWrite(type, check.alternatives.openWrites, check.name)
    );
  }

  #matchesFactory(call: ts.CallExpression, check: ReceiverCheck): boolean {
    const origin = this.#factoryReturn(call, check.alternatives.writes);
    if (origin === undefined || check.checking.has(origin.identity)) return false;
    check.checking.add(origin.identity);
    try {
      return this.#matchesInitializer(origin.value, check);
    } finally {
      check.checking.delete(origin.identity);
    }
  }

  #factoryReturn(
    call: ts.CallExpression,
    writes: ReadonlySet<DeclarationIdentity>,
  ): { readonly identity: DeclarationIdentity; readonly value: ts.Expression } | undefined {
    const callee = TypeScriptRuntimeExpression.unwrap(call.expression);
    if (!ts.isIdentifier(callee) || ts.isCallChain(call)) return undefined;
    const symbol = this.#references.symbol(callee);
    const declaration = symbol?.valueDeclaration;
    if (
      symbol === undefined ||
      declaration === undefined ||
      declaration.getSourceFile().isDeclarationFile ||
      writes.has(this.#references.identity(symbol))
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
    return returned === undefined
      ? undefined
      : { identity: this.#references.identity(symbol), value: returned };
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
        const origin = this.#references.constantOrigin(input);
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
    const symbol = this.#references.symbol(value);
    const declaration = symbol?.valueDeclaration;
    if (
      symbol === undefined ||
      declaration === undefined ||
      this.#alternatives?.writes.has(this.#references.identity(symbol)) === true ||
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
    writes: ReadonlySet<DeclarationIdentity>,
  ): ts.ClassDeclaration | undefined {
    const callee = TypeScriptRuntimeExpression.unwrap(value.expression);
    const symbol = this.#references.symbol(callee);
    const owner = symbol?.valueDeclaration;
    if (
      symbol === undefined ||
      owner === undefined ||
      !ts.isClassDeclaration(owner) ||
      owner.getSourceFile().isDeclarationFile ||
      writes.has(this.#references.identity(symbol)) ||
      !this.#references.sameDeclaration(
        this.#checker.getTypeAtLocation(value).getSymbol(),
        symbol,
      ) ||
      (ts.isPropertyAccessExpression(callee) && !this.#namespace(callee.expression)) ||
      !this.#classUses().hasPlainConstruction(owner)
    )
      return undefined;
    return owner;
  }

  #exactAllocation(
    receiver: ts.Expression,
    target: ts.Symbol,
    alternatives: DispatchAlternatives,
  ): boolean {
    const value = this.#references.constantOrigin(receiver);
    if (!ts.isNewExpression(value)) return false;
    const owner = this.#constructionOwner(value, alternatives.writes);
    if (
      owner === undefined ||
      owner.members.some(ts.isConstructorDeclaration) ||
      !target.declarations?.some((declaration) => declaration.parent === owner)
    )
      return false;
    const classes = this.#classUses();
    return (
      classes.preservesMethods(owner, undefined, true) &&
      (classes.preservesInstances(owner) ||
        classes.everyAllocation(owner, (allocation) =>
          this.#localAllocation(allocation, alternatives),
        ))
    );
  }

  #localAllocation(allocation: ts.NewExpression, alternatives: DispatchAlternatives): boolean {
    const names = alternatives.allocationWrites.get(allocation);
    return this.#allocationUses.isLocal(
      allocation,
      (member, key) =>
        !alternatives.writes.has(this.#references.identity(member)) &&
        names?.has(key) !== true &&
        names?.has(undefined) !== true,
    );
  }

  #indexAlternatives(): DispatchAlternatives {
    const writeIndex: WriteIndex = {
      bindings: new Set(),
      returnedReceivers: new Map(),
      stored: new Map(),
      members: [],
      descriptors: [],
    };
    const overrides = new Set<DeclarationIdentity>();
    const initialized = new Map<DeclarationIdentity, FieldInput[]>();
    const fieldInputs = new Map<DeclarationIdentity, FieldInput>();
    const inputs: CallInputs = { arguments: new Map(), receivers: new Map() };
    const recordWrite = (expression: ts.Expression, value?: ts.Expression) =>
      this.#recordWrite(expression, writeIndex, value);
    const visit = (node: ts.Node): void => {
      if (ts.isTypeNode(node)) return;
      if (ts.isClassLike(node)) this.#recordOverrides(node, overrides);
      else if (ts.isCallExpression(node) || ts.isNewExpression(node))
        this.#recordCall(node, inputs, writeIndex);
      else if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
      ) {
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
          const field = this.#references.identity(initialization.field);
          const parameters = initialized.get(field) ?? [];
          parameters.push(initialization);
          initialized.set(field, parameters);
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
      this.#recordCallableUse(node, inputs);
    };
    for (const source of this.#program.getSourceFiles()) {
      if (source.isDeclarationFile) continue;
      const pending: ts.Node[] = [source];
      while (pending.length > 0) {
        const node = pending.pop();
        if (node === undefined || ts.isTypeNode(node)) continue;
        visit(node);
        const children: ts.Node[] = [];
        node.forEachChild((child) => {
          children.push(child);
        });
        for (const child of children.reverse()) pending.push(child);
      }
    }
    const writes = writeIndex.bindings;
    for (const [field, parameters] of initialized) {
      const [input] = parameters;
      const parameter =
        input === undefined ? undefined : this.#checker.getSymbolAtLocation(input.parameter.name);
      if (
        parameters.length !== 1 ||
        input === undefined ||
        parameter === undefined ||
        writes.has(this.#references.identity(parameter))
      )
        writes.add(field);
      else fieldInputs.set(field, input);
    }
    const storage = new TypeScriptStoredValues(
      this.#references,
      (node) => this.#valueOrigins(node, writeIndex, inputs.arguments),
      (literal) => this.#allocationUses.isTrackedStorage(literal),
    );
    this.#recordStorageWrites(storage, writeIndex);
    const effects = this.#attributeMemberWrites(writeIndex, storage);
    return {
      writes,
      ...effects,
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

  #recordCallableUse(node: ts.Node, inputs: CallInputs): void {
    if (
      !ts.isIdentifier(node) &&
      !ts.isPropertyAccessExpression(node) &&
      !ts.isElementAccessExpression(node) &&
      !ts.isArrowFunction(node) &&
      !ts.isFunctionExpression(node)
    )
      return;
    if (!TypeScriptValueReferences.isValueUse(node)) return;
    const value = TypeScriptValueReferences.wrappedUse(node);
    const use = value.parent;
    if (
      ts.isVariableDeclaration(use) &&
      use.initializer === value &&
      ts.isIdentifier(use.name) &&
      ts.isVariableDeclarationList(use.parent) &&
      (use.parent.flags & ts.NodeFlags.Const) !== 0
    )
      return;
    if (
      ts.isBinaryExpression(use) &&
      use.left === value &&
      use.operatorToken.kind === ts.SyntaxKind.EqualsToken
    )
      return;
    const callable = this.#functionValue(node);
    if (callable === undefined) return;
    if (
      (ts.isCallExpression(use) || ts.isNewExpression(use)) &&
      use.expression === value &&
      this.#implementationSignature(use) === callable
    )
      return;
    if (
      (ts.isPropertyAccessExpression(use) || ts.isElementAccessExpression(use)) &&
      use.expression === value &&
      ts.isCallExpression(use.parent) &&
      this.#nativeFunctionAccess(use.parent) === use
    )
      return;
    // Any other value use can hide a later call. Its inputs are unconfirmed.
    this.#recordInputs(callable, [], inputs.arguments, true);
    if (ts.isMethodDeclaration(callable)) this.#recordReceiver(callable, undefined, inputs);
  }

  #nativeFunctionAccess(
    call: ts.CallExpression,
  ): ts.PropertyAccessExpression | ts.ElementAccessExpression | undefined {
    const signature = this.#checker.getResolvedSignature(call)?.getDeclaration();
    if (
      signature === undefined ||
      !ts.isInterfaceDeclaration(signature.parent) ||
      !this.#program.isSourceFileDefaultLibrary(signature.getSourceFile()) ||
      !['Function', 'CallableFunction'].includes(signature.parent.name.text)
    )
      return undefined;
    const name = signature.name;
    const access = this.#references.constantOrigin(call.expression);
    if (
      name !== undefined &&
      ts.isIdentifier(name) &&
      ['call', 'apply', 'bind'].includes(name.text) &&
      (ts.isPropertyAccessExpression(access) || ts.isElementAccessExpression(access)) &&
      this.#references.accessKey(access) === name.text
    )
      return access;
    return undefined;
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
        this.#recordObjectWrites(call, method.text, call.arguments, writes);
      else if (
        (group.name.text === 'Function' || group.name.text === 'CallableFunction') &&
        (method.text === 'call' || method.text === 'apply' || method.text === 'bind')
      ) {
        const access = this.#nativeFunctionAccess(call);
        if (access === undefined) return;
        const [thisArgument, ...argumentsAtCall] = call.arguments;
        const target = this.#functionValue(access.expression);
        if (target === undefined) {
          if (method.text !== 'bind')
            this.#recordIndirectObjectWrites(
              call,
              access.expression,
              method.text,
              argumentsAtCall,
              writes,
            );
          return;
        }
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
      if (method.text === 'apply')
        this.#recordIndirectObjectWrites(call, receiver, 'apply', call.arguments.slice(2), writes);
      if (method.text === 'setPrototypeOf') this.#recordMemberWrite(writes, receiver, undefined);
      if (
        method.text === 'set' ||
        method.text === 'defineProperty' ||
        method.text === 'deleteProperty'
      ) {
        this.#allocationUses.trackStorageUse(receiver);
        if (method.text === 'defineProperty' && value !== undefined)
          this.#allocationUses.trackStorageUse(value);
        const name = this.#references.key(key);
        const stored =
          method.text === 'set'
            ? value
            : method.text === 'defineProperty'
              ? { descriptor: value }
              : undefined;
        this.#recordMemberWrite(writes, receiver, name, stored);
        if (method.text === 'set' && explicitReceiver !== undefined) {
          this.#allocationUses.trackStorageUse(explicitReceiver);
          this.#recordMemberWrite(writes, explicitReceiver, name, value);
        }
      }
    }
  }

  #functionValue(value: ts.Expression): ts.FunctionLikeDeclaration | undefined {
    const expression = TypeScriptRuntimeExpression.unwrap(value);
    const source =
      this.#aliasedFunction(expression) ??
      (ts.isArrowFunction(expression) || ts.isFunctionExpression(expression)
        ? expression
        : this.#references.symbol(expression)?.valueDeclaration);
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

  #recordIndirectObjectWrites(
    call: ts.CallExpression,
    target: ts.Expression,
    mode: 'call' | 'apply',
    args: readonly ts.Expression[],
    index: WriteIndex,
  ): void {
    const type = this.#checker.getTypeAtLocation(this.#references.constantOrigin(target));
    const declaration = type.getCallSignatures()[0]?.getDeclaration();
    if (
      declaration === undefined ||
      !this.#program.isSourceFileDefaultLibrary(declaration.getSourceFile()) ||
      !ts.isInterfaceDeclaration(declaration.parent) ||
      declaration.parent.name.text !== 'ObjectConstructor' ||
      declaration.name === undefined ||
      !ts.isIdentifier(declaration.name)
    )
      return;
    const method = declaration.name.text;
    if (mode === 'call') {
      this.#recordObjectWrites(call, method, args, index);
      return;
    }
    const [list] = args;
    if (list === undefined) return;
    const array = TypeScriptRuntimeExpression.unwrap(list);
    if (ts.isArrayLiteralExpression(array))
      this.#recordObjectWrites(call, method, array.elements, index);
    else if (TypeScriptStaticDispatch.#objectMutators.has(method))
      this.#recordArgumentListWrite(list, index);
  }

  #recordArgumentListWrite(list: ts.Expression, index: WriteIndex): void {
    // A stored argument list can change before apply. Follow all values of slot zero.
    this.#allocationUses.trackStorageUse(list);
    index.members.push({
      receiver: list,
      receiverPath: ['0'],
      name: undefined,
      member: undefined,
      value: undefined,
    });
  }

  #recordObjectWrites(
    call: ts.CallExpression,
    method: string,
    args: readonly ts.Expression[],
    index: WriteIndex,
  ): void {
    const [receiver, ...sources] = args;
    if (receiver === undefined) return;
    if (!TypeScriptStaticDispatch.#objectMutators.has(method)) return;
    if (ts.isSpreadElement(receiver)) {
      this.#recordArgumentListWrite(receiver.expression, index);
      return;
    }
    index.returnedReceivers.set(call, receiver);
    if (method === 'setPrototypeOf') {
      this.#recordMemberWrite(index, receiver, undefined);
      return;
    }
    if (method === 'defineProperty') {
      this.#allocationUses.trackStorageUse(receiver, call);
      const descriptor = sources[1];
      if (descriptor !== undefined) this.#allocationUses.trackStorageUse(descriptor);
      this.#recordMemberWrite(index, receiver, this.#references.key(sources[0]), {
        descriptor,
      });
      return;
    }
    this.#allocationUses.trackStorageUse(receiver, call);
    for (const source of sources) {
      this.#allocationUses.trackStorageUse(source);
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
          this.#references.propertyKey(property.name),
          method === 'assign' ? value : { descriptor: value },
        );
      }
    }
  }

  #propertyValue(property: ts.ObjectLiteralElementLike): ts.Expression | undefined {
    if (ts.isPropertyAssignment(property)) return property.initializer;
    return ts.isShorthandPropertyAssignment(property) ? property.name : undefined;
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
    let declaration = this.#references.symbol(
      TypeScriptRuntimeExpression.unwrap(expression),
    )?.valueDeclaration;
    if (declaration === undefined || !ts.isVariableDeclaration(declaration)) return undefined;
    const seen = new Set<ts.Declaration>();
    do {
      if (seen.has(declaration) || declaration.initializer === undefined) return undefined;
      seen.add(declaration);
      const value = TypeScriptRuntimeExpression.unwrap(declaration.initializer);
      if (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) return value;
      declaration = this.#references.symbol(value)?.valueDeclaration;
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

  #recordOverrides(owner: ts.ClassLikeDeclaration, overrides: Set<DeclarationIdentity>): void {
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
      if (name === undefined || ts.isPrivateIdentifier(name)) continue;
      const key = this.#references.propertyKey(name);
      const types = new Set<ts.Type>([
        ts.canHaveModifiers(member) &&
        ts.getModifiers(member)?.some(({ kind }) => kind === ts.SyntaxKind.StaticKeyword)
          ? constructor
          : instance,
      ]);
      for (const type of types) {
        const inherited =
          key === undefined ? type.getProperties() : [this.#checker.getPropertyOfType(type, key)];
        for (const property of inherited)
          if (property !== undefined) overrides.add(this.#references.identity(property));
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
          if (binding !== undefined) this.#storeWrite(binding, index, undefined, true);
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
          : this.#references.key(target.argumentExpression),
        value,
        this.#references.symbol(target),
      );
    } else {
      const binding = this.#references.symbol(target);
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
    if (name === '__proto__') name = undefined;
    const member =
      symbol ??
      (name === undefined
        ? undefined
        : this.#checker.getPropertyOfType(this.#checker.getTypeAtLocation(receiver), name));
    if (member !== undefined) {
      const selected = member;
      if (value !== undefined && 'descriptor' in value)
        index.descriptors.push({ member: selected, descriptor: value.descriptor });
      else this.#storeWrite(selected, index, value, false);
    }
    index.members.push({ receiver, name, member, value });
  }

  #storeWrite(
    symbol: ts.Symbol,
    index: WriteIndex,
    value: ts.Expression | undefined,
    changesBinding: boolean,
  ): void {
    const identity = this.#references.identity(symbol);
    if (changesBinding) index.bindings.add(identity);
    const values = index.stored.get(identity) ?? [];
    values.push(value);
    index.stored.set(identity, values);
  }

  #recordStorageWrites(storage: TypeScriptStoredValues, index: WriteIndex): void {
    // Repeat across ordering differences between assignments and their enclosing calls.
    let changed = false;
    for (let pass = 0; pass < TypeScriptStaticDispatch.#maxStoragePasses; pass += 1) {
      changed = false;
      for (const { receiver, receiverPath, name, value } of index.members) {
        for (const origin of storage.read(receiver, receiverPath).values) {
          if (!ts.isArrayLiteralExpression(origin) && !ts.isObjectLiteralExpression(origin))
            continue;
          for (const source of this.#writtenValues(storage, value))
            if (storage.write(origin, name, source)) changed = true;
        }
      }
      if (!changed) break;
    }
    if (changed) storage.markIncomplete();
    for (const { member, descriptor } of index.descriptors)
      for (const source of this.#writtenValues(storage, { descriptor }))
        this.#storeWrite(member, index, source, false);
  }

  #writtenValues(
    storage: TypeScriptStoredValues,
    value: MemberWrite['value'],
  ): readonly (ts.Expression | undefined)[] {
    if (value === undefined || !('descriptor' in value)) return [value];
    if (value.descriptor === undefined) return [undefined];
    const { values, incomplete } = storage.read(value.descriptor, ['value']);
    return incomplete || values.size === 0 ? [...values, undefined] : [...values];
  }

  #attributeMemberWrites(
    index: WriteIndex,
    storage: TypeScriptStoredValues,
  ): Pick<DispatchAlternatives, 'allocationWrites' | 'allocationMembers' | 'openWrites'> {
    const allocationWrites = new Map<ts.NewExpression, Set<string | undefined>>();
    const allocationMembers = new Set<ts.Declaration>();
    const openWrites = new Map<string | undefined, Set<ts.Type>>();
    for (const { receiver, receiverPath, name, member } of index.members) {
      const { values, incomplete, traversed } = storage.read(receiver, receiverPath);
      let open = incomplete;
      for (const origin of values) {
        if (!ts.isNewExpression(origin)) continue;
        if (this.#constructionOwner(origin, index.bindings) === undefined) {
          open = true;
          continue;
        }
        const names = allocationWrites.get(origin) ?? new Set<string | undefined>();
        names.add(name);
        allocationWrites.set(origin, names);
        for (const property of this.#properties(this.#checker.getTypeAtLocation(origin), name))
          for (const declaration of property.declarations ?? []) allocationMembers.add(declaration);
      }
      const shared = this.#sharedReceiverTypes(traversed);
      if (shared.length > 0) {
        if (member !== undefined) index.bindings.add(this.#references.identity(member));
        for (const type of shared)
          for (const property of this.#properties(type, name))
            index.bindings.add(this.#references.identity(property));
      }
      if (!open) continue;
      const receiverType = this.#checker.getTypeAtLocation(receiver);
      const type =
        receiverPath === undefined
          ? receiverType
          : (this.#checker.getIndexTypeOfType(receiverType, ts.IndexKind.Number) ??
            this.#checker.getUnknownType());
      if (member !== undefined) index.bindings.add(this.#references.identity(member));
      for (const declaration of member?.declarations ?? []) allocationMembers.add(declaration);
      const types = openWrites.get(name) ?? new Set<ts.Type>();
      types.add(type);
      openWrites.set(name, types);
      for (const property of this.#properties(type, name)) {
        index.bindings.add(this.#references.identity(property));
        for (const declaration of property.declarations ?? []) allocationMembers.add(declaration);
      }
    }
    return { allocationWrites, allocationMembers, openWrites };
  }

  #sharedReceiverTypes(traversed: ReadonlySet<ts.Expression>): readonly ts.Type[] {
    const shared = new Set<ts.Type>();
    for (const node of traversed) {
      const declaration = this.#references.symbol(node)?.valueDeclaration;
      if (
        declaration !== undefined &&
        (ts.isModuleDeclaration(declaration) ||
          ts.isSourceFile(declaration) ||
          ts.isClassDeclaration(declaration))
      )
        shared.add(this.#checker.getTypeAtLocation(node));
      if (
        (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) &&
        this.#references.accessKey(node) === 'prototype' &&
        this.#checker.getTypeAtLocation(node.expression).getConstructSignatures().length > 0
      )
        shared.add(this.#checker.getTypeAtLocation(node));
      if (!ts.isCallExpression(node)) continue;
      const target = this.#checker.getResolvedSignature(node)?.getDeclaration();
      const value = node.arguments[0];
      if (
        target?.name !== undefined &&
        ts.isIdentifier(target.name) &&
        target.name.text === 'getPrototypeOf' &&
        value !== undefined &&
        this.#program.isSourceFileDefaultLibrary(target.getSourceFile())
      )
        shared.add(this.#checker.getTypeAtLocation(value));
    }
    return [...shared];
  }

  #properties(type: ts.Type, name: string | undefined): readonly ts.Symbol[] {
    return (type.isUnionOrIntersection() ? type.types : [type]).flatMap((part) => {
      if (name === undefined) return part.getProperties();
      const property = this.#checker.getPropertyOfType(part, name);
      return property === undefined ? [] : [property];
    });
  }

  #mayReachOpenWrite(
    type: ts.Type,
    writes: DispatchAlternatives['openWrites'],
    name: string,
  ): boolean {
    for (const candidate of [writes.get(name), writes.get(undefined)])
      if (candidate !== undefined)
        for (const written of candidate)
          if (this.#checker.isTypeAssignableTo(type, written)) return true;
    return false;
  }

  #valueOrigins(
    node: ts.Expression,
    index: WriteIndex,
    inputs: DispatchAlternatives['arguments'],
  ): readonly (ts.Expression | undefined)[] {
    if (ts.isCallExpression(node)) {
      const returned = this.#factoryReturn(node, index.bindings);
      const target = index.returnedReceivers.get(node);
      return returned !== undefined ? [returned.value] : target === undefined ? [] : [target];
    }
    const symbol = this.#references.symbol(node);
    if (symbol === undefined) return [];
    const values = [...(index.stored.get(this.#references.identity(symbol)) ?? [])];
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
}
