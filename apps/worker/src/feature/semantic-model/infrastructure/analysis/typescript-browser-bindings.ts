import ts from 'typescript';
import { TypeScriptBrowserCalls, type BrowserCallable } from './typescript-browser-calls';
import { TypeScriptFlowExpressions } from './typescript-flow-expressions';

type JsxElement = ts.JsxOpeningElement | ts.JsxSelfClosingElement;
type SuppliedProp = ts.JsxAttribute | ts.PropertyAssignment | ts.ShorthandPropertyAssignment;

/** Source occurrence that supplies a component's own props. */
export interface BrowserComponentProps {
  readonly component: BrowserCallable;
  readonly element: JsxElement | ts.CallExpression;
}

/** A checked named React factory call with a static component and props. */
interface ReactElement {
  readonly component: ts.Identifier;
  readonly evidence: readonly ts.Node[];
}

interface SuppliedCallback {
  readonly callable: BrowserCallable;
  readonly evidence: readonly ts.Node[];
}

/** Pinned children outlet and the explicit attributes its checked rest spread forwards. */
export interface BrowserChildrenOutlet {
  readonly node: ts.Node;
  readonly forwarded: readonly ts.JsxAttribute[];
}

const queryPackage = '@tanstack/react-query';
const mutationMethods = new Set(['mutate', 'mutateAsync', 'reset']);
const mutationState = new Set([
  'data',
  'error',
  'failureCount',
  'failureReason',
  'isError',
  'isIdle',
  'isPaused',
  'isPending',
  'isSuccess',
  'status',
  'submittedAt',
  'variables',
]);

/** Checks a browser continuation introduced by rendered props or the supported mutation hook. */
export class TypeScriptBrowserBindings {
  readonly #unwrittenProps: WeakMap<ts.BindingElement, boolean> = new WeakMap<
    ts.BindingElement,
    boolean
  >();
  readonly #staticClasses: WeakMap<ts.ClassDeclaration, boolean> = new WeakMap<
    ts.ClassDeclaration,
    boolean
  >();
  readonly #componentChecks: WeakMap<ts.Declaration, boolean> = new WeakMap<
    ts.Declaration,
    boolean
  >();
  #valueReferences: ReadonlyMap<ts.Declaration, readonly ts.Identifier[]> | undefined;
  readonly #checker: ts.TypeChecker;
  readonly #manifest: (source: ts.SourceFile) => ts.SourceFile | undefined;
  readonly #sources: readonly ts.SourceFile[];

  public constructor(
    checker: ts.TypeChecker,
    manifest: (source: ts.SourceFile) => ts.SourceFile | undefined,
    sources: readonly ts.SourceFile[],
  ) {
    this.#checker = checker;
    this.#manifest = manifest;
    this.#sources = sources;
  }

  /** Resolves an unchanged callable used as a component or event handler. */
  public component(site: ts.Node): BrowserCallable | undefined {
    return this.componentDeclaration(this.#declaration(site));
  }

  /** Checks the declaration and observed value uses before interpreting its body as a render. */
  public componentDeclaration(
    declaration: ts.Declaration | undefined,
  ): BrowserCallable | undefined {
    if (
      declaration === undefined ||
      (!ts.isFunctionDeclaration(declaration) && !ts.isVariableDeclaration(declaration))
    )
      return undefined;
    const value =
      ts.isVariableDeclaration(declaration) &&
      ts.isVariableDeclarationList(declaration.parent) &&
      (declaration.parent.flags & ts.NodeFlags.Const) !== 0
        ? declaration.initializer
        : declaration;
    if (!TypeScriptBrowserCalls.callable(value)) return undefined;
    let unchanged = this.#componentChecks.get(declaration);
    if (unchanged === undefined) {
      unchanged = this.#references(declaration).every((site) => this.#componentUse(site));
      this.#componentChecks.set(declaration, unchanged);
    }
    return unchanged ? value : undefined;
  }

  #componentUse(site: ts.Identifier): boolean {
    if (this.#directCall(site)) return true;
    const parent = site.parent;
    if (
      (ts.isJsxOpeningElement(parent) ||
        ts.isJsxClosingElement(parent) ||
        ts.isJsxSelfClosingElement(parent)) &&
      parent.tagName === site
    )
      return true;
    if (ts.isJsxExpression(parent) && ts.isJsxAttribute(parent.parent)) {
      const { name, parent: attributes } = parent.parent;
      const { tagName } = attributes.parent;
      return (
        ts.isIdentifier(tagName) &&
        /^[a-z]/u.test(tagName.text) &&
        ['onClick', 'onSubmit'].includes(name.getText())
      );
    }
    return (
      ts.isCallExpression(parent) &&
      parent.arguments[0] === site &&
      this.reactElement(parent) !== undefined
    );
  }

  #declaration(site: ts.Node): ts.Declaration | undefined {
    let symbol = this.#valueSymbol(site);
    const seen = new Set<ts.Symbol>();
    while (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0) {
      if (seen.has(symbol) || symbol.declarations?.some(ts.isTypeOnlyImportOrExportDeclaration))
        return undefined;
      seen.add(symbol);
      symbol = this.#checker.getImmediateAliasedSymbol(symbol);
    }
    return symbol?.valueDeclaration;
  }

  #valueSymbol(node: ts.Node): ts.Symbol | undefined {
    return ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
      ? this.#checker.getShorthandAssignmentValueSymbol(node.parent)
      : this.#checker.getSymbolAtLocation(node);
  }

  /** Checks the pinned React createElement call used to render a named component. */
  public reactElement(call: ts.CallExpression): ReactElement | undefined {
    const [component, props] = call.arguments;
    if (
      ts.isCallChain(call) ||
      !ts.isIdentifier(call.expression) ||
      call.arguments.length > 2 ||
      component === undefined ||
      !ts.isIdentifier(component) ||
      (props !== undefined &&
        props.kind !== ts.SyntaxKind.NullKeyword &&
        !ts.isObjectLiteralExpression(props))
    )
      return undefined;
    const imported = this.#externalImport(call.expression, 'react', 'createElement');
    const dependency = imported && this.#dependencyPin(imported.getSourceFile(), 'react', '19.3.1');
    return imported !== undefined && dependency !== undefined
      ? { component, evidence: [imported, dependency, call] }
      : undefined;
  }

  /** Finds an actual children outlet in a checked rendered component. */
  public childrenOutlet(
    expression: ts.Expression,
    use: BrowserComponentProps,
  ): BrowserChildrenOutlet | undefined {
    const node = TypeScriptFlowExpressions.unwrap(expression);
    if (ts.isIdentifier(node)) {
      const binding = this.#propBinding(node, use);
      return binding !== undefined &&
        binding.dotDotDotToken === undefined &&
        this.#propName(binding) === 'children' &&
        this.#uses(use.component.body, binding, (site) => ts.isJsxExpression(site.parent))
        ? { node, forwarded: [] }
        : undefined;
    }
    if (
      !ts.isJsxSelfClosingElement(node) ||
      !ts.isIdentifier(node.tagName) ||
      !/^[a-z]/u.test(node.tagName.text) ||
      ts.isCallExpression(use.element) ||
      !this.#safeChildProperties(use.element)
    )
      return undefined;
    const spreads = node.attributes.properties.filter(ts.isJsxSpreadAttribute);
    const [spread] = spreads;
    if (
      spreads.length !== 1 ||
      spread === undefined ||
      !ts.isIdentifier(spread.expression) ||
      node.attributes.properties.some(
        (property) =>
          ts.isJsxAttribute(property) &&
          ['children', 'dangerouslySetInnerHTML'].includes(property.name.getText()),
      )
    )
      return undefined;
    const value = spread.expression;
    const binding = this.#propBinding(value, use);
    if (binding?.dotDotDotToken === undefined || !ts.isObjectBindingPattern(binding.parent))
      return undefined;
    const consumed = new Set(binding.parent.elements.map((item) => this.#propName(item)));
    if (
      consumed.has(undefined) ||
      consumed.has('children') ||
      !this.#uses(use.component.body, binding, (site) => site === value)
    )
      return undefined;
    return {
      node: spread,
      forwarded: use.element.attributes.properties.filter(
        (prop): prop is ts.JsxAttribute =>
          ts.isJsxAttribute(prop) && !consumed.has(prop.name.getText()),
      ),
    };
  }

  #safeChildProperties(element: JsxElement): boolean {
    return element.attributes.properties.every(
      (prop) => ts.isJsxAttribute(prop) && prop.name.getText() !== 'dangerouslySetInnerHTML',
    );
  }

  /** Checks the truth of an unchanged primitive prop at its exact rendered use. */
  public propTruth(expression: ts.Expression, use: BrowserComponentProps): boolean | undefined {
    const node = TypeScriptFlowExpressions.unwrap(expression);
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
      const truth = this.propTruth(node.operand, use);
      return truth === undefined ? undefined : !truth;
    }
    if (!ts.isIdentifier(node)) return undefined;
    const binding = this.#propBinding(node, use);
    if (binding === undefined || binding.dotDotDotToken !== undefined) return undefined;
    const name = this.#propName(binding);
    if (
      name === undefined ||
      ['children', 'key', 'ref'].includes(name) ||
      !this.#isUnwrittenProp(binding, use.component)
    )
      return undefined;
    const prop = this.#suppliedProp(use, name);
    if (prop === 'absent') return false;
    if (prop === undefined) return undefined;
    if (ts.isJsxAttribute(prop) && prop.initializer === undefined) return true;
    const value = this.#propValue(prop);
    return value === undefined ? undefined : TypeScriptFlowExpressions.literalTruth(value);
  }

  #isUnwrittenProp(binding: ts.BindingElement, component: BrowserCallable): boolean {
    const cached = this.#unwrittenProps.get(binding);
    if (cached !== undefined) return cached;
    const refersToBinding = (node: ts.Node): true | undefined => {
      if (ts.isIdentifier(node) && this.#valueSymbol(node)?.valueDeclaration === binding)
        return true;
      return node.forEachChild(refersToBinding);
    };
    const mayChange = (node: ts.Node): true | undefined => {
      if (ts.isIdentifier(node) && node.text === 'eval') return true;
      if (
        (ts.isBinaryExpression(node) &&
          node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
          node.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
          refersToBinding(node.left)) ||
        ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
          (node.operator === ts.SyntaxKind.PlusPlusToken ||
            node.operator === ts.SyntaxKind.MinusMinusToken) &&
          refersToBinding(node.operand)) ||
        ((ts.isForOfStatement(node) || ts.isForInStatement(node)) &&
          refersToBinding(node.initializer))
      )
        return true;
      return node.forEachChild(mayChange);
    };
    const result = mayChange(component) !== true;
    this.#unwrittenProps.set(binding, result);
    return result;
  }

  /** Resolves a direct callback or static method on the client supplied at this rendered use. */
  public callbackProp(
    call: ts.CallExpression,
    use: BrowserComponentProps,
  ): SuppliedCallback | undefined {
    if (ts.isCallChain(call)) return undefined;
    const member = ts.isPropertyAccessExpression(call.expression) ? call.expression : undefined;
    const receiver = member?.expression ?? call.expression;
    if (!ts.isIdentifier(receiver)) return undefined;
    const binding = this.#propBinding(receiver, use);
    if (
      binding === undefined ||
      binding.dotDotDotToken !== undefined ||
      (member !== undefined && !this.#isUnwrittenProp(binding, use.component)) ||
      !this.#uses(use.component, binding, (site) =>
        member === undefined ? this.#directCall(site) : this.#directMethodCall(site),
      )
    )
      return undefined;
    const propertyName = this.#propName(binding);
    if (propertyName === undefined || ['children', 'key', 'ref'].includes(propertyName))
      return undefined;
    const prop = this.#suppliedProp(use, propertyName);
    if (prop === undefined || prop === 'absent') return undefined;
    const expression = this.#propValue(prop);
    const value =
      expression === undefined ? undefined : TypeScriptFlowExpressions.unwrap(expression);
    const callback = member === undefined ? value : this.#staticMember(value, member.name.text);
    return TypeScriptBrowserCalls.callable(callback)
      ? { callable: callback, evidence: [binding, prop] }
      : undefined;
  }

  #directCall(site: ts.Expression): boolean {
    return (
      ts.isCallExpression(site.parent) &&
      !ts.isCallChain(site.parent) &&
      site.parent.expression === site
    );
  }

  #directMethodCall(site: ts.Expression): boolean {
    return (
      ts.isPropertyAccessExpression(site.parent) &&
      site.parent.expression === site &&
      this.#directCall(site.parent)
    );
  }

  #suppliedProp(use: BrowserComponentProps, name: string): SuppliedProp | 'absent' | undefined {
    if (!ts.isCallExpression(use.element)) {
      for (const prop of [...use.element.attributes.properties].reverse()) {
        if (ts.isJsxSpreadAttribute(prop)) return undefined;
        if (prop.name.getText() === name) return prop;
      }
      return 'absent';
    }
    const [, props] = use.element.arguments;
    if (props === undefined || props.kind === ts.SyntaxKind.NullKeyword) return 'absent';
    if (!ts.isObjectLiteralExpression(props)) return undefined;
    for (const prop of [...props.properties].reverse()) {
      if (
        (!ts.isPropertyAssignment(prop) && !ts.isShorthandPropertyAssignment(prop)) ||
        (!ts.isIdentifier(prop.name) && !ts.isStringLiteral(prop.name))
      )
        return undefined;
      if (prop.name.text === name) return prop;
    }
    return 'absent';
  }

  #propValue(prop: SuppliedProp): ts.Expression | undefined {
    if (ts.isShorthandPropertyAssignment(prop)) return prop.name;
    if (ts.isPropertyAssignment(prop)) return prop.initializer;
    const value = prop.initializer;
    if (
      value === undefined ||
      ts.isJsxElement(value) ||
      ts.isJsxFragment(value) ||
      ts.isJsxSelfClosingElement(value)
    )
      return undefined;
    return ts.isJsxExpression(value) ? value.expression : value;
  }

  #staticMember(value: ts.Expression | undefined, name: string): ts.MethodDeclaration | undefined {
    if (value === undefined || !ts.isIdentifier(value)) return undefined;
    const owner = this.#declaration(value);
    if (owner === undefined || !ts.isClassDeclaration(owner) || !this.#checkedStaticClass(owner))
      return undefined;
    const methods = owner.members.filter((method): method is ts.MethodDeclaration => {
      if (
        !ts.isMethodDeclaration(method) ||
        !ts.isIdentifier(method.name) ||
        method.name.text !== name
      )
        return false;
      const modifiers = ts.getModifiers(method);
      return (
        modifiers?.some(({ kind }) => kind === ts.SyntaxKind.StaticKeyword) === true &&
        !modifiers.some(
          ({ kind }) =>
            kind === ts.SyntaxKind.PrivateKeyword || kind === ts.SyntaxKind.ProtectedKeyword,
        )
      );
    });
    return methods.length === 1 ? methods[0] : undefined;
  }

  #checkedStaticClass(owner: ts.ClassDeclaration): boolean {
    const cached = this.#staticClasses.get(owner);
    if (cached !== undefined) return cached;
    const result = this.#stableClass(owner);
    this.#staticClasses.set(owner, result);
    return result;
  }

  #stableClass(owner: ts.ClassDeclaration): boolean {
    if (
      owner.name === undefined ||
      this.#checker.getSymbolAtLocation(owner.name)?.declarations?.length !== 1 ||
      owner.heritageClauses?.some(({ token }) => token === ts.SyntaxKind.ExtendsKeyword) ||
      ts.getDecorators(owner)?.length ||
      owner.members.some(
        (member) =>
          ts.isClassStaticBlockDeclaration(member) ||
          (ts.canHaveModifiers(member) &&
            ts.getModifiers(member)?.some(({ kind }) => kind === ts.SyntaxKind.StaticKeyword) &&
            (!ts.isMethodDeclaration(member) ||
              !ts.isIdentifier(member.name) ||
              !!ts.getDecorators(member)?.length)),
      )
    )
      return false;
    const unsafeThis = (node: ts.Node): true | undefined => {
      if (
        node.kind === ts.SyntaxKind.ThisKeyword &&
        ts.isExpression(node) &&
        !this.#directMethodCall(node)
      )
        return true;
      return node.forEachChild(unsafeThis);
    };
    return (
      unsafeThis(owner) !== true &&
      this.#references(owner).every(
        (site) => this.#directMethodCall(site) || this.#renderedClassValue(site),
      )
    );
  }

  #references(declaration: ts.Declaration): readonly ts.Identifier[] {
    this.#valueReferences ??= this.#indexValueReferences();
    return this.#valueReferences.get(declaration) ?? [];
  }

  #indexValueReferences(): ReadonlyMap<ts.Declaration, readonly ts.Identifier[]> {
    const references = new Map<ts.Declaration, ts.Identifier[]>();
    const visit = (node: ts.Node): void => {
      if (ts.isTypeNode(node) || ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
        return;
      if (ts.isIdentifier(node)) {
        const owner = this.#declaration(node);
        if (
          owner !== undefined &&
          (ts.isClassDeclaration(owner) ||
            ts.isFunctionDeclaration(owner) ||
            (ts.isVariableDeclaration(owner) &&
              TypeScriptBrowserCalls.callable(owner.initializer))) &&
          node !== owner.name
        ) {
          const sites = references.get(owner) ?? [];
          sites.push(node);
          references.set(owner, sites);
        }
      }
      node.forEachChild(visit);
    };
    for (const source of this.#sources) visit(source);
    return references;
  }

  #renderedClassValue(value: ts.Identifier): boolean {
    const property = value.parent;
    if (ts.isJsxExpression(property) && ts.isJsxAttribute(property.parent)) {
      const { name, parent } = property.parent;
      const element = parent.parent;
      return this.#classConsumer(element.tagName, name.getText());
    }
    if (
      !ts.isPropertyAssignment(property) ||
      property.initializer !== value ||
      (!ts.isIdentifier(property.name) && !ts.isStringLiteral(property.name))
    )
      return false;
    const options = property.parent;
    const factory = options.parent;
    if (
      !ts.isObjectLiteralExpression(options) ||
      !ts.isCallExpression(factory) ||
      factory.arguments[1] !== options
    )
      return false;
    const element = this.reactElement(factory);
    return element !== undefined && this.#classConsumer(element.component, property.name.text);
  }

  #classConsumer(type: ts.Node, name: string): boolean {
    if (['children', 'key', 'ref'].includes(name)) return false;
    const component = this.component(type);
    const props = component?.parameters[0]?.name;
    if (component === undefined || props === undefined || !ts.isObjectBindingPattern(props))
      return false;
    const bindings = props.elements.filter((element) => this.#propName(element) === name);
    const [binding] = bindings;
    const readsArguments = (node: ts.Node): true | undefined =>
      ts.isIdentifier(node) && node.text === 'arguments' ? true : node.forEachChild(readsArguments);
    return (
      binding !== undefined &&
      bindings.length === 1 &&
      binding.initializer === undefined &&
      binding.dotDotDotToken === undefined &&
      !props.elements.some(
        ({ propertyName }) => propertyName !== undefined && ts.isComputedPropertyName(propertyName),
      ) &&
      readsArguments(component) !== true &&
      this.#isUnwrittenProp(binding, component) &&
      this.#uses(component, binding, (site) => this.#directMethodCall(site))
    );
  }

  /** Resolves TanStack's possible dispatch to the exact mutationFn in the hook options. */
  public mutation(call: ts.CallExpression): SuppliedCallback | undefined {
    const access = call.expression;
    if (
      !ts.isPropertyAccessExpression(access) ||
      !['mutate', 'mutateAsync'].includes(access.name.text) ||
      !ts.isIdentifier(access.expression)
    )
      return undefined;
    const variable = this.#checker.getSymbolAtLocation(access.expression)?.valueDeclaration;
    if (
      variable === undefined ||
      !ts.isVariableDeclaration(variable) ||
      !ts.isVariableDeclarationList(variable.parent) ||
      (variable.parent.flags & ts.NodeFlags.Const) === 0 ||
      !ts.isVariableStatement(variable.parent.parent) ||
      !ts.isBlock(variable.parent.parent.parent) ||
      !TypeScriptBrowserCalls.callable(variable.parent.parent.parent.parent) ||
      variable.getStart() >= call.getStart()
    )
      return undefined;
    const hook = variable.initializer;
    if (hook === undefined || !ts.isCallExpression(hook) || !ts.isIdentifier(hook.expression))
      return undefined;
    const imported = this.#externalImport(hook.expression, queryPackage, 'useMutation');
    if (imported === undefined) return undefined;
    const dependency = this.#dependencyPin(imported.getSourceFile(), queryPackage, '5.108.4');
    const [options] = hook.arguments;
    if (
      dependency === undefined ||
      options === undefined ||
      !ts.isObjectLiteralExpression(options) ||
      !this.#uses(variable.parent.parent.parent, variable, (site) => {
        const member = site.parent;
        if (!ts.isPropertyAccessExpression(member) || member.expression !== site) return false;
        const outer = member.parent;
        const invocation = ts.isCallExpression(outer) && outer.expression === member;
        return invocation
          ? mutationMethods.has(member.name.text)
          : mutationState.has(member.name.text);
      })
    )
      return undefined;
    const option = this.#property(options, 'mutationFn');
    const callback =
      option === undefined ? undefined : TypeScriptFlowExpressions.unwrap(option.initializer);
    return TypeScriptBrowserCalls.callable(callback)
      ? { callable: callback, evidence: [imported, dependency, hook] }
      : undefined;
  }

  #externalImport(
    name: ts.Identifier,
    packageName: string,
    exportName: string,
  ): ts.ImportDeclaration | undefined {
    const alias = this.#checker.getSymbolAtLocation(name)?.declarations;
    const [entry] = alias ?? [];
    if (
      alias?.length !== 1 ||
      entry === undefined ||
      !ts.isImportSpecifier(entry) ||
      entry.isTypeOnly ||
      (entry.propertyName ?? entry.name).text !== exportName ||
      entry.parent.parent.isTypeOnly
    )
      return undefined;
    const declaration = entry.parent.parent.parent;
    if (!ts.isImportDeclaration(declaration)) return undefined;
    const specifier = declaration.moduleSpecifier;
    return ts.isStringLiteral(specifier) &&
      specifier.text === packageName &&
      this.#checker.getSymbolAtLocation(specifier) === undefined
      ? declaration
      : undefined;
  }

  #dependencyPin(
    source: ts.SourceFile,
    packageName: string,
    version: string,
  ): ts.PropertyAssignment | undefined {
    const [statement] = this.#manifest(source)?.statements ?? [];
    if (statement === undefined || !ts.isExpressionStatement(statement)) return undefined;
    const dependencies = this.#property(statement.expression, 'dependencies');
    const pin = dependencies && this.#property(dependencies.initializer, packageName);
    return pin !== undefined &&
      ts.isStringLiteral(pin.initializer) &&
      pin.initializer.text === version
      ? pin
      : undefined;
  }

  #property(node: ts.Expression, name: string): ts.PropertyAssignment | undefined {
    if (!ts.isObjectLiteralExpression(node)) return undefined;
    let found: ts.PropertyAssignment | undefined;
    for (const property of node.properties) {
      if (!ts.isPropertyAssignment(property) || ts.isComputedPropertyName(property.name))
        return undefined;
      if (
        (!ts.isIdentifier(property.name) && !ts.isStringLiteral(property.name)) ||
        property.name.text !== name
      )
        continue;
      if (found !== undefined) return undefined;
      found = property;
    }
    return found;
  }

  #propBinding(node: ts.Identifier, use: BrowserComponentProps): ts.BindingElement | undefined {
    const binding = this.#checker.getSymbolAtLocation(node)?.valueDeclaration;
    return binding !== undefined &&
      ts.isBindingElement(binding) &&
      binding.initializer === undefined &&
      ts.isObjectBindingPattern(binding.parent) &&
      use.component.parameters[0]?.name === binding.parent
      ? binding
      : undefined;
  }

  #propName(binding: ts.BindingElement): string | undefined {
    const name = binding.propertyName ?? binding.name;
    return ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined;
  }

  #uses(
    scope: ts.Node,
    binding: ts.BindingElement | ts.VariableDeclaration,
    allowed: (site: ts.Identifier) => boolean,
  ): boolean {
    if (!ts.isIdentifier(binding.name)) return false;
    const { text } = binding.name;
    const unsafe = (node: ts.Node): boolean | undefined => {
      if (ts.isIdentifier(node) && node.text === text) {
        const symbol = this.#valueSymbol(node);
        if (symbol?.valueDeclaration === binding && node !== binding.name && !allowed(node))
          return true;
      }
      return node.forEachChild(unsafe);
    };
    return unsafe(scope) !== true;
  }
}
