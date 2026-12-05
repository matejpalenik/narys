import ts from 'typescript';

/** Source evaluation order for the expression forms handled by the control-flow adapter. */
export class TypeScriptFlowExpressions {
  private constructor() {}

  static unwrap(expression: ts.Expression): ts.Expression {
    while (ts.isParenthesizedExpression(expression)) expression = expression.expression;
    return expression;
  }

  static operands(expression: ts.Expression): readonly ts.Expression[] | undefined {
    const node = this.unwrap(expression);
    if (
      ts.isIdentifier(node) ||
      ts.isLiteralExpression(node) ||
      node.kind === ts.SyntaxKind.ThisKeyword ||
      node.kind === ts.SyntaxKind.NullKeyword ||
      node.kind === ts.SyntaxKind.TrueKeyword ||
      node.kind === ts.SyntaxKind.FalseKeyword
    )
      return [];
    if (ts.isPropertyAccessExpression(node) && !ts.isPropertyAccessChain(node))
      return [node.expression];
    if ((ts.isCallExpression(node) && !ts.isCallChain(node)) || ts.isNewExpression(node))
      return [node.expression, ...(node.arguments ?? [])];
    if (ts.isAwaitExpression(node)) return [node.expression];
    if (ts.isConditionalExpression(node)) return [node.condition, node.whenTrue, node.whenFalse];
    if (ts.isObjectLiteralExpression(node)) {
      const members: ts.Expression[] = [];
      for (const property of node.properties) {
        if (
          ts.isShorthandPropertyAssignment(property) &&
          property.objectAssignmentInitializer === undefined
        )
          members.push(property.name);
        else if (ts.isPropertyAssignment(property) && !ts.isComputedPropertyName(property.name))
          members.push(property.initializer);
        else return undefined;
      }
      return members;
    }
    if (ts.isTemplateExpression(node))
      return node.templateSpans.map(({ expression }) => expression);
    if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
      if (node.operator === ts.SyntaxKind.ExclamationToken || this.localUpdate(node))
        return [node.operand];
      return undefined;
    }
    if (ts.isBinaryExpression(node)) {
      const operator = node.operatorToken.kind;
      if (operator === ts.SyntaxKind.EqualsToken)
        return ts.isIdentifier(node.left) ? [node.right] : undefined;
      if (
        operator === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        operator === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
        this.relationalOperator(operator)
      )
        return [node.left, node.right];
    }
    return undefined;
  }

  /** Exposes an operation when ECMAScript can invoke user code or raise an exception. */
  static mayThrow(node: ts.Expression): boolean {
    return (
      ts.isCallExpression(node) ||
      ts.isNewExpression(node) ||
      ts.isAwaitExpression(node) ||
      ts.isPropertyAccessExpression(node) ||
      ts.isTemplateExpression(node) ||
      this.localUpdate(node) ||
      (ts.isBinaryExpression(node) &&
        (node.operatorToken.kind === ts.SyntaxKind.EqualsToken ||
          this.relationalOperator(node.operatorToken.kind)))
    );
  }

  private static relationalOperator(kind: ts.SyntaxKind): boolean {
    return (
      kind === ts.SyntaxKind.LessThanToken ||
      kind === ts.SyntaxKind.LessThanEqualsToken ||
      kind === ts.SyntaxKind.GreaterThanToken ||
      kind === ts.SyntaxKind.GreaterThanEqualsToken ||
      kind === ts.SyntaxKind.InstanceOfKeyword
    );
  }

  static localUpdate(node: ts.Expression): boolean {
    return (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken ||
        node.operator === ts.SyntaxKind.MinusMinusToken) &&
      ts.isIdentifier(node.operand)
    );
  }
}
