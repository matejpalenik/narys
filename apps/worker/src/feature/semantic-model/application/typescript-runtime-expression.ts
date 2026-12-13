import ts from 'typescript';

/** Removes syntax that preserves the expression's runtime value. */
export class TypeScriptRuntimeExpression {
  private constructor() {}

  public static unwrap(node: ts.Expression): ts.Expression {
    let inner = TypeScriptRuntimeExpression.wrapperOperand(node);
    while (inner !== undefined) {
      node = inner;
      inner = TypeScriptRuntimeExpression.wrapperOperand(node);
    }
    return node;
  }

  public static wrapperOperand(node: ts.Node): ts.Expression | undefined {
    return ts.isParenthesizedExpression(node) ||
      ts.isAssertionExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isExpressionWithTypeArguments(node)
      ? node.expression
      : undefined;
  }
}
