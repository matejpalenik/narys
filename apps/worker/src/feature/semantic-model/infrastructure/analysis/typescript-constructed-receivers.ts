import ts from 'typescript';
import type { TypeScriptCallbackTargets } from './typescript-callback-targets';
import type { TypeScriptClassUses } from './typescript-class-uses';
import { TypeScriptConstructedOptions } from './typescript-constructed-options';
import { TypeScriptFlowExpressions } from './typescript-flow-expressions';
import { TypeScriptParameterReferences } from './typescript-parameter-references';

/** A possible dispatch backed by one explicit allocation and its concrete dependencies. */
export interface ConstructedReceiverBinding {
  readonly allocation: ts.NewExpression;
  readonly entry: ts.CallExpression;
  readonly target: ts.MethodDeclaration | ts.ArrowFunction;
  readonly evidence: readonly ts.Node[];
}

interface Value {
  readonly expression: ts.Expression;
  readonly evidence: readonly ts.Node[];
  readonly concrete?: ts.ClassDeclaration;
}

interface ForwardedBinding {
  readonly site: ts.CallExpression;
  readonly target: ts.MethodDeclaration;
  readonly evidence: readonly ts.Node[];
}

interface ReceiverContinuation {
  readonly callable: ts.MethodDeclaration | ts.ArrowFunction;
  readonly evidence: readonly ts.Node[];
  readonly requiresStableOptions: boolean;
}

/** Follows fresh receivers and explicit argument forwarding in pinned TypeScript. */
export class TypeScriptConstructedReceivers {
  readonly #returns: Map<ts.FunctionDeclaration, ts.Expression | undefined> = new Map<
    ts.FunctionDeclaration,
    ts.Expression | undefined
  >();
  readonly #options: TypeScriptConstructedOptions;
  readonly #checker: ts.TypeChecker;
  readonly #classes: TypeScriptClassUses;
  readonly #callbacks: TypeScriptCallbackTargets;

  public constructor(
    checker: ts.TypeChecker,
    classes: TypeScriptClassUses,
    callbacks: TypeScriptCallbackTargets,
  ) {
    this.#checker = checker;
    this.#classes = classes;
    this.#callbacks = callbacks;

    this.#options = new TypeScriptConstructedOptions(checker, classes);
  }

  /** Locates possible implementation targets independently of semantic findings. */
  public bindings(
    bodies: readonly ts.ConciseBody[],
  ): ReadonlyMap<ts.CallExpression, readonly ConstructedReceiverBinding[]> {
    const bindings = new Map<ts.CallExpression, ConstructedReceiverBinding[]>();
    for (const body of bodies) {
      this.#visit(body, (entry) => {
        if (!ts.isCallExpression(entry) || !ts.isPropertyAccessExpression(entry.expression)) return;
        const receiver = this.#value(entry.expression.expression);
        if (receiver === undefined || !ts.isNewExpression(receiver.expression)) return;
        const allocation = receiver.expression;
        const owner = this.#classes.classOf(allocation);
        const target =
          owner === undefined ? undefined : this.#method(owner, entry.expression.name.text);
        if (
          owner === undefined ||
          target === undefined ||
          this.#checker.getResolvedSignature(entry)?.declaration !== target
        )
          return;
        this.#follow(allocation, owner, target, entry, [entry, ...receiver.evidence], bindings);
      });
    }
    return bindings;
  }

  #follow(
    allocation: ts.NewExpression,
    owner: ts.ClassDeclaration,
    initial: ts.MethodDeclaration,
    entry: ts.CallExpression,
    receiverEvidence: readonly ts.Node[],
    bindings: Map<ts.CallExpression, ConstructedReceiverBinding[]>,
  ): void {
    const constructor = owner.members.find(ts.isConstructorDeclaration);
    if (constructor?.body === undefined || allocation.arguments?.some(ts.isSpreadElement)) return;
    const remember = (
      site: ts.CallExpression,
      target: ConstructedReceiverBinding['target'],
      evidence: readonly ts.Node[],
    ): void => {
      const current = bindings.get(site) ?? [];
      current.push({ allocation, entry, target, evidence });
      bindings.set(site, current);
    };
    const visit: ReceiverContinuation[] = [
      { callable: initial, evidence: receiverEvidence, requiresStableOptions: false },
    ];
    const seen = new Set<ReceiverContinuation['callable']>([initial]);
    const follow = (continuation: ReceiverContinuation): void => {
      if (seen.has(continuation.callable)) return;
      seen.add(continuation.callable);
      visit.push(continuation);
    };
    for (const { callable, evidence, requiresStableOptions } of visit) {
      const body = callable.body;
      if (body === undefined) continue;
      this.#visit(body, (call) => {
        if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression)) return;
        const { expression, name } = call.expression;
        if (expression.kind === ts.SyntaxKind.ThisKeyword) {
          const next = this.#method(owner, name.text);
          if (
            next !== undefined &&
            this.#checker.getResolvedSignature(call)?.declaration === next
          ) {
            follow({ callable: next, evidence: [...evidence, call], requiresStableOptions });
            for (const supplied of this.#callbacks.at(call)) {
              if (ts.isArrowFunction(supplied.target))
                follow({
                  callable: supplied.target,
                  evidence: [...evidence, ...supplied.evidence],
                  requiresStableOptions: true,
                });
            }
          }
          return;
        }
        const declared = this.#checker.getResolvedSignature(call)?.declaration;
        if (declared === undefined || !ts.isMethodSignature(declared)) return;
        const value = this.#dependency(
          expression,
          constructor,
          allocation,
          entry,
          name.text,
          requiresStableOptions,
        );
        if (value === undefined || !ts.isNewExpression(value.expression)) return;
        const concrete = this.#classes.classOf(value.expression);
        const target = concrete === undefined ? undefined : this.#method(concrete, name.text);
        if (target === undefined) return;
        const dispatch = [...evidence, call, ...value.evidence, target];
        remember(call, target, dispatch);
        if (value.concrete !== undefined)
          this.#constructorCallbacks(value.expression, value.concrete, target, dispatch, remember);
        for (const binding of this.#forwardedTargets(call, target, owner, (argument) =>
          this.#dependency(argument, constructor, allocation),
        ))
          remember(binding.site, binding.target, [...dispatch, ...binding.evidence]);
      });
    }
  }

  #constructorCallbacks(
    allocation: ts.NewExpression,
    owner: ts.ClassDeclaration,
    initial: ts.MethodDeclaration,
    evidence: readonly ts.Node[],
    remember: (
      site: ts.CallExpression,
      target: ts.ArrowFunction,
      evidence: readonly ts.Node[],
    ) => void,
  ): void {
    const pending = [{ method: initial, evidence }];
    const seen = new Set([initial]);
    for (const step of pending) {
      if (step.method.body === undefined) continue;
      this.#visit(step.method.body, (call) => {
        if (
          !ts.isCallExpression(call) ||
          ts.isCallChain(call) ||
          !ts.isPropertyAccessExpression(call.expression)
        )
          return;
        const { expression, name } = call.expression;
        if (expression.kind !== ts.SyntaxKind.ThisKeyword) return;
        const arrow = this.#classes.suppliedArrow(call.expression, owner, allocation);
        if (arrow !== undefined) {
          remember(call, arrow.target, [...step.evidence, call, arrow.parameter, arrow.target]);
          return;
        }
        const next = this.#method(owner, name.text);
        if (
          next === undefined ||
          seen.has(next) ||
          this.#checker.getResolvedSignature(call)?.getDeclaration() !== next
        )
          return;
        seen.add(next);
        pending.push({ method: next, evidence: [...step.evidence, call, next] });
      });
    }
  }

  /** Carries explicit readonly dependencies through an unmodified rest tuple. */
  #forwardedTargets(
    invocation: ts.CallExpression,
    initial: ts.MethodDeclaration,
    owner: ts.ClassDeclaration,
    dependency: (argument: ts.Expression) => Value | undefined,
  ): readonly ForwardedBinding[] {
    if (invocation.arguments.some(ts.isSpreadElement)) return [];
    const delegates: ts.CallExpression[] = [];
    const visited = new Set([initial]);
    let method = initial;
    for (let step = this.#delegate(method); step !== undefined; step = this.#delegate(method)) {
      if (visited.has(step.method)) return [];
      visited.add(step.method);
      delegates.push(step.call);
      method = step.method;
    }
    if (
      delegates.length === 0 ||
      method.body === undefined ||
      !ts.isPropertyAccessExpression(invocation.expression) ||
      !this.#readonlyPath(invocation.expression.expression, owner)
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
        !this.#readonlyPath(argument, owner)
      )
        continue;
      const value = dependency(argument);
      if (value === undefined || !ts.isNewExpression(value.expression)) continue;
      const concrete = this.#classes.classOf(value.expression);
      if (concrete !== undefined)
        receivers.set(parameter, { concrete, evidence: [argument, ...value.evidence] });
    }
    if (receivers.size === 0) return [];
    const bindings: ForwardedBinding[] = [];
    this.#visit(body, (site) => {
      if (!ts.isCallExpression(site) || !ts.isPropertyAccessExpression(site.expression)) return;
      const { expression, name } = site.expression;
      if (!ts.isIdentifier(expression)) return;
      const parameter = this.#checker.getSymbolAtLocation(expression)?.valueDeclaration;
      if (parameter === undefined || !ts.isParameter(parameter)) return;
      const received = receivers.get(parameter);
      if (received === undefined || !this.#canReadParameter(body, parameter, expression)) return;
      const declared = this.#checker.getResolvedSignature(site)?.declaration;
      if (declared === undefined || !ts.isMethodSignature(declared)) return;
      const target = this.#method(received.concrete, name.text);
      if (target !== undefined)
        bindings.push({
          site,
          target,
          evidence: [...received.evidence, ...delegates, parameter, site, target],
        });
    });
    return bindings;
  }

  #delegate(
    method: ts.MethodDeclaration,
  ): { method: ts.MethodDeclaration; call: ts.CallExpression } | undefined {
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
      TypeScriptParameterReferences.find(this.#checker, method.body, parameter).some(
        ({ node }) => node !== spread.expression,
      ) ||
      this.#checker.getSymbolAtLocation(spread.expression)?.valueDeclaration !== parameter
    )
      return undefined;
    const owner = this.#classes.classOf(allocation);
    const target = owner === undefined ? undefined : this.#method(owner, name.text);
    return target !== undefined && this.#checker.getResolvedSignature(call)?.declaration === target
      ? { method: target, call }
      : undefined;
  }

  #readonlyPath(expression: ts.Expression, owner: ts.ClassDeclaration): boolean {
    const path = new Map<ts.Declaration, ts.PropertyAccessExpression>();
    let current = expression;
    while (ts.isPropertyAccessExpression(current) && current.questionDotToken === undefined) {
      const declared = this.#checker.getSymbolAtLocation(current.name)?.valueDeclaration;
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
        const declaration = this.#checker.getSymbolAtLocation(node.name)?.valueDeclaration;
        const original = declaration === undefined ? undefined : path.get(declaration);
        if (original !== undefined && node !== original) {
          const next = node.parent;
          if (!ts.isPropertyAccessExpression(next) || next.expression !== node) return true;
          if (original === expression && TypeScriptFlowExpressions.writesMember(next)) return true;
        }
      }
      return node.forEachChild(unsafe);
    };
    return unsafe(owner) !== true;
  }

  #canReadParameter(
    body: ts.Block,
    parameter: ts.ParameterDeclaration,
    receiver: ts.Identifier,
  ): boolean {
    for (let node = receiver.parent; node !== body; node = node.parent) {
      if (ts.isIterationStatement(node, false)) return false;
    }
    return TypeScriptParameterReferences.find(this.#checker, body, parameter).every(
      ({ node, captured }) => !captured && node.getStart() >= receiver.getStart(),
    );
  }

  #dependency(
    expression: ts.Expression,
    constructor: ts.ConstructorDeclaration,
    allocation: ts.NewExpression,
    entry?: ts.CallExpression,
    member?: string,
    requiresStableOptions = false,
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
    if (
      requiresStableOptions ||
      constructor.body?.statements.length !== 0 ||
      (ts.isObjectLiteralExpression(argument) && argument.properties.some(ts.isSpreadAssignment))
    ) {
      const [slot] = path;
      const owner = constructor.parent;
      const access = entry?.expression;
      if (
        slot === undefined ||
        path.length !== 1 ||
        member === undefined ||
        !ts.isObjectLiteralExpression(argument) ||
        !ts.isClassDeclaration(owner) ||
        access === undefined ||
        !ts.isPropertyAccessExpression(access) ||
        access.expression !== allocation ||
        !this.#readonlyPath(expression, owner)
      )
        return undefined;
      return this.#options.read({
        constructor,
        parameter,
        owner,
        object: argument,
        entryMethod: access.name.text,
        slot: slot.text,
        member,
      });
    }
    return this.#value(
      argument,
      path.map(({ text }) => text),
      [parameter],
    );
  }

  #value(
    expression: ts.Expression,
    properties: readonly string[] = [],
    evidence: readonly ts.Node[] = [],
    seen: ReadonlySet<ts.Node> = new Set(),
  ): Value | undefined {
    if (seen.has(expression)) return undefined;
    const visited = new Set(seen).add(expression);
    if (ts.isParenthesizedExpression(expression) || ts.isAwaitExpression(expression))
      return this.#value(expression.expression, properties, evidence, visited);
    if (ts.isPropertyAccessExpression(expression) && expression.questionDotToken === undefined)
      return this.#value(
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
          ? this.#checker.getSymbolAtLocation(expression)
          : this.#checker.getShorthandAssignmentValueSymbol(property);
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
      const selected = this.#value(
        declaration.initializer,
        properties,
        [...evidence, declaration],
        visited,
      );
      return selected !== undefined &&
        ts.isNewExpression(selected.expression) &&
        this.#unchanged(declaration, symbol, expression, properties[0])
        ? selected
        : undefined;
    }
    const [property, ...rest] = properties;
    if (property === undefined) return { expression, evidence: [...evidence, expression] };
    if (ts.isCallExpression(expression) && expression.questionDotToken === undefined) {
      const factory = this.#checker.getResolvedSignature(expression)?.declaration;
      if (factory === undefined || !ts.isFunctionDeclaration(factory)) return undefined;
      const returned = this.#singleReturn(factory);
      return returned === undefined
        ? undefined
        : this.#value(returned, properties, [...evidence, expression], visited);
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
    return selected === undefined ? undefined : this.#value(selected, rest, evidence, visited);
  }

  #unchanged(
    declaration: ts.VariableDeclaration,
    symbol: ts.Symbol,
    reference: ts.Identifier,
    selectedProperty: string | undefined,
  ): boolean {
    const statement = declaration.parent.parent;
    if (!ts.isVariableStatement(statement)) return false;
    const first = declaration.getEnd();
    // A shared dependency can be modified after construction but before an entry
    // runs. Check all uses of a direct allocation in its lexical scope.
    const allocation =
      selectedProperty === undefined &&
      declaration.initializer &&
      ts.isNewExpression(declaration.initializer);
    const last = allocation ? statement.parent.getEnd() : reference.getStart();
    let intact = true;
    const check = (node: ts.Node): void => {
      if (!intact || node.getEnd() <= first || node.getStart() >= last) return;
      if (ts.isIdentifier(node) && node.text === reference.text) {
        const parent = node.parent;
        const found = ts.isShorthandPropertyAssignment(parent)
          ? this.#checker.getShorthandAssignmentValueSymbol(parent)
          : this.#checker.getSymbolAtLocation(node);
        if (
          found === symbol &&
          node !== reference &&
          !(selectedProperty === undefined && this.#stableUse(declaration, node)) &&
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

  // Reusing a local const at a different entry is safe only when each use
  // preserves the receiver. Neither passing it to arbitrary code nor merely
  // having a readonly type establishes that property.
  #stableUse(declaration: ts.VariableDeclaration, reference: ts.Identifier): boolean {
    const allocation = declaration.initializer;
    if (!allocation || !ts.isNewExpression(allocation)) return false;
    const owner = this.#classes.classOf(allocation);
    if (!owner || !this.#plainReceiver(owner)) return false;
    const use = reference.parent;
    if (
      ts.isPropertyAccessExpression(use) &&
      use.expression === reference &&
      ts.isCallExpression(use.parent) &&
      use.parent.expression === use
    ) {
      return this.#checker.getResolvedSignature(use.parent)?.declaration?.parent === owner;
    }
    if (!ts.isNewExpression(use) || !use.arguments || use.arguments.some(ts.isSpreadElement))
      return false;
    const consumer = this.#classes.classOf(use);
    if (!consumer || !this.#plainReceiver(consumer)) return false;
    const constructor = consumer.members.find(ts.isConstructorDeclaration);
    const field = constructor?.parameters[use.arguments.indexOf(reference)];
    return (
      !!constructor &&
      !!field &&
      ts.isParameterPropertyDeclaration(field, constructor) &&
      !!(ts.getCombinedModifierFlags(field) & ts.ModifierFlags.Readonly)
    );
  }

  #plainReceiver(owner: ts.ClassDeclaration): boolean {
    if (!this.#classes.hasPlainConstruction(owner) || !this.#classes.preservesMethods(owner))
      return false;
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

  #singleReturn(factory: ts.FunctionDeclaration): ts.Expression | undefined {
    if (!this.#returns.has(factory) && factory.body !== undefined) {
      const returns: ts.ReturnStatement[] = [];
      this.#visit(factory.body, (node) => {
        if (ts.isReturnStatement(node)) returns.push(node);
      });
      this.#returns.set(factory, returns.length === 1 ? returns[0]?.expression : undefined);
    }
    return this.#returns.get(factory);
  }

  #method(owner: ts.ClassDeclaration, name: string): ts.MethodDeclaration | undefined {
    const members = owner.members.filter(
      (member) =>
        member.name !== undefined && ts.isIdentifier(member.name) && member.name.text === name,
    );
    const [candidate] = members;
    return members.length === 1 &&
      candidate !== undefined &&
      ts.isMethodDeclaration(candidate) &&
      candidate.body !== undefined &&
      candidate.asteriskToken === undefined &&
      !candidate.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.StaticKeyword)
      ? candidate
      : undefined;
  }

  #visit(body: ts.ConciseBody, operation: (node: ts.Node) => void): void {
    const walk = (node: ts.Node): void => {
      if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
      operation(node);
      node.forEachChild(walk);
    };
    walk(body);
  }
}
