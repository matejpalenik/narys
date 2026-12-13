import ts from 'typescript';
import { TypeScriptExpressionValue } from '../../application/typescript-expression-value';
import { TypeScriptRuntimeExpression } from '../../application/typescript-runtime-expression';

export type DeclarationIdentity = ts.Declaration | ts.Symbol;
export type MemberAccess = ts.PropertyAccessExpression | ts.ElementAccessExpression;

/** Resolves source references and property keys against the checked program. */
export class TypeScriptValueReferences {
  static readonly #maxAliases = 64;
  readonly #checker: ts.TypeChecker;

  public constructor(checker: ts.TypeChecker) {
    this.#checker = checker;
  }

  public static isValueUse(node: ts.Expression): boolean {
    const context = node.parent;
    return (
      ts.isShorthandPropertyAssignment(context) ||
      (!('name' in context && context.name === node) &&
        !('propertyName' in context && context.propertyName === node))
    );
  }

  public static wrappedUse(node: ts.Expression): ts.Expression {
    let value = node;
    while (
      TypeScriptRuntimeExpression.wrapperOperand(value.parent) === value &&
      ts.isExpression(value.parent)
    )
      value = value.parent;
    return value;
  }

  public symbol(value: ts.Expression): ts.Symbol | undefined {
    let symbol: ts.Symbol | undefined;
    if (ts.isIdentifier(value)) {
      symbol =
        ts.isShorthandPropertyAssignment(value.parent) && value.parent.name === value
          ? this.#checker.getShorthandAssignmentValueSymbol(value.parent)
          : this.#checker.getSymbolAtLocation(value);
    } else if (ts.isPropertyAccessExpression(value)) {
      symbol = this.#checker.getSymbolAtLocation(value.name);
    } else if (ts.isElementAccessExpression(value)) {
      const name = this.accessKey(value);
      if (name !== undefined)
        symbol = this.#checker.getPropertyOfType(
          this.#checker.getTypeAtLocation(value.expression),
          name,
        );
    }
    return symbol === undefined ? undefined : this.#unaliased(symbol);
  }

  public identity(symbol: ts.Symbol): DeclarationIdentity {
    const source = this.#unaliased(symbol);
    // The checker can issue a transient symbol for an instantiated type.
    return source.valueDeclaration ?? source.declarations?.[0] ?? source;
  }

  public sameDeclaration(member: ts.Symbol | undefined, target: ts.Symbol): boolean {
    return (
      member !== undefined &&
      (this.identity(member) === this.identity(target) ||
        member.declarations?.some(
          (declaration) => target.declarations?.includes(declaration) === true,
        ) === true)
    );
  }

  public constantOrigin(expression: ts.Expression): ts.Expression {
    let node = TypeScriptRuntimeExpression.unwrap(expression);
    const seen = new Set<ts.Node>();
    while (ts.isIdentifier(node) && seen.size < TypeScriptValueReferences.#maxAliases) {
      const declaration = this.symbol(node)?.valueDeclaration;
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

  public accessKey(node: MemberAccess): string | undefined {
    return ts.isPropertyAccessExpression(node) ? node.name.text : this.key(node.argumentExpression);
  }

  public propertyKey(node: ts.PropertyName | ts.BindingName | undefined): string | undefined {
    if (node === undefined) return undefined;
    if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) return node.text;
    if (ts.isComputedPropertyName(node)) return this.key(node.expression);
    return ts.isStringLiteralLike(node) || ts.isNumericLiteral(node) ? this.key(node) : undefined;
  }

  public key(expression: ts.Expression | undefined): string | undefined {
    if (expression === undefined) return undefined;
    const value = TypeScriptExpressionValue.of(this.constantOrigin(expression)).primitive;
    return value === undefined ? undefined : String(value.value);
  }

  #unaliased(symbol: ts.Symbol): ts.Symbol {
    return (symbol.flags & ts.SymbolFlags.Alias) === 0
      ? symbol
      : this.#checker.getAliasedSymbol(symbol);
  }
}
