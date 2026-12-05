import ts from 'typescript';
import type {
  Association,
  IdentityKey,
  RecordId,
  RecordKind,
  Record_Callable,
  Record_SourceSpan,
} from '../../../../../../../docs/sir/executable/generated/model';
import { CanonicalIdentity, type SourceOrigin } from '../../domain/canonical-identity';
import type { SirDraft } from '../../domain/sir-draft';
import { PinnedEvidence } from '../../domain/source-evidence';
import { StructuralKnowledge } from '../../domain/structural-knowledge';
import { TypeScriptBodyAnalysis } from './typescript-body-analysis';
import { TypeScriptProjects, type TypeScriptProject } from './typescript-projects';

export type { TypeScriptProject } from './typescript-projects';

/** Immutable bytes from the acquisition manifest, including compiler configuration if supplied. */
export interface AcquiredTypeScriptFile {
  readonly path: string;
  readonly bytes: Uint8Array;
}

/** One pinned repository analysis and its deterministic producer metadata. */
export interface TypeScriptAnalysisInput {
  readonly origin: SourceOrigin;
  readonly files: readonly AcquiredTypeScriptFile[];
  readonly startedAt: string;
  readonly projects?: readonly TypeScriptProject[];
}

type DeclaredType = RecordId<'ClassDeclaration' | 'InterfaceDeclaration' | 'TypeDeclaration'>;
type CallableSyntax =
  | ts.FunctionDeclaration
  | ts.MethodDeclaration
  | ts.MethodSignature
  | ts.ConstructorDeclaration
  | ts.AccessorDeclaration;

/** Extracts TypeScript declaration and callable contracts from immutable file bytes. */
export class TypeScriptSirAnalysis {
  private static readonly virtualRoot = '/narys-source';

  /** Converts the compiler's virtual path to its authorized repository identity. */
  static repositoryPath(virtualPath: string): string {
    const root = `${this.virtualRoot}/`;
    return virtualPath.startsWith(root) ? virtualPath.slice(root.length) : virtualPath;
  }

  /** Builds source-backed structural records without executing the analyzed application. */
  extract(input: TypeScriptAnalysisInput): SirDraft {
    const files = new Map<string, string>();
    const digests = new Map<string, ReturnType<typeof CanonicalIdentity.sha256>>();
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    for (const { path, bytes } of input.files) {
      PinnedEvidence.assertPath(path);
      if (digests.has(path)) throw new TypeError('Duplicate TypeScript analysis input path');
      digests.set(path, CanonicalIdentity.sha256(bytes));
      if (TypeScriptSirAnalysis.isSource(path) || path.endsWith('.json')) {
        files.set(path, decoder.decode(bytes));
      }
    }
    const digest = CanonicalIdentity.sha256(
      CanonicalIdentity.serialize([...digests].map(([path, digest]) => ({ path, digest }))),
    );
    const knowledge = new StructuralKnowledge(input.origin, {
      id: `ts-${Buffer.from(digest, 'hex').toString('base64url')}`,
      producer: 'typescript',
      producerVersion: ts.version,
      inputSha256: digest,
      startedAt: input.startedAt,
    });
    const defaultRoots = [...files.keys()].filter(TypeScriptSirAnalysis.isSource);
    const selection =
      input.projects === undefined
        ? TypeScriptProjects.select(files, defaultRoots, TypeScriptSirAnalysis.virtualRoot)
        : { projects: input.projects, issues: [] };
    const examined = new Set<string>();
    const programs = selection.projects.map((project) => {
      const program = this.program(files, project);
      const declarations = new TypeScriptDeclarations(
        input.origin,
        knowledge,
        digests,
        program.getTypeChecker(),
      );
      const sources = program.getSourceFiles().filter((source) => {
        const path = TypeScriptSirAnalysis.repositoryPath(source.fileName);
        if (!digests.has(path) || !TypeScriptSirAnalysis.isSource(path) || examined.has(path))
          return false;
        examined.add(path);
        return true;
      });
      return { declarations, sources };
    });
    for (const { declarations, sources } of programs)
      for (const source of sources) declarations.establishTypes(source);
    for (const { declarations, sources } of programs)
      for (const source of sources) declarations.establishCallables(source);
    for (const { declarations } of programs) {
      declarations.establishBodies();
    }
    const unexamined = defaultRoots.filter((path) => !examined.has(path)).length;
    if (unexamined > 0 || selection.issues.length > 0) {
      const identity = {
        policy: 'contextual-finding' as const,
        key: CanonicalIdentity.tuple([knowledge.revision.id, 'typescript-project-coverage']),
      };
      const gap = CanonicalIdentity.recordId<'AnalysisGap'>(input.origin, identity);
      knowledge.establish({
        id: gap,
        kind: 'AnalysisGap',
        identity,
        evidenceIds: [],
        subjectId: knowledge.revision.id,
        reason: [
          ...(unexamined === 0
            ? []
            : [
                unexamined +
                  ' pinned TypeScript files were outside the established compiler programs.',
              ]),
          ...selection.issues,
        ].join(' '),
      });
      knowledge.assess({
        subjectId: knowledge.revision.id,
        analysis: 'structure',
        status: examined.size > 0 ? 'partial' : 'not-assessed',
        gapIds: [gap],
      });
    }
    return knowledge.assemble();
  }

  private static isSource(this: void, path: string): boolean {
    return /\.(?:[cm]?ts|tsx)$/u.test(path);
  }

  private program(files: ReadonlyMap<string, string>, project: TypeScriptProject): ts.Program {
    const root = TypeScriptSirAnalysis.virtualRoot;
    const normalize = (path: string): string => TypeScriptSirAnalysis.repositoryPath(path);
    const directories = new Set([root]);
    for (const path of files.keys()) {
      for (let split = path.indexOf('/'); split !== -1; split = path.indexOf('/', split + 1)) {
        directories.add(`${root}/${path.slice(0, split)}`);
      }
    }
    const options: ts.CompilerOptions = {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      jsx: ts.JsxEmit.Preserve,
      ...project.compilerOptions,
      noLib: true,
      types: [],
      noEmit: true,
    };
    const host = ts.createCompilerHost(options);
    host.fileExists = (path) => files.has(normalize(path));
    host.readFile = (path) => files.get(normalize(path));
    host.realpath = (path) => path;
    host.getCurrentDirectory = () => root;
    host.directoryExists = (path) => directories.has(path);
    host.getDirectories = () => [];
    host.getSourceFile = (path, target) => {
      const key = normalize(path);
      const text = files.get(key);
      return text === undefined ? undefined : ts.createSourceFile(path, text, target, true);
    };
    return ts.createProgram(
      project.rootFiles.map((file) => `${root}/${file}`),
      options,
      host,
    );
  }
}

class TypeScriptDeclarations {
  private readonly moduleIds = new Map<string, RecordId<'SourceModule'>>();
  private readonly types = new Map<ts.Declaration, DeclaredType>();
  private readonly bodies: {
    source: ts.SourceFile;
    body: ts.Block;
    owner: RecordId<'Callable'>;
  }[] = [];

  constructor(
    private readonly origin: SourceOrigin,
    private readonly knowledge: StructuralKnowledge,
    private readonly digests: ReadonlyMap<string, ReturnType<typeof CanonicalIdentity.sha256>>,
    private readonly checker: ts.TypeChecker,
  ) {}

  establishTypes(source: ts.SourceFile): void {
    if (source.text.length === 0) return;
    const path = TypeScriptSirAnalysis.repositoryPath(source.fileName);
    const span = this.span(source, 0, source.text.length, true);
    const identity = CanonicalIdentity.sourceModuleKey(path);
    const id = CanonicalIdentity.recordId<'SourceModule'>(this.origin, identity);
    this.knowledge.establish({
      kind: 'SourceModule',
      id,
      identity,
      descriptiveName: path,
      evidenceIds: [span],
    });
    this.moduleIds.set(path, id);
    for (const node of source.statements) {
      if (
        ts.isClassDeclaration(node) ||
        ts.isInterfaceDeclaration(node) ||
        ts.isTypeAliasDeclaration(node) ||
        ts.isEnumDeclaration(node)
      ) {
        if (node.name === undefined) continue;
        const declaration = ts.isClassDeclaration(node)
          ? this.declaration(source, node, 'ClassDeclaration', node.name.text)
          : ts.isInterfaceDeclaration(node)
            ? this.declaration(source, node, 'InterfaceDeclaration', node.name.text)
            : this.declaration(source, node, 'TypeDeclaration', node.name.text);
        this.knowledge.establish(declaration);
        this.types.set(node, declaration.id);
        this.knowledge.associate(this.relation('Declares', id, declaration.id));
      }
    }
  }

  establishCallables(source: ts.SourceFile): void {
    const moduleId = this.moduleIds.get(TypeScriptSirAnalysis.repositoryPath(source.fileName));
    if (moduleId === undefined) return;
    for (const node of source.statements) {
      if (ts.isFunctionDeclaration(node) && node.name !== undefined) {
        this.knowledge.associate(
          this.relation(
            'Declares',
            moduleId,
            this.callable(source, node, node.name.text, 'function'),
          ),
        );
      }
      if (!ts.isClassDeclaration(node) && !ts.isInterfaceDeclaration(node)) continue;
      const type = this.types.get(node);
      if (type === undefined) continue;
      for (const member of node.members) {
        let callable: RecordId<'Callable'> | undefined;
        if (ts.isMethodDeclaration(member) || ts.isMethodSignature(member)) {
          callable = this.callable(source, member, member.name.getText(source), 'method');
        } else if (ts.isConstructorDeclaration(member)) {
          callable = this.callable(source, member, 'constructor', 'constructor');
        } else if (ts.isGetAccessorDeclaration(member) || ts.isSetAccessorDeclaration(member)) {
          callable = this.callable(source, member, member.name.getText(source), 'accessor');
        }
        if (callable !== undefined)
          this.knowledge.associate(this.relation('StructuralPart', type, callable));
      }
    }
    this.knowledge.assess({
      subjectId: moduleId,
      analysis: 'structure',
      status: 'not-assessed',
      gapIds: [],
    });
  }

  establishBodies(): void {
    for (const { source, body, owner } of this.bodies) {
      new TypeScriptBodyAnalysis(
        this.origin,
        this.knowledge,
        owner,
        (node) => this.span(source, node.getStart(source), node.getEnd()),
        (call) => this.declaredTarget(call),
      ).analyze(body);
    }
  }

  private callable(
    source: ts.SourceFile,
    node: CallableSyntax,
    name: string,
    callableKind: NonNullable<Record_Callable['callableKind']>,
  ): RecordId<'Callable'> {
    const record = this.declaration(source, node, 'Callable', name);
    this.knowledge.establish({ ...record, callableName: name, callableKind });
    for (const parameter of node.parameters) {
      const name = parameter.name.getText(source);
      const declaration = this.declaration(source, parameter, 'OperationInput', name);
      const declaredInputTypeId = this.declaredInputType(parameter);
      this.knowledge.establish({
        ...declaration,
        inputName: name,
        ...(declaredInputTypeId === undefined ? {} : { declaredInputTypeId }),
      });
      this.knowledge.associate(this.relation('CallableHasInput', record.id, declaration.id));
    }
    if (node.type !== undefined) {
      const outcome = this.declaration(
        source,
        node.type,
        'DeclaredOutcome',
        node.type.getText(source),
      );
      this.knowledge.establish(outcome);
      this.knowledge.associate(this.relation('CallableHasOutcome', record.id, outcome.id));
    }
    if ('body' in node && node.body !== undefined) {
      this.bodies.push({ source, body: node.body, owner: record.id });
    }
    return record.id;
  }

  private declaredInputType(node: ts.ParameterDeclaration): DeclaredType | undefined {
    if (node.type === undefined || !ts.isTypeReferenceNode(node.type)) return undefined;
    const symbol = this.checker.getSymbolAtLocation(node.type.typeName);
    if (symbol === undefined) return undefined;
    const resolved =
      (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? this.checker.getAliasedSymbol(symbol) : symbol;
    for (const declaration of resolved.declarations ?? []) {
      const record = this.knownDeclaration(declaration);
      if (
        record?.kind === 'ClassDeclaration' ||
        record?.kind === 'InterfaceDeclaration' ||
        record?.kind === 'TypeDeclaration'
      )
        return record.id;
    }
    return undefined;
  }

  private declaredTarget(
    call: ts.CallExpression | ts.NewExpression,
  ): RecordId<'Callable'> | undefined {
    const anchor = ts.isPropertyAccessExpression(call.expression)
      ? call.expression.name
      : call.expression;
    const symbol = this.checker.getSymbolAtLocation(anchor);
    if (symbol === undefined) return undefined;
    const resolved =
      (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? this.checker.getAliasedSymbol(symbol) : symbol;
    if (!resolved.declarations?.some((node) => this.knownDeclaration(node)?.kind === 'Callable'))
      return undefined;
    const declaration = this.checker.getResolvedSignature(call)?.getDeclaration();
    const target = declaration === undefined ? undefined : this.knownDeclaration(declaration);
    return target?.kind === 'Callable' ? target.id : undefined;
  }

  private knownDeclaration(node: ts.Declaration) {
    const source = node.getSourceFile();
    const path = TypeScriptSirAnalysis.repositoryPath(source.fileName);
    if (!this.digests.has(path)) return undefined;
    return this.knowledge.find(
      CanonicalIdentity.recordId(this.origin, this.declarationKey(source, node)),
    );
  }

  private declaration<Kind extends RecordKind>(
    source: ts.SourceFile,
    node: ts.Node,
    kind: Kind,
    descriptiveName: string,
  ) {
    const start = node.getStart(source);
    const end = node.getEnd();
    const identity = this.declarationKey(source, node);
    return {
      kind,
      id: CanonicalIdentity.recordId<Kind>(this.origin, identity),
      identity,
      descriptiveName,
      evidenceIds: [this.span(source, start, end)],
    };
  }

  private declarationKey(source: ts.SourceFile, node: ts.Node): IdentityKey {
    return {
      policy: 'source-declaration',
      key: CanonicalIdentity.tuple([
        TypeScriptSirAnalysis.repositoryPath(source.fileName),
        node.getStart(source),
        node.getEnd(),
        node.kind,
      ]),
    };
  }

  private span(
    source: ts.SourceFile,
    first: number,
    last: number,
    file = false,
  ): RecordId<'SourceSpan'> {
    const path = TypeScriptSirAnalysis.repositoryPath(source.fileName);
    const fileSha256 = this.digests.get(path);
    if (fileSha256 === undefined)
      throw new TypeError('Source file is not in the acquired analysis scope');
    const start = source.getLineAndCharacterOfPosition(first);
    const end = source.getLineAndCharacterOfPosition(last);
    const startByte = Buffer.byteLength(source.text.slice(0, first));
    const endByteExclusive = Buffer.byteLength(source.text.slice(0, last));
    const granularity = file ? 'line' : 'column';
    const sourcePath = { path, startByte, endByteExclusive, granularity } as const;
    const identity = CanonicalIdentity.spanKey(this.origin, sourcePath);
    const id = CanonicalIdentity.recordId<'SourceSpan'>(this.origin, identity);
    const value: Record_SourceSpan = {
      ...sourcePath,
      id,
      kind: 'SourceSpan',
      identity,
      evidenceIds: [],
      revisionId: this.knowledge.revision.id,
      fileSha256,
      startLine: start.line + 1,
      endLine: end.line + 1,
      ...(file
        ? {}
        : {
            startColumn: [...source.text.slice(first - start.character, first)].length + 1,
            endColumn: [...source.text.slice(last - end.character, last)].length,
          }),
    };
    this.knowledge.establish(value);
    return id;
  }

  private relation<
    Kind extends Association['kind'],
    Source extends RecordId,
    Target extends RecordId,
  >(kind: Kind, sourceId: Source, targetId: Target) {
    return {
      kind,
      sourceId,
      targetId,
      id: CanonicalIdentity.associationId(kind, sourceId, targetId),
    };
  }
}
