import ts from 'typescript';

/** Removes syntax that preserves the expression's runtime value. */
export class TypeScriptRuntimeExpression {
  private constructor() {}

  public static unwrap(node: ts.Expression): ts.Expression {
    while (
      ts.isParenthesizedExpression(node) ||
      ts.isAssertionExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isExpressionWithTypeArguments(node)
    )
      node = node.expression;
    return node;
  }
}
