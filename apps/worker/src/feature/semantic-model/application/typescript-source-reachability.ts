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

type Interval = { readonly start: number; readonly end: number };

/** Indexes reachable runtime tokens in the checked source, in UTF-8 byte order. */
export class TypeScriptSourceReachability {
  readonly #files = new Map<string, readonly Interval[] | undefined>();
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

  public possible(span: EvidenceSpan, start: number, end: number): boolean {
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
    const first = tokens[low];
    return first !== undefined && first.start < end;
  }

  #read(span: EvidenceSpan): readonly Interval[] | undefined {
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
    const tokens: Interval[] = [];
    const record = (token: ts.Node): void => {
      const start = token.getStart(source);
      if (start < token.end) tokens.push({ start, end: token.end });
    };
    const visit = (node: ts.Node): boolean => {
      if (ts.isTypeNode(node) || ts.isTypeParameterDeclaration(node)) return false;
      // forEachChild omits trivia and separators. Keep expression tokens and the
      // control keywords that can be the only operation in a statement.
      if (ts.isToken(node)) {
        if (ts.isExpression(node) || ts.isTemplateLiteralToken(node)) record(node);
        return false;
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
      if (
        ts.isBlock(node) ||
        ts.isSourceFile(node) ||
        ts.isCaseClause(node) ||
        ts.isDefaultClause(node)
      ) {
        if (ts.isCaseClause(node)) visit(node.expression);
        return node.statements.some(visit);
      }
      if (ts.isIfStatement(node)) {
        visit(node.expression);
        const truth = TypeScriptLiteralTruth.condition(node.expression);
        const consequent = truth !== false && visit(node.thenStatement);
        const alternative =
          node.elseStatement !== undefined && truth !== true && visit(node.elseStatement);
        return truth === undefined ? consequent && alternative : truth ? consequent : alternative;
      }
      if (ts.isConditionalExpression(node)) {
        visit(node.condition);
        const truth = TypeScriptLiteralTruth.condition(node.condition);
        if (truth !== false) visit(node.whenTrue);
        if (truth !== true) visit(node.whenFalse);
        return false;
      }
      if (ts.isBinaryExpression(node)) {
        const operator = node.operatorToken.kind;
        if (
          operator === ts.SyntaxKind.AmpersandAmpersandToken ||
          operator === ts.SyntaxKind.BarBarToken
        ) {
          visit(node.left);
          const truth = TypeScriptLiteralTruth.condition(node.left);
          if (truth !== (operator === ts.SyntaxKind.BarBarToken)) visit(node.right);
          return false;
        }
      }
      if (
        ts.isWhileStatement(node) &&
        TypeScriptLiteralTruth.condition(node.expression) === false
      ) {
        visit(node.expression);
        return false;
      }
      if (
        ts.isForStatement(node) &&
        node.condition !== undefined &&
        TypeScriptLiteralTruth.condition(node.condition) === false
      ) {
        if (node.initializer !== undefined) visit(node.initializer);
        visit(node.condition);
        return false;
      }
      ts.forEachChild(node, (child) => {
        visit(child);
      });
      return terminal;
    };
    visit(source);
    if (bytes.length === text.length) return tokens;
    let previous = 0;
    let byte = 0;
    return tokens.map((range) => {
      byte += Buffer.byteLength(text.slice(previous, range.start));
      const start = byte;
      byte += Buffer.byteLength(text.slice(range.start, range.end));
      previous = range.end;
      return { start, end: byte };
    });
  }
}
