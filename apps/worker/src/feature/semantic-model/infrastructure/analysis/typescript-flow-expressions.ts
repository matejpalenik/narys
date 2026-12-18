import type { FlowChecker } from './typescript-body-dependencies';
import ts from 'typescript';
import { TypeScriptLiteralTruth } from '../../application/typescript-literal-truth';

/** Includes the evaluation of a spread property within its surrounding object expression. */
export type FlowExpression = ts.Expression | ts.SpreadAssignment;
export type ChainStep = ts.PropertyAccessChain | ts.ElementAccessChain | ts.CallChain;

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
    return TypeScriptLiteralTruth.of(expression);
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
    if (ts.isPropertyAccessExpression(node) || ts.isTypeOfExpression(node))
      return [node.expression];
    if (ts.isElementAccessExpression(node)) return [node.expression, node.argumentExpression];
    if (ts.isCallExpression(node) || ts.isNewExpression(node))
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
      if (this.compoundUpdate(node)) return [node.left, node.right];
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

  public static chain(node: ts.Node): node is ChainStep {
    return ts.isPropertyAccessChain(node) || ts.isElementAccessChain(node) || ts.isCallChain(node);
  }

  /** A local parameter called undefined can hold any value. */
  public static globalUndefined(node: ts.Expression, checker: FlowChecker): boolean {
    if (!ts.isIdentifier(node) || node.text !== 'undefined') return false;
    const symbol = checker.getSymbolAtLocation(node);
    return symbol !== undefined && checker.isUndefinedSymbol(symbol);
  }

  /** A skipped chain yields undefined. Resolve only tests with no further effectful operands. */
  public static skippedTest(
    expression: ts.Expression,
    checker: FlowChecker,
  ): { chain: ChainStep; result: boolean } | undefined {
    const node = this.unwrap(expression);
    if (this.chain(node)) return { chain: node, result: false };
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
      const inner = this.skippedTest(node.operand, checker);
      return inner && { chain: inner.chain, result: !inner.result };
    }
    if (!ts.isBinaryExpression(node)) return undefined;
    const operator = node.operatorToken.kind;
    if (
      operator !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
      operator !== ts.SyntaxKind.ExclamationEqualsEqualsToken
    )
      return undefined;
    const left = this.unwrap(node.left);
    const right = this.unwrap(node.right);
    const [value, constant] =
      this.chain(left) || ts.isTypeOfExpression(left) ? [left, right] : [right, left];
    const absent = this.globalUndefined(constant, checker);
    if (!absent && this.literalTruth(constant) === undefined) return undefined;
    const chain = ts.isTypeOfExpression(value) ? this.unwrap(value.expression) : value;
    if (!this.chain(chain)) return undefined;
    const equal = ts.isTypeOfExpression(value)
      ? ts.isStringLiteralLike(constant) && constant.text === 'undefined'
      : absent;
    return { chain, result: operator === ts.SyntaxKind.EqualsEqualsEqualsToken ? equal : !equal };
  }

  /** A primitive right operand of 'in' always throws, after both operands were evaluated. */
  public static failsMembership(node: FlowExpression, checker: FlowChecker): boolean {
    if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.InKeyword)
      return false;
    const right = this.unwrap(node.right);
    return (
      this.literalTruth(right) !== undefined ||
      this.globalUndefined(right, checker) ||
      ts.isTypeOfExpression(right) ||
      ts.isTemplateExpression(right) ||
      (ts.isPrefixUnaryExpression(right) && right.operator === ts.SyntaxKind.ExclamationToken)
    );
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
      ts.isElementAccessExpression(node) ||
      ts.isTemplateExpression(node) ||
      this.localUpdate(node) ||
      (ts.isBinaryExpression(node) &&
        (this.compoundUpdate(node) ||
          node.operatorToken.kind === ts.SyntaxKind.EqualsToken ||
          TypeScriptFlowExpressions.#relationalOperator(node.operatorToken.kind)))
    );
  }

  static #relationalOperator(kind: ts.SyntaxKind): boolean {
    return (
      kind === ts.SyntaxKind.LessThanToken ||
      kind === ts.SyntaxKind.LessThanEqualsToken ||
      kind === ts.SyntaxKind.GreaterThanToken ||
      kind === ts.SyntaxKind.GreaterThanEqualsToken ||
      kind === ts.SyntaxKind.InstanceOfKeyword ||
      kind === ts.SyntaxKind.InKeyword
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

  /** The right operand cannot change the binding between its read and write. */
  public static compoundUpdate(node: ts.BinaryExpression): boolean {
    return (
      (node.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken ||
        node.operatorToken.kind === ts.SyntaxKind.MinusEqualsToken) &&
      ts.isIdentifier(node.left) &&
      (ts.isIdentifier(node.right) || ts.isNumericLiteral(node.right))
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
