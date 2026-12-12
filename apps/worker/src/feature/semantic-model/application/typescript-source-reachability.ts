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

/** Indexes source ranges that cannot be evaluated under the supported static control rules. */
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
    const unavailable = this.#files.get(key);
    return (
      unavailable !== undefined &&
      !unavailable.some((range) => range.start <= start && range.end >= end)
    );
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
    const disabled: Interval[] = [];
    const skip = (node: ts.Node): false => {
      disabled.push({ start: node.getStart(source), end: node.getEnd() });
      return false;
    };
    const visit = (node: ts.Node): boolean => {
      if (
        ts.isBlock(node) ||
        ts.isSourceFile(node) ||
        ts.isCaseClause(node) ||
        ts.isDefaultClause(node)
      ) {
        if (ts.isCaseClause(node)) visit(node.expression);
        let terminal = false;
        for (const statement of node.statements) {
          if (terminal) skip(statement);
          else terminal = visit(statement);
        }
        return terminal;
      }
      if (ts.isIfStatement(node)) {
        visit(node.expression);
        const truth = TypeScriptLiteralTruth.condition(node.expression);
        const consequent = truth === false ? skip(node.thenStatement) : visit(node.thenStatement);
        const alternative =
          node.elseStatement === undefined
            ? false
            : truth === true
              ? skip(node.elseStatement)
              : visit(node.elseStatement);
        return truth === undefined ? consequent && alternative : truth ? consequent : alternative;
      }
      if (ts.isConditionalExpression(node)) {
        visit(node.condition);
        const truth = TypeScriptLiteralTruth.condition(node.condition);
        if (truth === false) skip(node.whenTrue);
        else visit(node.whenTrue);
        if (truth === true) skip(node.whenFalse);
        else visit(node.whenFalse);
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
          if (truth === (operator === ts.SyntaxKind.BarBarToken)) skip(node.right);
          else visit(node.right);
          return false;
        }
      }
      if (
        ts.isWhileStatement(node) &&
        TypeScriptLiteralTruth.condition(node.expression) === false
      ) {
        visit(node.expression);
        return skip(node.statement);
      }
      if (
        ts.isForStatement(node) &&
        node.condition !== undefined &&
        TypeScriptLiteralTruth.condition(node.condition) === false
      ) {
        if (node.initializer !== undefined) visit(node.initializer);
        visit(node.condition);
        if (node.incrementor !== undefined) skip(node.incrementor);
        return skip(node.statement);
      }
      ts.forEachChild(node, (child) => {
        visit(child);
      });
      return (
        ts.isReturnStatement(node) ||
        ts.isThrowStatement(node) ||
        ts.isBreakStatement(node) ||
        ts.isContinueStatement(node)
      );
    };
    visit(source);
    let previous = 0;
    let byte = 0;
    return disabled
      .sort((a, b) => a.start - b.start)
      .map((range) => {
        byte += Buffer.byteLength(text.slice(previous, range.start));
        const start = byte;
        byte += Buffer.byteLength(text.slice(range.start, range.end));
        previous = range.end;
        return { start, end: byte };
      });
  }
}
