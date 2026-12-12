import ts from 'typescript';

/** Evaluates supported literal expressions without executing source. */
export class TypeScriptLiteralTruth {
  static readonly #maxConditionNodes = 64;
  private constructor() {}

  public static of(expression: ts.Expression): boolean | undefined {
    let node = expression;
    while (ts.isParenthesizedExpression(node)) node = node.expression;
    if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword)
      return node.kind === ts.SyntaxKind.TrueKeyword;
    if (ts.isStringLiteralLike(node)) return node.text.length > 0;
    if (node.kind === ts.SyntaxKind.NullKeyword) return false;
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
      const truth = TypeScriptLiteralTruth.of(node.operand);
      return truth === undefined ? undefined : !truth;
    }
    return undefined;
  }

  /** Checks the result of a bounded compound condition when it completes. */
  public static condition(expression: ts.Expression): boolean | undefined {
    let remaining = TypeScriptLiteralTruth.#maxConditionNodes;
    const check = (input: ts.Expression): boolean | undefined => {
      if (remaining <= 0) return undefined;
      remaining -= 1;
      let node = input;
      while (ts.isParenthesizedExpression(node)) node = node.expression;
      if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
        const truth = check(node.operand);
        return truth === undefined ? undefined : !truth;
      }
      if (ts.isConditionalExpression(node)) {
        const test = check(node.condition);
        if (test !== undefined) return check(test ? node.whenTrue : node.whenFalse);
        const consequent = check(node.whenTrue);
        return consequent !== undefined && consequent === check(node.whenFalse)
          ? consequent
          : undefined;
      }
      if (ts.isBinaryExpression(node)) {
        const operator = node.operatorToken.kind;
        if (
          operator === ts.SyntaxKind.AmpersandAmpersandToken ||
          operator === ts.SyntaxKind.BarBarToken
        ) {
          const shortCircuit = operator === ts.SyntaxKind.BarBarToken;
          const left = check(node.left);
          if (left === shortCircuit) return shortCircuit;
          const right = check(node.right);
          return left !== undefined || right === shortCircuit ? right : undefined;
        }
      }
      return TypeScriptLiteralTruth.of(node);
    };
    return check(expression);
  }
}
