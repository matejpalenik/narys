import ts from 'typescript';
import { TypeScriptFlowExpressions, type FlowExpression } from './typescript-flow-expressions';

const numericComparisons: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
]);

/** Proves primitive number operations using the local declaration and each write in its closure. */
export class TypeScriptNumericLocals {
  readonly #declarations: Map<ts.Symbol, ts.VariableDeclaration> = new Map<
    ts.Symbol,
    ts.VariableDeclaration
  >();
  readonly #checker: Pick<ts.TypeChecker, 'getSymbolAtLocation'>;

  public constructor(body: ts.Block, checker: Pick<ts.TypeChecker, 'getSymbolAtLocation'>) {
    this.#checker = checker;

    for (const statement of body.statements) {
      if (
        !ts.isVariableStatement(statement) ||
        (statement.declarationList.flags & ts.NodeFlags.Let) === 0
      )
        continue;
      for (const declaration of statement.declarationList.declarations) {
        const { name, initializer } = declaration;
        if (
          !ts.isIdentifier(name) ||
          initializer === undefined ||
          !ts.isNumericLiteral(initializer)
        )
          continue;
        const symbol = checker.getSymbolAtLocation(name);
        if (symbol !== undefined) this.#declarations.set(symbol, declaration);
      }
    }
    if (this.#declarations.size > 0) this.#checkWrites(body);
  }

  /** Checks whether the operation has no coercion hooks or failing variable write. */
  public provesNoException(node: FlowExpression): boolean {
    if (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      TypeScriptFlowExpressions.localUpdate(node)
    )
      return this.#isNumber(node.operand);
    return (
      ts.isBinaryExpression(node) &&
      numericComparisons.has(node.operatorToken.kind) &&
      this.#isNumber(node.left) &&
      this.#isNumber(node.right)
    );
  }

  #isNumber(expression: ts.Expression): boolean {
    const node = TypeScriptFlowExpressions.unwrap(expression);
    if (ts.isNumericLiteral(node)) return true;
    if (!ts.isIdentifier(node)) return false;
    const symbol = this.#checker.getSymbolAtLocation(node);
    const declaration = symbol === undefined ? undefined : this.#declarations.get(symbol);
    return declaration !== undefined && node.getStart() >= declaration.getEnd();
  }

  #checkWrites(node: ts.Node): void {
    if (this.#declarations.size === 0) return;
    if (ts.isCallExpression(node)) {
      if (this.#mayCallDirectEval(node.expression)) this.#declarations.clear();
    } else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    ) {
      this.#withholdWrites(node.left);
    } else if (
      (ts.isForOfStatement(node) || ts.isForInStatement(node)) &&
      !ts.isVariableDeclarationList(node.initializer)
    ) {
      this.#withholdWrites(node.initializer);
    }
    ts.forEachChild(node, (child) => this.#checkWrites(child));
  }

  #mayCallDirectEval(target: ts.Expression): boolean {
    // These wrappers erase to the same callable reference in the emitted JavaScript.
    while (
      ts.isParenthesizedExpression(target) ||
      ts.isAsExpression(target) ||
      ts.isTypeAssertionExpression(target) ||
      ts.isNonNullExpression(target) ||
      ts.isSatisfiesExpression(target) ||
      ts.isExpressionWithTypeArguments(target)
    ) {
      target = target.expression;
    }
    return ts.isIdentifier(target) && target.text === 'eval';
  }

  #withholdWrites(node: ts.Node): void {
    if (ts.isIdentifier(node)) {
      const symbol = this.#checker.getSymbolAtLocation(node);
      if (symbol !== undefined) this.#declarations.delete(symbol);
    }
    ts.forEachChild(node, (child) => this.#withholdWrites(child));
  }
}
