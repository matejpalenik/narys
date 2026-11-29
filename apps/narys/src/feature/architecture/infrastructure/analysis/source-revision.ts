import type { Node } from 'web-tree-sitter';
import type { RepositoryReadFile } from '../../application/repository-reader';
import { CommitSha, RepositoryPath } from '../../domain/identity';
import { SourceElementKind } from '../../domain/observations';
import { PythonSyntax, type PythonModule } from './python-syntax';
import { SourceLanguage, SourceSyntax } from './source-syntax';

const qualifiedName =
  /^[\p{ID_Start}_$][\p{ID_Continue}$]*(?:\.[\p{ID_Start}_$][\p{ID_Continue}$]*)*$/u;

/** One bounded repository inventory supplied at an immutable Git revision. */
export interface PinnedSourceRevision {
  readonly revision: string;
  readonly files: readonly RepositoryReadFile[];
}

/** Decisive source coordinates extracted from a parsed file. */
export interface SyntaxLocation {
  readonly path: string;
  readonly startLine: number;
  readonly endLine: number;
}

/** A named declaration that owns the body containing an explicit call. */
export interface CallOwner {
  readonly path: string;
  readonly key: string;
  readonly name: string;
  readonly kind: typeof SourceElementKind.function | typeof SourceElementKind.method;
  readonly location: SyntaxLocation;
}

/** A declaration and its lexical coverage for checking absence of a direct call. */
export interface OwnerDeclaration extends CallOwner {
  readonly checkedBody: SyntaxLocation;
  readonly hasDynamicCalls: boolean;
  readonly renameFingerprint: string | undefined;
  readonly canPinBody: boolean;
}

/** A call as written at a declared function or method body, with no runtime binding implied. */
export interface DirectCall {
  readonly owner: CallOwner;
  readonly target: string;
  readonly location: SyntaxLocation;
  readonly returns: boolean;
  readonly soleReturnCall: boolean;
  readonly receiverUnshadowed: boolean;
}

/** Syntax facts from one checked file. */
interface AnalyzedFile {
  readonly path: string;
  readonly calls: readonly DirectCall[];
  readonly declarations: readonly OwnerDeclaration[];
  readonly python?: PythonModule;
}

/** Extracts bounded calls and explicit Python bindings from pinned source. */
export class SourceRevision {
  private constructor(
    readonly revision: string,
    readonly files: ReadonlyMap<string, RepositoryReadFile>,
    readonly modules: ReadonlyMap<string, PythonModule>,
    readonly calls: readonly DirectCall[],
    readonly declarations: ReadonlyMap<string, OwnerDeclaration>,
    readonly unreadablePaths: ReadonlySet<string>,
    readonly valid: boolean,
  ) {}

  /** Rejects invalid pins, duplicate paths and partial source parses as incomplete. */
  static async read(input: PinnedSourceRevision): Promise<SourceRevision> {
    const files = new Map(input.files.map((file) => [file.path, file]));
    const valid =
      CommitSha.decode(input.revision)?.value === input.revision &&
      files.size === input.files.length &&
      SourceSyntax.withinBounds(input.files) &&
      input.files.every(({ path }) => RepositoryPath.decode(path) !== undefined);
    if (!valid) {
      return new SourceRevision(
        input.revision,
        new Map(),
        new Map(),
        [],
        new Map(),
        new Set(),
        false,
      );
    }

    const candidates = input.files.flatMap((file) => {
      const language = SourceSyntax.language(file.path);
      if (language === undefined) return [];
      return [
        SourceSyntax.inspect(file, language, (root) => this.extract(file, language, root)).then(
          (analysis) => ({ path: file.path, analysis }),
        ),
      ];
    });
    const results = await Promise.all(candidates);
    const parsed = results.flatMap(({ analysis }) => (analysis ? [analysis] : []));
    const modules = new Map(
      parsed.flatMap(({ path, python }) => (python === undefined ? [] : [[path, python] as const])),
    );
    return new SourceRevision(
      input.revision,
      files,
      modules,
      parsed.flatMap(({ calls }) => calls),
      new Map(
        parsed.flatMap(({ declarations }) =>
          declarations.map((owner) => [owner.key, owner] as const),
        ),
      ),
      new Set(results.flatMap(({ path, analysis }) => (analysis ? [] : [path]))),
      true,
    );
  }

  /** Whether the supplied revision inventory parsed completely. */
  get complete(): boolean {
    return this.valid && this.unreadablePaths.size === 0;
  }

  /** Resolves a fully qualified owner only if the decoded source had exactly one declaration. */
  owner(path: string, name: string): OwnerDeclaration | undefined {
    return this.declarations.get(SourceRevision.ownerKey(path, name));
  }

  /** Converts tree-sitter's zero-based coordinates to GitHub source lines. */
  static locate(path: string, node: Node): SyntaxLocation {
    const startLine = node.startPosition.row + 1;
    const endLine = node.endPosition.row + Number(node.endPosition.column > 0);
    return { path, startLine, endLine: Math.max(startLine, endLine) };
  }

  private static extract(
    file: RepositoryReadFile,
    language: SourceLanguage,
    root: Node,
  ): AnalyzedFile {
    const python = language === SourceLanguage.python;
    const declarations = python
      ? ['function_definition']
      : ['function_declaration', 'method_definition'];
    const candidates = root.descendantsOfType(declarations).flatMap((node) => {
      const name = this.qualifiedOwner(node, language);
      const nameNode = node.childForFieldName('name');
      if (!name || !nameNode || !node.childForFieldName('body')) return [];
      const parent = SourceSyntax.owner(node, language);
      const kind =
        node.type === 'method_definition' || parent?.type === 'class_definition'
          ? SourceElementKind.method
          : SourceElementKind.function;
      return [
        {
          node,
          owner: {
            path: file.path,
            key: this.ownerKey(file.path, name),
            name,
            kind,
            location: this.locate(file.path, nameNode),
          },
        },
      ];
    });
    const counts = new Map<string, number>();
    for (const { owner } of candidates) counts.set(owner.key, (counts.get(owner.key) ?? 0) + 1);
    const declared = new Map(
      candidates
        .filter(({ owner }) => counts.get(owner.key) === 1)
        .map((candidate) => [candidate.node.id, candidate]),
    );
    const ownedReturns = new Map<number, number>();
    if (python) {
      for (const node of root.descendantsOfType('return_statement')) {
        const owner = SourceSyntax.owner(node, language);
        if (owner && declared.has(owner.id)) {
          ownedReturns.set(owner.id, (ownedReturns.get(owner.id) ?? 0) + 1);
        }
      }
    }

    const calls: DirectCall[] = [];
    const dynamic = new Set<number>();
    for (const call of root.descendantsOfType(python ? 'call' : 'call_expression')) {
      const ownerNode = SourceSyntax.owner(call, language);
      if (!ownerNode || !SourceSyntax.insideBody(call, ownerNode)) continue;
      const owner = declared.get(ownerNode.id)?.owner;
      if (owner === undefined) continue;
      const target = call.childForFieldName('function')?.text;
      if (!target || !qualifiedName.test(target) || target.length > 120) {
        dynamic.add(ownerNode.id);
        continue;
      }
      const returns = call.parent?.type === 'return_statement';
      calls.push({
        owner,
        target,
        location: this.locate(file.path, call),
        returns,
        soleReturnCall: python && returns && ownedReturns.get(ownerNode.id) === 1,
        receiverUnshadowed:
          !python || PythonSyntax.unshadowed(ownerNode, target.split('.')[0] ?? ''),
      });
    }
    const lines = file.content.split('\n');
    const allNamesUnique = candidates.every(({ owner }) => counts.get(owner.key) === 1);
    return {
      path: file.path,
      calls,
      declarations: [...declared.values()].map(({ node, owner }) => {
        const checkedBody = this.locate(file.path, node);
        const canPinBody =
          checkedBody.endLine <= 100_000 &&
          checkedBody.endLine - checkedBody.startLine < 40 &&
          lines.slice(checkedBody.startLine - 1, checkedBody.endLine).join('\n').length <= 8_000;
        return {
          ...owner,
          checkedBody,
          hasDynamicCalls: dynamic.has(node.id),
          renameFingerprint: allNamesUnique ? this.renameSignature(node, owner.path) : undefined,
          canPinBody,
        };
      }),
      ...(python ? { python: PythonSyntax.read(root) } : {}),
    };
  }

  private static renameSignature(node: Node, path: string): string | undefined {
    const parent = node.parent;
    const name = node.childForFieldName('name');
    if (!name || !parent) return undefined;
    const topLevelExport = parent.type === 'export_statement' && parent.parent?.type === 'program';
    if (!topLevelExport && parent.type !== 'program' && parent.type !== 'module') return undefined;
    return JSON.stringify([
      path,
      node.type,
      topLevelExport
        ? parent.children.filter(({ id }) => id !== node.id).map(({ text }) => text)
        : [],
      node.children.filter(({ id }) => id !== name.id).map(({ text }) => text),
    ]);
  }

  /** Identifies an owner by its qualified name and exact file path. */
  static ownerKey(path: string, name: string): string {
    return JSON.stringify([path, name]);
  }

  private static qualifiedOwner(node: Node, language: SourceLanguage): string | undefined {
    const names: string[] = [];
    for (
      let subject: Node | undefined = node;
      subject !== undefined;
      subject = SourceSyntax.owner(subject, language)
    ) {
      const name = subject.childForFieldName('name')?.text;
      if (!name || !qualifiedName.test(name)) return undefined;
      names.unshift(name);
    }
    const name = names.join('.');
    return name.length <= 120 ? name : undefined;
  }
}
