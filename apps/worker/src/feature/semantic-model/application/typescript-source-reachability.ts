import ts from 'typescript';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import type {
  EvidenceSpan,
  PinnedSourceReader,
} from '@narys/semantic-model/domain/source-evidence';
import { TypeScriptLiteralTruth } from './typescript-literal-truth';
import { TypeScriptRuntimeExpression } from './typescript-runtime-expression';

interface RuntimeToken {
  readonly start: number;
  readonly end: number;
  readonly ownerStart: number | undefined;
}

type Jump = 'break' | 'continue';
type Completion = 'normal' | 'return' | 'throw' | Jump | `${Jump}:${string}`;

/** Indexes reachable runtime tokens in the checked source, in UTF-8 byte order. */
export class TypeScriptSourceReachability {
  static readonly #numberOperators = new Set<ts.SyntaxKind>([
    ts.SyntaxKind.PlusToken,
    ts.SyntaxKind.MinusToken,
    ts.SyntaxKind.AsteriskToken,
    ts.SyntaxKind.AsteriskAsteriskToken,
    ts.SyntaxKind.SlashToken,
    ts.SyntaxKind.PercentToken,
    ts.SyntaxKind.LessThanLessThanToken,
    ts.SyntaxKind.GreaterThanGreaterThanToken,
    ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken,
    ts.SyntaxKind.AmpersandToken,
    ts.SyntaxKind.BarToken,
    ts.SyntaxKind.CaretToken,
  ]);
  readonly #files = new Map<string, readonly RuntimeToken[] | undefined>();
  readonly #decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  readonly #origin: SourceOrigin;
  readonly #source: PinnedSourceReader;
  readonly #excludedPaths: ReadonlySet<string> | undefined;

  public constructor(
    origin: SourceOrigin,
    source: PinnedSourceReader,
    excludedPaths?: ReadonlySet<string>,
  ) {
    this.#origin = origin;
    this.#source = source;
    this.#excludedPaths = excludedPaths;
  }

  public possible(span: EvidenceSpan, start: number, end: number, ownerStart: number): boolean {
    if (this.#excludedPaths?.has(span.path) === true) return false;
    const key = CanonicalIdentity.tuple([span.path, span.fileSha256]);
    if (!this.#files.has(key)) this.#files.set(key, this.#read(span));
    const tokens = this.#files.get(key);
    if (tokens === undefined || start >= end) return false;
    // Find the first token that can intersect the half-open citation range.
    let low = 0;
    let high = tokens.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      const token = tokens[middle];
      if (token === undefined) return false;
      if (token.end <= start) low = middle + 1;
      else high = middle;
    }
    for (let index = low; index < tokens.length; index += 1) {
      const token = tokens[index];
      if (token === undefined || token.start >= end) break;
      if (token.ownerStart === ownerStart) return true;
    }
    return false;
  }

  #read(span: EvidenceSpan): readonly RuntimeToken[] | undefined {
    const bytes = this.#source.read(this.#origin, span.path);
    if (bytes === undefined || CanonicalIdentity.sha256(bytes) !== span.fileSha256)
      return undefined;
    let text: string;
    try {
      text = this.#decoder.decode(bytes);
    } catch (error) {
      if (error instanceof TypeError) return undefined;
      throw error;
    }
    const source = ts.createSourceFile(span.path, text, ts.ScriptTarget.Latest, true);
    const tokens = new Map<number, RuntimeToken>();
    let ownerStart: number | undefined;
    const record = (token: ts.Node): void => {
      const start = token.getStart(source);
      if (start < token.end) tokens.set(start, { start, end: token.end, ownerStart });
    };
    const normal = (): Set<Completion> => new Set(['normal']);
    const sequence = (statements: readonly ts.Statement[]): Set<Completion> => {
      const outcomes = normal();
      for (const statement of statements) {
        if (!outcomes.delete('normal')) {
          // A declaration can already have been called before the sequence stopped.
          if (ts.isFunctionDeclaration(statement) && statement.body !== undefined) visit(statement);
          continue;
        }
        for (const outcome of visit(statement)) outcomes.add(outcome);
      }
      return outcomes;
    };
    const consume = (outcomes: Set<Completion>, kind: Jump, labels: readonly string[]): boolean => {
      let matched = outcomes.delete(kind);
      for (const label of labels) if (outcomes.delete(`${kind}:${label}`)) matched = true;
      return matched;
    };
    const withExceptions = (
      outcomes: Set<Completion>,
      evaluated: ReadonlySet<Completion>,
    ): Set<Completion> => {
      if (evaluated.has('throw')) outcomes.add('throw');
      return outcomes;
    };
    const visit = (node: ts.Node, labels: readonly string[] = []): Set<Completion> => {
      if (ts.isTypeNode(node) || ts.isTypeParameterDeclaration(node)) return normal();
      // forEachChild omits trivia and separators. Keep expression tokens and the
      // control keywords that can be the only operation in a statement.
      if (ts.isToken(node)) {
        if (ts.isExpression(node) || ts.isTemplateLiteralToken(node)) record(node);
        return normal();
      }
      if (ts.isFunctionLike(node) && 'body' in node && node.body !== undefined) {
        const enclosing = ownerStart;
        ownerStart = node.body.getStart(source);
        ts.forEachChild(node, (child) => {
          visit(child);
        });
        ownerStart = enclosing;
        return normal();
      }
      const terminal =
        ts.isReturnStatement(node) ||
        ts.isThrowStatement(node) ||
        ts.isBreakStatement(node) ||
        ts.isContinueStatement(node);
      if (terminal || ts.isAwaitExpression(node)) {
        const keyword = node.getFirstToken(source);
        if (keyword !== undefined) record(keyword);
      }
      if (ts.isBlock(node) || ts.isSourceFile(node)) return sequence(node.statements);
      if (ts.isLabeledStatement(node)) {
        const outcomes = visit(node.statement, [...labels, node.label.text]);
        if (outcomes.delete(`break:${node.label.text}`)) outcomes.add('normal');
        return outcomes;
      }
      if (ts.isIfStatement(node)) {
        const condition = visit(node.expression);
        const truth = TypeScriptLiteralTruth.condition(node.expression);
        if (truth === true) return withExceptions(visit(node.thenStatement), condition);
        const alternative = node.elseStatement === undefined ? normal() : visit(node.elseStatement);
        const outcomes =
          truth === false ? alternative : new Set([...visit(node.thenStatement), ...alternative]);
        return withExceptions(outcomes, condition);
      }
      if (ts.isWhileStatement(node) || ts.isDoStatement(node) || ts.isForStatement(node)) {
        const postTest = ts.isDoStatement(node);
        const condition = ts.isForStatement(node) ? node.condition : node.expression;
        const setup = normal();
        if (ts.isForStatement(node) && node.initializer !== undefined)
          withExceptions(setup, visit(node.initializer));
        if (!postTest && condition !== undefined) withExceptions(setup, visit(condition));
        const truth = condition === undefined ? true : TypeScriptLiteralTruth.condition(condition);
        if (!postTest && truth === false) return setup;
        const outcomes = visit(node.statement);
        const broke = consume(outcomes, 'break', labels);
        const continued = consume(outcomes, 'continue', labels);
        const repeats = outcomes.delete('normal') || continued;
        if (repeats && postTest) withExceptions(outcomes, visit(node.expression));
        if (repeats && ts.isForStatement(node) && node.incrementor !== undefined)
          withExceptions(outcomes, visit(node.incrementor));
        if (broke || (truth !== true && (!postTest || repeats))) outcomes.add('normal');
        return withExceptions(outcomes, setup);
      }
      if (ts.isForOfStatement(node) || ts.isForInStatement(node)) {
        visit(node.initializer);
        visit(node.expression);
        const outcomes = visit(node.statement);
        consume(outcomes, 'break', labels);
        consume(outcomes, 'continue', labels);
        outcomes.add('normal');
        outcomes.add('throw');
        return outcomes;
      }
      if (ts.isSwitchStatement(node)) {
        const outcomes = new Set<Completion>();
        withExceptions(outcomes, visit(node.expression));
        let next = normal();
        for (const clause of [...node.caseBlock.clauses].reverse()) {
          if (ts.isCaseClause(clause)) withExceptions(outcomes, visit(clause.expression));
          const current = sequence(clause.statements);
          if (current.delete('normal')) for (const completion of next) current.add(completion);
          for (const completion of current) outcomes.add(completion);
          next = current;
        }
        if (outcomes.delete('break') || !node.caseBlock.clauses.some(ts.isDefaultClause))
          outcomes.add('normal');
        return outcomes;
      }
      if (ts.isTryStatement(node)) {
        const outcomes = visit(node.tryBlock);
        if (node.catchClause !== undefined && outcomes.delete('throw')) {
          for (const completion of visit(node.catchClause.block)) outcomes.add(completion);
        }
        if (node.finallyBlock === undefined || outcomes.size === 0) return outcomes;
        const final = visit(node.finallyBlock);
        if (final.delete('normal')) for (const completion of outcomes) final.add(completion);
        return final;
      }
      if (ts.isConditionalExpression(node)) {
        const outcomes = visit(node.condition);
        const truth = TypeScriptLiteralTruth.condition(node.condition);
        if (truth !== false) withExceptions(outcomes, visit(node.whenTrue));
        if (truth !== true) withExceptions(outcomes, visit(node.whenFalse));
        return outcomes;
      }
      if (ts.isBinaryExpression(node)) {
        const operator = node.operatorToken.kind;
        if (
          operator === ts.SyntaxKind.AmpersandAmpersandToken ||
          operator === ts.SyntaxKind.BarBarToken
        ) {
          const outcomes = visit(node.left);
          const truth = TypeScriptLiteralTruth.condition(node.left);
          if (truth !== (operator === ts.SyntaxKind.BarBarToken))
            withExceptions(outcomes, visit(node.right));
          return outcomes;
        }
      }
      const outcomes = normal();
      ts.forEachChild(node, (child) => {
        withExceptions(outcomes, visit(child));
      });
      if (ts.isReturnStatement(node)) {
        outcomes.delete('normal');
        outcomes.add('return');
      }
      if (ts.isThrowStatement(node)) return new Set(['throw']);
      if (ts.isBreakStatement(node) || ts.isContinueStatement(node)) {
        const kind = ts.isBreakStatement(node) ? 'break' : 'continue';
        return new Set<Completion>([
          node.label === undefined ? kind : `${kind}:${node.label.text}`,
        ]);
      }
      if (TypeScriptSourceReachability.#mayThrow(node)) outcomes.add('throw');
      return outcomes;
    };
    visit(source);
    // Evaluation order may differ from source order, for example for increments.
    const ordered = [...tokens.values()].sort((a, b) => a.start - b.start);
    if (bytes.length === text.length) return ordered;
    const positions = new Set<number>();
    for (const { start, end, ownerStart } of ordered) {
      positions.add(start).add(end);
      if (ownerStart !== undefined) positions.add(ownerStart);
    }
    const offsets = new Map<number, number>();
    let previous = 0;
    let byte = 0;
    for (const position of [...positions].sort((a, b) => a - b)) {
      byte += Buffer.byteLength(text.slice(previous, position));
      offsets.set(position, byte);
      previous = position;
    }
    const at = (position: number): number => {
      const offset = offsets.get(position);
      if (offset === undefined) throw new Error('Missing token offset in pinned source');
      return offset;
    };
    return ordered.map(({ start, end, ownerStart }) => ({
      start: at(start),
      end: at(end),
      ownerStart: ownerStart === undefined ? undefined : at(ownerStart),
    }));
  }

  static #mayThrow(node: ts.Node): boolean {
    // The operands' own effects are already included in the traversal.
    if (ts.isPrefixUnaryExpression(node)) {
      return (
        node.operator !== ts.SyntaxKind.ExclamationToken &&
        TypeScriptLiteralTruth.of(node) === undefined
      );
    }
    if (ts.isBinaryExpression(node)) {
      const operator = node.operatorToken.kind;
      if (
        operator === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        operator === ts.SyntaxKind.ExclamationEqualsEqualsToken
      )
        return false;
      return (
        !TypeScriptSourceReachability.#numberOperators.has(operator) ||
        !TypeScriptSourceReachability.#numberLiteral(node.left) ||
        !TypeScriptSourceReachability.#numberLiteral(node.right)
      );
    }
    // Calls, member lookup, iteration and coercion can execute unknown code.
    return (
      ts.isCallExpression(node) ||
      ts.isNewExpression(node) ||
      ts.isPropertyAccessExpression(node) ||
      ts.isElementAccessExpression(node) ||
      ts.isAwaitExpression(node) ||
      ts.isYieldExpression(node) ||
      ts.isTaggedTemplateExpression(node) ||
      ts.isTemplateExpression(node) ||
      ts.isSpreadElement(node) ||
      ts.isSpreadAssignment(node) ||
      ts.isArrayBindingPattern(node) ||
      ts.isObjectBindingPattern(node) ||
      ts.isDeleteExpression(node) ||
      ts.isPostfixUnaryExpression(node)
    );
  }

  static #numberLiteral(expression: ts.Expression): boolean {
    const node = TypeScriptRuntimeExpression.unwrap(expression);
    return (
      ts.isNumericLiteral(node) ||
      (ts.isPrefixUnaryExpression(node) &&
        (node.operator === ts.SyntaxKind.PlusToken || node.operator === ts.SyntaxKind.MinusToken) &&
        ts.isNumericLiteral(TypeScriptRuntimeExpression.unwrap(node.operand)))
    );
  }
}
