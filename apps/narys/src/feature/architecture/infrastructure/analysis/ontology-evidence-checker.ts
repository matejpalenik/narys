import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import ts from 'typescript';
import { z } from 'zod';
import type { AssignedSourceSpan } from '../../application/extraction-ports';
import { OnboardingEvidenceRules } from './onboarding-evidence-rules';
import type { OnboardingHandoff, OnboardingLocator } from './onboarding-evidence';
import { OnboardingProgram } from './onboarding-program';
import { OnboardingStorageEvidence } from './onboarding-storage-evidence';

const virtualRoot = '/narys-pinned-source';
const nextDependency = z.object({ next: z.string().min(1) });
const appManifest = z.object({
  dependencies: nextDependency.partial().optional(),
  devDependencies: nextDependency.partial().optional(),
});

/** An admitted span whose bytes and commit were checked before semantic inspection. */
export type CheckedSpan = AssignedSourceSpan;

/** An import resolved by the compiler within the task's pinned source. */
export interface ScopedCompilerImport {
  readonly from: string;
  readonly to: string;
  readonly specifier: string;
}

type SourceRange = Pick<CheckedSpan, 'path' | 'startByte' | 'endByte'>;
type CandidateRange = SourceRange & { readonly fileSha256: string };

/** Locators for one cross-file call that the extractor can inspect and propose. */
interface CallCandidate {
  readonly caller: string;
  readonly callee: string;
  readonly writtenTarget: string;
  readonly invocation: CandidateRange;
  readonly reference: CandidateRange;
  readonly declaration: CandidateRange;
}

/** Resolves concrete TypeScript call targets within a source-only compiler host. */
export class OntologyEvidenceChecker {
  private readonly program: ts.Program;
  private readonly checker: ts.TypeChecker;

  constructor(
    source: ReadonlyMap<string, string>,
    imports?: readonly ScopedCompilerImport[],
    private readonly byteOffsets: ReadonlyMap<string, number> = new Map(),
  ) {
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
    if (imports) {
      const bindings = new Map<string, Set<string>>();
      for (const { from, to, specifier } of imports) {
        const key = JSON.stringify([resolve(virtualRoot, from), specifier]);
        const targets = bindings.get(key) ?? new Set<string>();
        targets.add(resolve(virtualRoot, to));
        bindings.set(key, targets);
      }
      host.resolveModuleNameLiterals = (literals, from) =>
        literals.map(({ text }) => {
          const [target, other] = bindings.get(JSON.stringify([from, text])) ?? [];
          return {
            resolvedModule:
              !target || other || !files.has(target)
                ? undefined
                : {
                    resolvedFileName: target,
                    extension: this.extension(target),
                    isExternalLibraryImport: false,
                  },
          };
        });
    }

    this.program = ts.createProgram([...files.keys()], options, host);
    this.checker = this.program.getTypeChecker();
  }

  private extension(path: string): ts.Extension {
    if (path.endsWith('.tsx')) return ts.Extension.Tsx;
    if (path.endsWith('.mts')) return ts.Extension.Mts;
    if (path.endsWith('.cts')) return ts.Extension.Cts;
    return ts.Extension.Ts;
  }

  /** Verifies the declared shape of a table whose connection was already checked. */
  sqliteTableDetails(anchor: OnboardingLocator) {
    const program = new OnboardingProgram(this.checker, this.program.getSourceFiles(), virtualRoot);
    return new OnboardingStorageEvidence(program, (node, end = node.end) => ({
      path: program.path(node),
      startByte: this.byteStart(node),
      endByte:
        this.offset(node.getSourceFile()) +
        Buffer.byteLength(node.getSourceFile().text.slice(0, end)),
    })).tableDetails(anchor);
  }

  /** Discovers candidate handoffs using the same scoped compiler bindings as call verification. */
  onboardingHandoffs(
    root: string,
    source: ReadonlyMap<string, string>,
    backgroundEvents = false,
  ): readonly OnboardingHandoff[] {
    const next = this.hasHttpEntry(root, source);
    const fastify = OnboardingEvidenceRules.hasFastifyRoute(root, source);
    if (!next && !fastify) return [];
    return new OnboardingEvidenceRules(
      new OnboardingProgram(this.checker, this.program.getSourceFiles(), virtualRoot),
    ).handoffs(root, source, backgroundEvents, { next, fastify });
  }

  /** Proves the cited declaration and the exact invocation's binding to that declaration. */
  binding(
    callSpan: SourceRange,
    targetSpan: SourceRange,
    referenceSpan: SourceRange,
    writtenReference: string,
  ):
    | {
        readonly caller: string;
        readonly callee: string;
        readonly invocationStart: number;
        readonly declarationStart: number;
      }
    | undefined {
    const target = this.declarationAt(targetSpan);
    if (!target || !target.body || !target.name) return undefined;
    const call = this.callAt(callSpan, referenceSpan, writtenReference);
    if (
      !call ||
      !this.valueReceiver(call, target) ||
      this.checker.getResolvedSignature(call)?.declaration !== target
    )
      return undefined;
    let owner: ts.Node | undefined = call.parent;
    while (owner && !ts.isFunctionLike(owner)) owner = owner.parent;
    if (
      !owner ||
      (!ts.isFunctionDeclaration(owner) && !ts.isMethodDeclaration(owner)) ||
      !owner.name
    )
      return undefined;
    return {
      caller: this.name(owner),
      callee: this.name(target),
      invocationStart: this.byteStart(call),
      declarationStart: this.byteStart(target),
    };
  }

  /** Checks a local callable declaration without requiring another project's source. */
  declarationAt(targetSpan: SourceRange) {
    return this.uniqueAt(
      targetSpan,
      (node): node is ts.FunctionDeclaration | ts.MethodDeclaration =>
        (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) &&
        node.body !== undefined &&
        this.coversThrough(targetSpan, node, node.body.getStart()),
    );
  }

  /** Checks a local invocation and its written target without claiming a resolved binding. */
  callAt(callSpan: SourceRange, referenceSpan: SourceRange, writtenReference: string) {
    return this.uniqueAt(
      callSpan,
      (node): node is ts.CallExpression =>
        ts.isCallExpression(node) &&
        this.coversThrough(referenceSpan, node.expression, node.expression.end) &&
        node.expression.getText() === writtenReference &&
        this.coversInvocation(callSpan, node),
    );
  }

  /** Pages concrete cross-file call occurrences in file and declaration order. */
  callCandidates(
    paths: readonly string[],
    page: { readonly offset: number; readonly limit: number } = { offset: 0, limit: 3 },
  ): readonly CallCandidate[] {
    const candidates: CallCandidate[] = [];
    const hashes = new Map<string, string>();
    const range = (node: ts.Node, end: number): CandidateRange => {
      const source = node.getSourceFile();
      const path = source.fileName.slice(virtualRoot.length + 1);
      const fileSha256 = hashes.get(path) ?? createHash('sha256').update(source.text).digest('hex');
      hashes.set(path, fileSha256);
      return {
        path,
        fileSha256,
        startByte: this.byteStart(node),
        endByte: this.offset(source) + Buffer.byteLength(source.text.slice(0, end)),
      };
    };
    const visit = (node: ts.Node): CallCandidate | undefined => {
      if (ts.isCallExpression(node)) {
        const target = this.checker.getResolvedSignature(node)?.declaration;
        const opening = node
          .getChildren()
          .find((child) => child.kind === ts.SyntaxKind.OpenParenToken);
        if (
          opening &&
          target &&
          (ts.isFunctionDeclaration(target) || ts.isMethodDeclaration(target)) &&
          target.body &&
          target.getSourceFile() !== node.getSourceFile()
        ) {
          const invocation = range(node, opening.end);
          const reference = range(node.expression, node.expression.end);
          const declaration = range(target, target.body.getStart() + 1);
          const writtenTarget = node.expression.getText();
          const proof = this.binding(invocation, declaration, reference, writtenTarget);
          if (proof)
            return {
              caller: proof.caller,
              callee: proof.callee,
              writtenTarget,
              invocation,
              reference,
              declaration,
            };
        }
      }
      return undefined;
    };
    let skipped = 0;
    const scan = (node: ts.Node): boolean | undefined => {
      const candidate = visit(node);
      if (candidate) {
        if (skipped < page.offset) skipped++;
        else candidates.push(candidate);
      }
      if (candidates.length === page.limit) return true;
      return ts.forEachChild(node, scan);
    };
    for (const path of paths) {
      const source = this.program.getSourceFile(resolve(virtualRoot, path));
      if (source && scan(source)) break;
    }
    return candidates;
  }

  private byteStart(node: ts.Node): number {
    const source = node.getSourceFile();
    return this.offset(source) + Buffer.byteLength(source.text.slice(0, node.getStart(source)));
  }

  private offset(source: ts.SourceFile): number {
    return this.byteOffsets.get(source.fileName.slice(virtualRoot.length + 1)) ?? 0;
  }

  /** Independently confirms the conventional TypeScript App Router entry used for backend selection. */
  hasHttpEntry(root: string, source: ReadonlyMap<string, string>): boolean {
    const prefix = root === '.' ? '' : `${root}/`;
    const manifest = source.get(`${prefix}package.json`);
    if (!manifest) return false;
    try {
      const parsed = appManifest.safeParse(JSON.parse(manifest));
      if (!parsed.success || !(parsed.data.dependencies?.next ?? parsed.data.devDependencies?.next))
        return false;
    } catch {
      return false;
    }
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

  private coversInvocation(span: SourceRange, call: ts.CallExpression): boolean {
    const opening = call.getChildren().find((node) => node.kind === ts.SyntaxKind.OpenParenToken);
    return opening !== undefined && this.coversThrough(span, call, opening.end);
  }

  private coversThrough(span: SourceRange, node: ts.Node, end: number): boolean {
    const source = node.getSourceFile();
    return (
      source.fileName === resolve(virtualRoot, span.path) &&
      span.startByte <= this.byteStart(node) &&
      span.endByte >= this.offset(source) + Buffer.byteLength(source.text.slice(0, end))
    );
  }

  private name(node: ts.FunctionDeclaration | ts.MethodDeclaration): string {
    const name = node.name?.getText() ?? '';
    return ts.isMethodDeclaration(node) && ts.isClassDeclaration(node.parent) && node.parent.name
      ? `${node.parent.name.text}.${name}`
      : name;
  }

  private valueReceiver(
    call: ts.CallExpression,
    target: ts.FunctionDeclaration | ts.MethodDeclaration,
  ): boolean {
    const expression = call.expression;
    const reference = ts.isPropertyAccessExpression(expression)
      ? expression.expression
      : expression;
    if (!ts.isIdentifier(reference)) return false;
    const symbol = this.checker.getSymbolAtLocation(reference);
    if (!symbol) return false;
    if (!ts.isPropertyAccessExpression(expression)) {
      const callable = this.valueSymbol(symbol);
      return (
        callable?.valueDeclaration === target &&
        !this.hasOtherSymbolUses(
          callable,
          target.name,
          (use) => ts.isCallExpression(use.parent) && use.parent.expression === use,
        )
      );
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
    const enclosing = ts.findAncestor(
      receiver,
      (node) => ts.isFunctionLike(node) || ts.isModuleBlock(node),
    );
    if (!enclosing || !ts.isFunctionLike(enclosing)) return false;
    const owner = target.parent;
    if (!ts.isClassDeclaration(owner) || !ts.isIdentifier(target.name)) return false;
    const constructor = this.valueSymbol(
      this.checker.getSymbolAtLocation(receiver.initializer.expression),
    );
    if (constructor?.valueDeclaration !== owner) return false;

    // A const binding keeps the reference stable. Other uses may mutate or escape the instance.
    if (
      this.containsRuntimeUse(
        receiver.getSourceFile(),
        (node) =>
          ts.isIdentifier(node) &&
          node !== receiver.name &&
          node !== reference &&
          this.checker.getSymbolAtLocation(node) === symbol,
      )
    )
      return false;

    return this.unchangedMethod(owner, constructor, receiver.initializer, target);
  }

  private unchangedMethod(
    owner: ts.ClassDeclaration,
    constructor: ts.Symbol,
    allocation: ts.NewExpression,
    target: ts.MethodDeclaration,
  ): boolean {
    if (owner.heritageClauses?.some((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword))
      return false;
    if (
      [owner, ...owner.members].some(
        (node) => ts.canHaveDecorators(node) && ts.getDecorators(node)?.length,
      ) ||
      owner.members.some((member) => member.name && ts.isComputedPropertyName(member.name))
    )
      return false;
    const initializer = owner.members.find(ts.isConstructorDeclaration);
    if (
      initializer?.body &&
      this.containsRuntimeUse(
        initializer.body,
        (node) => ts.isReturnStatement(node) && node.expression !== undefined,
      )
    )
      return false;
    const key = target.name.getText();
    if (
      this.containsRuntimeUse(owner, (node) => {
        if (node.kind !== ts.SyntaxKind.ThisKeyword) return false;
        const access = node.parent;
        return (
          !ts.isPropertyAccessExpression(access) ||
          access.expression !== node ||
          access.name.text === '__proto__' ||
          access.name.text === 'constructor' ||
          access.name.text === key
        );
      })
    )
      return false;

    // A class or a second instance that escapes can expose the prototype to mutation.
    return !this.hasOtherSymbolUses(
      constructor,
      owner.name,
      (use) => use === allocation.expression || this.callsOwnStaticMethod(use, owner),
    );
  }

  private callsOwnStaticMethod(receiver: ts.Identifier, owner: ts.ClassDeclaration): boolean {
    const access = receiver.parent;
    if (
      !ts.isPropertyAccessExpression(access) ||
      access.expression !== receiver ||
      !ts.isCallExpression(access.parent) ||
      access.parent.expression !== access ||
      receiver.getSourceFile() !== owner.getSourceFile() ||
      receiver.pos < owner.pos ||
      receiver.end > owner.end
    )
      return false;
    const declaration = this.checker.getSymbolAtLocation(access.name)?.valueDeclaration;
    return (
      !!declaration &&
      ts.isMethodDeclaration(declaration) &&
      declaration.parent === owner &&
      declaration.modifiers?.some((part) => part.kind === ts.SyntaxKind.StaticKeyword) === true
    );
  }

  private hasOtherSymbolUses(
    symbol: ts.Symbol,
    declarationName: ts.Node | undefined,
    allows: (use: ts.Identifier) => boolean,
  ): boolean {
    return this.program.getSourceFiles().some((file) =>
      this.containsRuntimeUse(file, (node) => {
        if (ts.isImportDeclaration(node) && this.includesNamespaceExport(node, symbol)) return true;
        return (
          ts.isIdentifier(node) &&
          node !== declarationName &&
          !ts.isImportSpecifier(node.parent) &&
          this.valueSymbol(this.checker.getSymbolAtLocation(node)) === symbol &&
          !allows(node)
        );
      }),
    );
  }

  private includesNamespaceExport(imported: ts.ImportDeclaration, target: ts.Symbol): boolean {
    const clause = imported.importClause;
    if (
      !clause ||
      clause.isTypeOnly ||
      !clause.namedBindings ||
      !ts.isNamespaceImport(clause.namedBindings)
    )
      return false;
    const importedModule = this.checker.getSymbolAtLocation(imported.moduleSpecifier);
    return (
      !!importedModule &&
      this.checker
        .getExportsOfModule(importedModule)
        .some(
          (entry) =>
            (entry.flags & ts.SymbolFlags.Alias ? this.checker.getAliasedSymbol(entry) : entry) ===
            target,
        )
    );
  }

  private containsRuntimeUse(node: ts.Node, match: (node: ts.Node) => boolean): boolean {
    function visit(child: ts.Node): true | undefined {
      if (ts.isTypeNode(child)) return undefined;
      return match(child) ? true : ts.forEachChild(child, visit);
    }
    return visit(node) === true;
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
    span: SourceRange,
    predicate: (node: ts.Node) => node is T,
  ): T | undefined {
    const source = this.program.getSourceFile(resolve(virtualRoot, span.path));
    if (!source) return undefined;
    const encoded = Buffer.from(source.text);
    const start = span.startByte - this.offset(source);
    const end = span.endByte - this.offset(source);
    if (start < 0 || end > encoded.length || end <= start) return undefined;
    const low = encoded.subarray(0, start).toString().length;
    const high = encoded.subarray(0, end).toString().length;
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
