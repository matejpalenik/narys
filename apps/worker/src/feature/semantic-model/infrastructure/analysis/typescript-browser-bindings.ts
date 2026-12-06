import ts from 'typescript';
import { TypeScriptBrowserCalls, type BrowserCallable } from './typescript-browser-calls';
import { TypeScriptFlowExpressions } from './typescript-flow-expressions';

type JsxElement = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

/** Source occurrence that supplies a component's own props. */
export interface BrowserComponentProps {
  readonly component: BrowserCallable;
  readonly element: JsxElement;
}

interface SuppliedCallback {
  readonly callable: BrowserCallable;
  readonly evidence: readonly ts.Node[];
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
  constructor(
    private readonly checker: ts.TypeChecker,
    private readonly manifest: (source: ts.SourceFile) => ts.SourceFile | undefined,
  ) {}

  /** Finds an actual children outlet in a checked rendered component. */
  childrenOutlet(expression: ts.Expression, use: BrowserComponentProps): ts.Node | undefined {
    const node = TypeScriptFlowExpressions.unwrap(expression);
    if (ts.isIdentifier(node)) {
      const binding = this.propBinding(node, use);
      return binding !== undefined &&
        binding.dotDotDotToken === undefined &&
        this.propName(binding) === 'children' &&
        this.uses(use.component.body, binding, (site) => ts.isJsxExpression(site.parent))
        ? node
        : undefined;
    }
    if (
      !ts.isJsxSelfClosingElement(node) ||
      !ts.isIdentifier(node.tagName) ||
      !/^[a-z]/u.test(node.tagName.text) ||
      !this.safeChildProperties(use.element)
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
    const binding = this.propBinding(value, use);
    if (binding?.dotDotDotToken === undefined || !ts.isObjectBindingPattern(binding.parent))
      return undefined;
    return binding.parent.elements.every((item) => {
      const name = this.propName(item);
      return name !== undefined && name !== 'children';
    }) && this.uses(use.component.body, binding, (site) => site === value)
      ? spread
      : undefined;
  }

  private safeChildProperties(element: JsxElement): boolean {
    return element.attributes.properties.every(
      (prop) => ts.isJsxAttribute(prop) && prop.name.getText() !== 'dangerouslySetInnerHTML',
    );
  }

  /** Resolves a direct call of a destructured prop to the callback actually supplied at this use. */
  callbackProp(call: ts.CallExpression, use: BrowserComponentProps): SuppliedCallback | undefined {
    const name = call.expression;
    if (!ts.isIdentifier(name)) return undefined;
    const binding = this.propBinding(name, use);
    if (
      binding === undefined ||
      binding.dotDotDotToken !== undefined ||
      !this.uses(
        use.component.body,
        binding,
        (site) => ts.isCallExpression(site.parent) && site.parent.expression === site,
      )
    )
      return undefined;
    const propertyName = this.propName(binding);
    if (propertyName === undefined) return undefined;
    for (const prop of [...use.element.attributes.properties].reverse()) {
      if (ts.isJsxSpreadAttribute(prop)) return undefined;
      if (prop.name.getText() !== propertyName) continue;
      const value = prop.initializer;
      const callback =
        value !== undefined && ts.isJsxExpression(value) && value.expression !== undefined
          ? TypeScriptFlowExpressions.unwrap(value.expression)
          : undefined;
      return TypeScriptBrowserCalls.callable(callback)
        ? { callable: callback, evidence: [binding, prop] }
        : undefined;
    }
    return undefined;
  }

  /** Resolves TanStack's possible dispatch to the exact mutationFn in the hook options. */
  mutation(call: ts.CallExpression): SuppliedCallback | undefined {
    const access = call.expression;
    if (
      !ts.isPropertyAccessExpression(access) ||
      !['mutate', 'mutateAsync'].includes(access.name.text) ||
      !ts.isIdentifier(access.expression)
    )
      return undefined;
    const variable = this.checker.getSymbolAtLocation(access.expression)?.valueDeclaration;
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
    const imported = this.useMutationImport(hook.expression);
    if (imported === undefined) return undefined;
    const dependency = this.queryDependency(this.manifest(imported.getSourceFile()));
    const [options] = hook.arguments;
    if (
      dependency === undefined ||
      options === undefined ||
      !ts.isObjectLiteralExpression(options) ||
      !this.uses(variable.parent.parent.parent, variable, (site) => {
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
    const option = this.property(options, 'mutationFn');
    const callback =
      option === undefined ? undefined : TypeScriptFlowExpressions.unwrap(option.initializer);
    return TypeScriptBrowserCalls.callable(callback)
      ? { callable: callback, evidence: [imported, dependency, hook] }
      : undefined;
  }

  private useMutationImport(name: ts.Identifier): ts.ImportDeclaration | undefined {
    const alias = this.checker.getSymbolAtLocation(name)?.declarations;
    const [entry] = alias ?? [];
    if (
      alias?.length !== 1 ||
      entry === undefined ||
      !ts.isImportSpecifier(entry) ||
      entry.isTypeOnly ||
      (entry.propertyName ?? entry.name).text !== 'useMutation' ||
      entry.parent.parent.isTypeOnly
    )
      return undefined;
    const declaration = entry.parent.parent.parent;
    if (!ts.isImportDeclaration(declaration)) return undefined;
    const specifier = declaration.moduleSpecifier;
    return ts.isStringLiteral(specifier) &&
      specifier.text === queryPackage &&
      this.checker.getSymbolAtLocation(specifier) === undefined
      ? declaration
      : undefined;
  }

  private queryDependency(manifest: ts.SourceFile | undefined): ts.PropertyAssignment | undefined {
    const [statement] = manifest?.statements ?? [];
    if (statement === undefined || !ts.isExpressionStatement(statement)) return undefined;
    const dependencies = this.property(statement.expression, 'dependencies');
    const pin = dependencies && this.property(dependencies.initializer, queryPackage);
    return pin !== undefined &&
      ts.isStringLiteral(pin.initializer) &&
      pin.initializer.text === '5.108.4'
      ? pin
      : undefined;
  }

  private property(node: ts.Expression, name: string): ts.PropertyAssignment | undefined {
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

  private propBinding(
    node: ts.Identifier,
    use: BrowserComponentProps,
  ): ts.BindingElement | undefined {
    const binding = this.checker.getSymbolAtLocation(node)?.valueDeclaration;
    return binding !== undefined &&
      ts.isBindingElement(binding) &&
      binding.initializer === undefined &&
      ts.isObjectBindingPattern(binding.parent) &&
      use.component.parameters[0]?.name === binding.parent
      ? binding
      : undefined;
  }

  private propName(binding: ts.BindingElement): string | undefined {
    const name = binding.propertyName ?? binding.name;
    return ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined;
  }

  private uses(
    scope: ts.Node,
    binding: ts.BindingElement | ts.VariableDeclaration,
    allowed: (site: ts.Identifier) => boolean,
  ): boolean {
    if (!ts.isIdentifier(binding.name)) return false;
    const { text } = binding.name;
    const unsafe = (node: ts.Node): boolean | undefined => {
      if (ts.isIdentifier(node) && node.text === text) {
        const symbol = ts.isShorthandPropertyAssignment(node.parent)
          ? this.checker.getShorthandAssignmentValueSymbol(node.parent)
          : this.checker.getSymbolAtLocation(node);
        if (symbol?.valueDeclaration === binding && node !== binding.name && !allowed(node))
          return true;
      }
      return node.forEachChild(unsafe);
    };
    return unsafe(scope) !== true;
  }
}
