import ts from 'typescript';
import { TypeScriptRuntimeExpression } from './typescript-runtime-expression';
import type { SourceConstant } from './typescript-source-constants';

type Primitive = string | number | bigint | boolean | null | undefined;
type Numeric = number | bigint;
type ShortCircuit = 'falsy' | 'truthy' | 'non-nullish';
interface ValueFacts {
  readonly primitive?: { readonly value: Primitive };
  readonly truth?: boolean;
  readonly nullish?: boolean;
}

/** Classifies bounded expressions when evaluation completes, without executing source. */
export class TypeScriptExpressionValue {
  static readonly #unknown: ValueFacts = {};
  static readonly #object: ValueFacts = { truth: true, nullish: false };
  static readonly #maxNodes = 64;
  static readonly #numericComparisons: ReadonlyMap<
    ts.SyntaxKind,
    (a: Numeric, b: Numeric) => boolean
  > = new Map([
    [ts.SyntaxKind.LessThanToken, (a, b) => a < b],
    [ts.SyntaxKind.LessThanEqualsToken, (a, b) => a <= b],
    [ts.SyntaxKind.GreaterThanToken, (a, b) => a > b],
    [ts.SyntaxKind.GreaterThanEqualsToken, (a, b) => a >= b],
  ]);
  static readonly #shortCircuits: ReadonlyMap<ts.SyntaxKind, ShortCircuit> = new Map([
    [ts.SyntaxKind.AmpersandAmpersandToken, 'falsy'],
    [ts.SyntaxKind.AmpersandAmpersandEqualsToken, 'falsy'],
    [ts.SyntaxKind.BarBarToken, 'truthy'],
    [ts.SyntaxKind.BarBarEqualsToken, 'truthy'],
    [ts.SyntaxKind.QuestionQuestionToken, 'non-nullish'],
    [ts.SyntaxKind.QuestionQuestionEqualsToken, 'non-nullish'],
  ]);
  private constructor() {}

  public static of(
    expression: ts.Expression,
    constant?: (reference: ts.Identifier) => SourceConstant | undefined,
  ): ValueFacts {
    let remaining = TypeScriptExpressionValue.#maxNodes;
    const inspect = (input: ts.Expression): ValueFacts => {
      if (remaining <= 0) return TypeScriptExpressionValue.#unknown;
      remaining -= 1;
      const node = TypeScriptRuntimeExpression.unwrap(input);
      if (ts.isIdentifier(node) && constant !== undefined) {
        const source = constant(node);
        if (source !== undefined)
          return source.kind === 'undefined'
            ? TypeScriptExpressionValue.#primitive(undefined)
            : inspect(source.value);
      }
      if (ts.isConditionalExpression(node)) {
        const condition = inspect(node.condition).truth;
        return condition === undefined
          ? TypeScriptExpressionValue.#alternatives(inspect(node.whenTrue), inspect(node.whenFalse))
          : inspect(condition ? node.whenTrue : node.whenFalse);
      }
      if (ts.isBinaryExpression(node)) {
        const operator = node.operatorToken.kind;
        const gate = TypeScriptExpressionValue.shortCircuit(operator);
        if (gate !== undefined) {
          const left = inspect(node.left);
          const skipped = TypeScriptExpressionValue.#satisfies(left, gate);
          if (skipped === true) return left;
          const right = inspect(node.right);
          if (skipped === false) return right;
          return TypeScriptExpressionValue.#alternatives(
            { ...left, ...TypeScriptExpressionValue.#skippedValue(gate) },
            right,
          );
        }
        if (operator === ts.SyntaxKind.CommaToken) return inspect(node.right);
        const compare = TypeScriptExpressionValue.#numericComparisons.get(operator);
        if (compare !== undefined) {
          const left = inspect(node.left).primitive?.value;
          const right = inspect(node.right).primitive?.value;
          return (typeof left === 'number' || typeof left === 'bigint') &&
            (typeof right === 'number' || typeof right === 'bigint')
            ? TypeScriptExpressionValue.#primitive(compare(left, right))
            : { nullish: false };
        }
        if (
          operator === ts.SyntaxKind.EqualsEqualsEqualsToken ||
          operator === ts.SyntaxKind.ExclamationEqualsEqualsToken
        ) {
          const left = inspect(node.left).primitive;
          const right = inspect(node.right).primitive;
          return left === undefined || right === undefined
            ? { nullish: false }
            : TypeScriptExpressionValue.#primitive(
                (left.value === right.value) ===
                  (operator === ts.SyntaxKind.EqualsEqualsEqualsToken),
              );
        }
      }
      if (ts.isPrefixUnaryExpression(node)) {
        const operand = inspect(node.operand);
        if (node.operator === ts.SyntaxKind.ExclamationToken)
          return operand.truth === undefined
            ? { nullish: false }
            : TypeScriptExpressionValue.#primitive(!operand.truth);
        const value = operand.primitive?.value;
        if (
          node.operator === ts.SyntaxKind.MinusToken &&
          (typeof value === 'number' || typeof value === 'bigint')
        )
          return TypeScriptExpressionValue.#primitive(-value);
        if (node.operator === ts.SyntaxKind.PlusToken && typeof value === 'number')
          return TypeScriptExpressionValue.#primitive(value);
      }
      if (ts.isOptionalChain(node)) {
        let step: ts.OptionalChain = node;
        for (;;) {
          const base = step.expression;
          if (
            'questionDotToken' in step &&
            step.questionDotToken !== undefined &&
            inspect(base).nullish === true
          )
            return TypeScriptExpressionValue.#primitive(undefined);
          if (!ts.isOptionalChain(base) || remaining <= 0) break;
          remaining -= 1;
          step = base;
        }
      }
      return TypeScriptExpressionValue.#literal(node);
    };
    return inspect(expression);
  }

  public static shortCircuit(operator: ts.SyntaxKind): ShortCircuit | undefined {
    return TypeScriptExpressionValue.#shortCircuits.get(operator);
  }

  public static isNumericComparison(operator: ts.SyntaxKind): boolean {
    return TypeScriptExpressionValue.#numericComparisons.has(operator);
  }

  public static skipsRight(left: ValueFacts, gate: ShortCircuit): boolean | undefined {
    return TypeScriptExpressionValue.#satisfies(left, gate);
  }

  static #satisfies(facts: ValueFacts, gate: ShortCircuit): boolean | undefined {
    if (gate === 'non-nullish') return facts.nullish === undefined ? undefined : !facts.nullish;
    return facts.truth === undefined ? undefined : facts.truth === (gate === 'truthy');
  }

  static #skippedValue(gate: ShortCircuit): ValueFacts {
    if (gate === 'falsy') return { truth: false };
    if (gate === 'truthy') return TypeScriptExpressionValue.#object;
    return { nullish: false };
  }

  static #alternatives(first: ValueFacts, second: ValueFacts): ValueFacts {
    if (
      first.primitive !== undefined &&
      second.primitive !== undefined &&
      Object.is(first.primitive.value, second.primitive.value)
    )
      return first;
    const truth = first.truth === second.truth ? first.truth : undefined;
    const nullish = first.nullish === second.nullish ? first.nullish : undefined;
    return {
      ...(truth === undefined ? {} : { truth }),
      ...(nullish === undefined ? {} : { nullish }),
    };
  }

  static #literal(node: ts.Expression): ValueFacts {
    if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword)
      return TypeScriptExpressionValue.#primitive(node.kind === ts.SyntaxKind.TrueKeyword);
    if (node.kind === ts.SyntaxKind.NullKeyword) return TypeScriptExpressionValue.#primitive(null);
    if (ts.isVoidExpression(node)) return TypeScriptExpressionValue.#primitive(undefined);
    if (ts.isStringLiteralLike(node)) return TypeScriptExpressionValue.#primitive(node.text);
    if (ts.isNumericLiteral(node)) return TypeScriptExpressionValue.#primitive(Number(node.text));
    if (ts.isBigIntLiteral(node)) {
      try {
        return TypeScriptExpressionValue.#primitive(BigInt(node.text.slice(0, -1)));
      } catch (error) {
        if (error instanceof SyntaxError) return TypeScriptExpressionValue.#unknown;
        throw error;
      }
    }
    if (
      ts.isArrayLiteralExpression(node) ||
      ts.isObjectLiteralExpression(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node) ||
      ts.isClassExpression(node) ||
      ts.isNewExpression(node) ||
      ts.isRegularExpressionLiteral(node)
    )
      return TypeScriptExpressionValue.#object;
    // In particular, an identifier spelled "undefined" can be shadowed.
    return TypeScriptExpressionValue.#unknown;
  }

  static #primitive(value: Primitive): ValueFacts {
    return {
      primitive: { value },
      truth: Boolean(value),
      nullish: value === null || value === undefined,
    };
  }
}
