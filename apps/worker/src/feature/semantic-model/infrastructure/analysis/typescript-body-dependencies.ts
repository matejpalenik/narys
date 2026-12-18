import { createHash } from 'node:crypto';
import ts from 'typescript';

export type FlowChecker = Pick<ts.TypeChecker, 'getSymbolAtLocation' | 'isUndefinedSymbol'>;

/** Ephemeral ordinals in one parsed source. No compiler nodes or symbols enter the cache. */
export class BodySyntax {
  readonly #nodes: ts.Node[] = [];
  readonly #indices = new Map<ts.Node, number>();
  public readonly fingerprint: string;

  public constructor(source: ts.SourceFile) {
    // Match the actual preorder and ancestry, including parser flags consulted by local flow.
    // This fingerprint is process-local, never part of a public source identity.
    const tree = createHash('sha256');
    const words = new Int32Array(5120);
    let used = 0;
    const pending: ts.Node[] = [source];
    const children: ts.Node[] = [];
    const append = (child: ts.Node): void => {
      children.push(child);
    };
    for (let node = pending.pop(); node; node = pending.pop()) {
      words[used++] = node.kind;
      words[used++] = node.pos;
      words[used++] = node.end;
      words[used++] = this.#indices.get(node.parent) ?? -1;
      words[used++] =
        node.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const | ts.NodeFlags.OptionalChain);
      if (used === words.length) {
        tree.update(words);
        used = 0;
      }
      this.#indices.set(node, this.#nodes.length);
      this.#nodes.push(node);
      // Preorder IDs must not depend on the JavaScript call-stack limit.
      ts.forEachChild(node, append);
      for (let child = children.pop(); child; child = children.pop()) pending.push(child);
    }
    this.fingerprint = tree.update(words.subarray(0, used)).digest('hex');
  }
  /** Read literals only from the current program. Never retain a slice of a prior file. */
  public text(index: number): string {
    const node = this.node(index);
    if (
      node.kind === ts.SyntaxKind.QuestionDotToken &&
      (ts.isCallExpression(node.parent) ||
        ts.isPropertyAccessExpression(node.parent) ||
        ts.isElementAccessExpression(node.parent))
    ) {
      return BodySyntax.optionalTest(node.parent.expression);
    }
    return node.getText();
  }
  public static optionalTest(receiver: ts.Expression): string {
    return `(${receiver.getText()}) ∉ {null, undefined}`;
  }
  public index(node: ts.Node): number | undefined {
    return this.#indices.get(node);
  }
  public node(index: number): ts.Node {
    const node = this.#nodes[index];
    if (!node) throw new Error('Invalid local body position');
    return node;
  }
}

/** Inputs read by local flow and numeric proofs, including missing symbols and shadowing. */
export class BodySymbols implements FlowChecker {
  readonly #symbols = new Map<ts.Symbol, number>();
  readonly #checker: FlowChecker;
  readonly #syntax: BodySyntax;
  // Five integers per lookup: use, symbol equivalence class, declaration, declaration count, global undefined.
  public readonly observations: number[] = [];
  public valid = true;
  public constructor(checker: FlowChecker, syntax: BodySyntax) {
    this.#checker = checker;
    this.#syntax = syntax;
  }
  public isUndefinedSymbol(symbol: ts.Symbol): boolean {
    return this.#checker.isUndefinedSymbol(symbol);
  }
  public getSymbolAtLocation(node: ts.Node): ts.Symbol | undefined {
    const symbol = this.#checker.getSymbolAtLocation(node);
    const index = this.#syntax.index(node);
    const declaration = symbol?.valueDeclaration;
    const local = declaration === undefined ? -1 : this.#syntax.index(declaration);
    // Flow may inspect the entire initializer or its lexical ancestors. A non-local
    // declaration cannot be witnessed by this source digest.
    if (index === undefined || local === undefined) {
      this.valid = false;
      return symbol;
    }
    if (symbol && !this.#symbols.has(symbol)) this.#symbols.set(symbol, this.#symbols.size);
    this.observations.push(
      index,
      symbol ? (this.#symbols.get(symbol) ?? -1) : -1,
      local,
      symbol?.declarations?.length ?? 0,
      symbol && this.isUndefinedSymbol(symbol) ? 1 : 0,
    );
    return symbol;
  }
  public matches(previous: readonly number[]): boolean {
    for (let i = 0; i < previous.length; i += 5) {
      const index = previous[i];
      if (index === undefined) return false;
      this.getSymbolAtLocation(this.#syntax.node(index));
    }
    return (
      this.valid &&
      previous.length === this.observations.length &&
      previous.every((v, i) => v === this.observations[i])
    );
  }
}
