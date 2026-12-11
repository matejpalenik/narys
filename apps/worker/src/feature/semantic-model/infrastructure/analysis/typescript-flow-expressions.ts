import ts from 'typescript';

/** Includes the evaluation of a spread property within its surrounding object expression. */
export type FlowExpression = ts.Expression | ts.SpreadAssignment;

/** Source evaluation order for the expression forms handled by the control-flow adapter. */
export class TypeScriptFlowExpressions {
  private constructor() {}

  public static unwrap(expression: ts.Expression): ts.Expression;
  public static unwrap(expression: FlowExpression): FlowExpression;
  public static unwrap(expression: FlowExpression): FlowExpression {
    while (ts.isParenthesizedExpression(expression)) expression = expression.expression;
    return expression;
  }

  /** Evaluates the truth of a supported literal condition without running source code. */
  public static literalTruth(expression: ts.Expression): boolean | undefined {
    const node = this.unwrap(expression);
    if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword)
      return node.kind === ts.SyntaxKind.TrueKeyword;
    if (ts.isStringLiteralLike(node)) return node.text.length > 0;
    if (node.kind === ts.SyntaxKind.NullKeyword) return false;
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
      const truth = this.literalTruth(node.operand);
      return truth === undefined ? undefined : !truth;
    }
    return undefined;
  }

  public static operands(expression: FlowExpression): readonly FlowExpression[] | undefined {
    const node = this.unwrap(expression);
    if (
      ts.isIdentifier(node) ||
      ts.isLiteralExpression(node) ||
      ts.isArrowFunction(node) ||
      ts.isFunctionExpression(node) ||
      ts.isOmittedExpression(node) ||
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
    if (ts.isSpreadAssignment(node) || ts.isSpreadElement(node)) return [node.expression];
    if (ts.isArrayLiteralExpression(node)) return node.elements;
    if (ts.isConditionalExpression(node)) return [node.condition, node.whenTrue, node.whenFalse];
    if (ts.isObjectLiteralExpression(node)) {
      const members: FlowExpression[] = [];
      for (const property of node.properties) {
        if (
          ts.isShorthandPropertyAssignment(property) &&
          property.objectAssignmentInitializer === undefined
        )
          members.push(property.name);
        else if (ts.isPropertyAssignment(property) && !ts.isComputedPropertyName(property.name))
          members.push(property.initializer);
        else if (ts.isSpreadAssignment(property)) members.push(property);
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
        TypeScriptFlowExpressions.#relationalOperator(operator)
      )
        return [node.left, node.right];
    }
    return undefined;
  }

  /** Exposes an operation when ECMAScript can invoke user code or raise an exception. */
  public static mayThrow(node: FlowExpression): boolean {
    return (
      ts.isCallExpression(node) ||
      ts.isNewExpression(node) ||
      ts.isAwaitExpression(node) ||
      ts.isSpreadAssignment(node) ||
      ts.isSpreadElement(node) ||
      ts.isPropertyAccessExpression(node) ||
      ts.isTemplateExpression(node) ||
      this.localUpdate(node) ||
      (ts.isBinaryExpression(node) &&
        (node.operatorToken.kind === ts.SyntaxKind.EqualsToken ||
          TypeScriptFlowExpressions.#relationalOperator(node.operatorToken.kind)))
    );
  }

  static #relationalOperator(kind: ts.SyntaxKind): boolean {
    return (
      kind === ts.SyntaxKind.LessThanToken ||
      kind === ts.SyntaxKind.LessThanEqualsToken ||
      kind === ts.SyntaxKind.GreaterThanToken ||
      kind === ts.SyntaxKind.GreaterThanEqualsToken ||
      kind === ts.SyntaxKind.InstanceOfKeyword
    );
  }

  static #accessesMember(
    node: ts.Node,
    receiver: ts.Expression,
  ): node is ts.PropertyAccessExpression | ts.ElementAccessExpression {
    return (
      (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) &&
      node.expression === receiver
    );
  }

  /** Checks whether a member expression supplies the target of an update. */
  public static writesMember(first: ts.Expression): boolean {
    let subject = first;
    while (true) {
      const outer = subject.parent;
      if (
        TypeScriptFlowExpressions.#accessesMember(outer, subject) ||
        ((ts.isParenthesizedExpression(outer) ||
          ts.isAsExpression(outer) ||
          ts.isNonNullExpression(outer) ||
          ts.isTypeAssertionExpression(outer) ||
          ts.isSatisfiesExpression(outer)) &&
          outer.expression === subject)
      )
        subject = outer;
      else break;
    }
    const parent = subject.parent;
    return (
      (ts.isBinaryExpression(parent) &&
        parent.left === subject &&
        parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment) ||
      ts.isDeleteExpression(parent) ||
      ((ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) &&
        (parent.operator === ts.SyntaxKind.PlusPlusToken ||
          parent.operator === ts.SyntaxKind.MinusMinusToken))
    );
  }

  public static localUpdate(node: FlowExpression): boolean {
    return (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken ||
        node.operator === ts.SyntaxKind.MinusMinusToken) &&
      ts.isIdentifier(node.operand)
    );
  }
}
