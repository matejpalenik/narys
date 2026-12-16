import ts from 'typescript';
import type {
  LocalPredicate,
  LocalRange,
  LocalTest,
} from '@narys/semantic-model/domain/sir-local-origins';

type Operand = {
  readonly reference: ts.Expression;
  readonly test: LocalPredicate;
  readonly invert?: boolean;
};

/** Interpret only complete test operands in the already sealed TypeScript program. */
export class TypeScriptLocalTests {
  readonly #checker: ts.TypeChecker;
  public constructor(checker: ts.TypeChecker) {
    this.#checker = checker;
  }

  public collect(
    condition: ts.Expression,
    range: (node: ts.Node) => LocalRange,
    record: (name: string, test: LocalTest) => void,
  ): void {
    const node = this.#unpack(condition);
    if (
      ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
        node.operatorToken.kind === ts.SyntaxKind.BarBarToken)
    ) {
      this.collect(node.left, range, record);
      this.collect(node.right, range, record);
      return;
    }
    let expression = node;
    let negated = false;
    while (
      ts.isPrefixUnaryExpression(expression) &&
      expression.operator === ts.SyntaxKind.ExclamationToken
    ) {
      negated = !negated;
      expression = this.#unpack(expression.operand);
    }
    const operand = this.#test(expression);
    if (!operand || !this.#simple(operand.reference)) return;
    record(operand.reference.getText(), {
      ...range(node),
      test: operand.test,
      negated: negated !== !!operand.invert,
    });
  }

  #unpack(node: ts.Expression): ts.Expression {
    while (ts.isParenthesizedExpression(node)) node = node.expression;
    return node;
  }

  #simple(node: ts.Expression): boolean {
    while (ts.isPropertyAccessExpression(node) && !node.questionDotToken) node = node.expression;
    return ts.isIdentifier(node);
  }

  #test(node: ts.Expression): Operand | undefined {
    if (ts.isBinaryExpression(node)) return this.#comparison(node);
    if (
      ts.isCallExpression(node) &&
      !node.questionDotToken &&
      ts.isPropertyAccessExpression(node.expression) &&
      !node.expression.questionDotToken
    ) {
      const reference = node.expression.expression;
      const method = node.expression.name.text;
      if (
        method === 'trim' &&
        node.arguments.length === 0 &&
        this.#is(reference, ts.TypeFlags.StringLike)
      )
        return { reference, test: { kind: 'blank' }, invert: true };
      // With no standard library, narrowing via the in operator can leave
      // the property untyped. A separate path witness is then required.
      if (
        method === 'trim' &&
        node.arguments.length === 0 &&
        this.#is(reference, ts.TypeFlags.Any | ts.TypeFlags.Unknown)
      )
        return { reference, test: { kind: 'trim' }, invert: true };
      if (this.#is(node, ts.TypeFlags.BooleanLike))
        return { reference, test: { kind: 'method', method } };
    }
    if (!this.#simple(node)) return;
    if (this.#is(node, ts.TypeFlags.BooleanLike))
      return { reference: node, test: { kind: 'boolean' } };
    // A string, number, or optional boolean can be falsy while present.
    const type = this.#checker.getTypeAtLocation(node);
    if (!type.isUnion()) return;
    const defined = type.types.filter(
      (t) => !(t.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)),
    );
    if (
      defined.length &&
      defined.length < type.types.length &&
      defined.every(
        (t) =>
          t.flags & ts.TypeFlags.Object &&
          t.getProperties().some((p) => !(p.flags & ts.SymbolFlags.Optional)),
      )
    ) {
      return { reference: node, test: { kind: 'present' } };
    }
    return undefined;
  }

  #is(node: ts.Expression, flags: ts.TypeFlags): boolean {
    const type = this.#checker.getTypeAtLocation(node);
    return (type.isUnion() ? type.types : [type]).every((t) => !!(t.flags & flags));
  }

  #comparison(node: ts.BinaryExpression): Operand | undefined {
    const op = node.operatorToken.kind;
    const left = this.#unpack(node.left);
    const right = this.#unpack(node.right);
    if (op === ts.SyntaxKind.InKeyword && ts.isStringLiteral(left)) {
      return { reference: right, test: { kind: 'property', key: left.text } };
    }
    if (
      op === ts.SyntaxKind.GreaterThanEqualsToken &&
      this.#simple(right) &&
      this.#is(left, ts.TypeFlags.NumberLike) &&
      this.#is(right, ts.TypeFlags.NumberLike)
    ) {
      return { reference: left, test: { kind: 'at-least', limit: right.getText() } };
    }
    const zero = ts.isNumericLiteral(right) && right.text === '0';
    if (op === ts.SyntaxKind.GreaterThanToken && zero && ts.isIdentifier(left)) {
      const decl = this.#checker.getSymbolAtLocation(left)?.valueDeclaration;
      if (
        decl &&
        ts.isVariableDeclaration(decl) &&
        ts.isVariableDeclarationList(decl.parent) &&
        decl.parent.flags & ts.NodeFlags.Let &&
        decl.initializer &&
        ts.isNumericLiteral(decl.initializer) &&
        decl.initializer.text === '0'
      ) {
        return { reference: left, test: { kind: 'positive-count' } };
      }
    }
    const invert = op === ts.SyntaxKind.ExclamationEqualsEqualsToken;
    if (!invert && op !== ts.SyntaxKind.EqualsEqualsEqualsToken) return;
    if (right.kind === ts.SyntaxKind.NullKeyword)
      return { reference: left, test: { kind: 'null' }, invert };
    if (ts.isTypeOfExpression(left) && ts.isStringLiteral(right)) {
      return {
        reference: this.#unpack(left.expression),
        test: { kind: 'type', type: right.text },
        invert,
      };
    }
    if (ts.isStringLiteral(right) && this.#is(left, ts.TypeFlags.StringLike)) {
      return { reference: left, test: { kind: 'equals', value: right.text }, invert };
    }
    if (zero && ts.isPropertyAccessExpression(left) && left.name.text === 'length') {
      const value = left.expression;
      const decl = ts.isIdentifier(value)
        ? this.#checker.getSymbolAtLocation(value)?.valueDeclaration
        : undefined;
      // The isolated program has no standard library. An explicit array
      // annotation still identifies arrays even if the global Array is absent.
      if (
        this.#is(value, ts.TypeFlags.StringLike) ||
        (decl &&
          (ts.isParameter(decl) || ts.isVariableDeclaration(decl)) &&
          decl.type &&
          ts.isArrayTypeNode(decl.type) &&
          (!ts.isParameter(decl) || !decl.questionToken))
      ) {
        return { reference: left, test: { kind: 'empty' }, invert };
      }
    }
    return undefined;
  }
}
