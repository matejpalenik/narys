import { resolve } from 'node:path';
import ts from 'typescript';
import type { SourceEvidence } from '../../domain/observations';

const virtualRoot = '/narys-pinned-source';

/** An admitted span whose bytes and commit were checked before semantic inspection. */
export type CheckedSpan = Omit<SourceEvidence, 'claimId' | 'scopeId'> & {
  readonly startByte: number;
  readonly endByte: number;
};

/** Resolves concrete TypeScript call targets within a source-only compiler host. */
export class OntologyEvidenceChecker {
  private readonly program: ts.Program;
  private readonly checker: ts.TypeChecker;

  constructor(source: ReadonlyMap<string, string>) {
    const files = new Map(
      [...source]
        .filter(([path]) => /\.[cm]?tsx?$/.test(path))
        .map(([path, text]) => [resolve(virtualRoot, path), text]),
    );
    const options: ts.CompilerOptions = {
      noLib: true,
      types: [],
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.CommonJS,
      moduleResolution: ts.ModuleResolutionKind.Node10,
      jsx: ts.JsxEmit.Preserve,
    };
    const host = ts.createCompilerHost(options);
    host.fileExists = (path) => files.has(path);
    host.readFile = (path) => files.get(path);
    host.getSourceFile = (path, target) => {
      const text = files.get(path);
      return text === undefined ? undefined : ts.createSourceFile(path, text, target, true);
    };
    host.directoryExists = (dir) => [...files.keys()].some((path) => path.startsWith(`${dir}/`));
    host.getCurrentDirectory = () => virtualRoot;
    host.realpath = (path) => path;
    this.program = ts.createProgram([...files.keys()], options, host);
    this.checker = this.program.getTypeChecker();
  }

  /** Proves the cited declaration and the exact invocation's binding to that declaration. */
  binding(
    callSpan: CheckedSpan,
    targetSpan: CheckedSpan,
    referenceSpan: CheckedSpan,
    writtenReference: string,
  ): { readonly caller: string; readonly callee: string } | undefined {
    const target = this.uniqueAt(
      targetSpan,
      (node): node is ts.FunctionDeclaration | ts.MethodDeclaration =>
        ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node),
    );
    if (!target || !target.body || !target.name) return undefined;
    const call = this.uniqueAt(
      callSpan,
      (node): node is ts.CallExpression =>
        ts.isCallExpression(node) &&
        this.covers(referenceSpan, node.expression) &&
        node.expression.getText() === writtenReference &&
        this.valueReceiver(node.expression, target) &&
        this.checker.getResolvedSignature(node)?.declaration === target,
    );
    if (!call) return undefined;
    let owner: ts.Node | undefined = call.parent;
    while (owner && !ts.isFunctionLike(owner)) owner = owner.parent;
    if (
      !owner ||
      (!ts.isFunctionDeclaration(owner) && !ts.isMethodDeclaration(owner)) ||
      !owner.name
    )
      return undefined;
    return { caller: this.name(owner), callee: this.name(target) };
  }

  /** Independently confirms the conventional TypeScript App Router entry used for backend selection. */
  hasHttpEntry(root: string, source: ReadonlyMap<string, string>): boolean {
    const prefix = root === '.' ? '' : `${root}/`;
    const manifest = source.get(`${prefix}package.json`);
    if (!manifest || !/"next"\s*:\s*"[^"]+"/.test(manifest)) return false;
    return this.program.getSourceFiles().some((file) => {
      const path = file.fileName.slice(virtualRoot.length + 1);
      const relative = path.startsWith(prefix) ? path.slice(prefix.length) : '';
      return (
        /^(src\/)?app\/(.+\/)?route\.ts$/.test(relative) &&
        file.statements.some(
          (statement) =>
            ts.isFunctionDeclaration(statement) &&
            !!statement.body &&
            /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)$/.test(statement.name?.text ?? '') &&
            statement.modifiers?.some(
              (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
            ) === true,
        )
      );
    });
  }

  private covers(span: CheckedSpan, node: ts.Node): boolean {
    const source = node.getSourceFile();
    return (
      source.fileName === resolve(virtualRoot, span.path) &&
      span.startByte <= Buffer.byteLength(source.text.slice(0, node.getStart(source))) &&
      span.endByte >= Buffer.byteLength(source.text.slice(0, node.end))
    );
  }

  private name(node: ts.FunctionDeclaration | ts.MethodDeclaration): string {
    const name = node.name?.getText() ?? '';
    return ts.isMethodDeclaration(node) && ts.isClassDeclaration(node.parent) && node.parent.name
      ? `${node.parent.name.text}.${name}`
      : name;
  }

  private valueReceiver(
    expression: ts.Expression,
    target: ts.FunctionDeclaration | ts.MethodDeclaration,
  ): boolean {
    const reference = ts.isPropertyAccessExpression(expression)
      ? expression.expression
      : expression;
    if (!ts.isIdentifier(reference)) return false;
    const symbol = this.checker.getSymbolAtLocation(reference);
    if (!symbol) return false;
    if (!ts.isPropertyAccessExpression(expression)) {
      return this.valueSymbol(symbol)?.valueDeclaration === target;
    }
    if (!ts.isMethodDeclaration(target)) return false;
    const receiver = symbol.valueDeclaration;
    if (
      !receiver ||
      !ts.isVariableDeclaration(receiver) ||
      !receiver.initializer ||
      !ts.isNewExpression(receiver.initializer) ||
      !ts.isIdentifier(receiver.initializer.expression)
    )
      return false;
    if (
      !ts.isVariableDeclarationList(receiver.parent) ||
      (receiver.parent.flags & ts.NodeFlags.Const) === 0
    )
      return false;
    return (
      this.valueSymbol(this.checker.getSymbolAtLocation(receiver.initializer.expression))
        ?.valueDeclaration === target.parent
    );
  }

  private valueSymbol(symbol: ts.Symbol | undefined): ts.Symbol | undefined {
    if (!symbol || (symbol.flags & ts.SymbolFlags.Alias) === 0) return symbol;
    const alias = symbol.declarations?.[0];
    if (
      !alias ||
      !ts.isImportSpecifier(alias) ||
      alias.isTypeOnly ||
      alias.parent.parent.isTypeOnly
    )
      return undefined;
    const from = alias.parent.parent.parent;
    if (
      !ts.isImportDeclaration(from) ||
      !ts.isStringLiteral(from.moduleSpecifier) ||
      !from.moduleSpecifier.text.startsWith('.')
    )
      return undefined;
    const declaration = this.checker.getAliasedSymbol(symbol);
    const imported = this.checker
      .getSymbolAtLocation(from.moduleSpecifier)
      ?.declarations?.find(ts.isSourceFile);
    return imported === declaration.valueDeclaration?.getSourceFile() ? declaration : undefined;
  }

  private uniqueAt<T extends ts.Node>(
    span: CheckedSpan,
    predicate: (node: ts.Node) => node is T,
  ): T | undefined {
    const source = this.program.getSourceFile(resolve(virtualRoot, span.path));
    if (!source) return undefined;
    const encoded = Buffer.from(source.text);
    const low = encoded.subarray(0, span.startByte).toString().length;
    const high = encoded.subarray(0, span.endByte).toString().length;
    const matches: T[] = [];
    function visit(node: ts.Node) {
      const start = node.getStart(source);
      if (start >= high || node.end <= low) return;
      if (start >= low && predicate(node)) matches.push(node);
      ts.forEachChild(node, visit);
    }
    visit(source);
    return matches.length === 1 ? matches[0] : undefined;
  }
}
