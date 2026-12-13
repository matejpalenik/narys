import ts from 'typescript';
import { TypeScriptRuntimeExpression } from './typescript-runtime-expression';

/** Evaluates supported literal expressions without executing source. */
export class TypeScriptLiteralTruth {
  private constructor() {}

  public static of(expression: ts.Expression): boolean | undefined {
    const node = TypeScriptRuntimeExpression.unwrap(expression);
    if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword)
      return node.kind === ts.SyntaxKind.TrueKeyword;
    if (ts.isStringLiteralLike(node)) return node.text.length > 0;
    if (node.kind === ts.SyntaxKind.NullKeyword) return false;
    if (
      ts.isPrefixUnaryExpression(node) &&
      (node.operator === ts.SyntaxKind.MinusToken || node.operator === ts.SyntaxKind.PlusToken)
    ) {
      const operand = TypeScriptRuntimeExpression.unwrap(node.operand);
      if (node.operator === ts.SyntaxKind.PlusToken && ts.isBigIntLiteral(operand))
        return undefined;
      return TypeScriptLiteralTruth.#numeric(operand);
    }
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
      const truth = TypeScriptLiteralTruth.of(node.operand);
      return truth === undefined ? undefined : !truth;
    }
    return TypeScriptLiteralTruth.#numeric(node);
  }

  static #numeric(node: ts.Expression): boolean | undefined {
    if (ts.isNumericLiteral(node)) return Number(node.text) !== 0;
    if (ts.isBigIntLiteral(node)) return Number(node.text.slice(0, -1)) !== 0;
    return undefined;
  }
}
