import { basename, dirname } from 'node:path';
import ts from 'typescript';
import type {
  Association,
  IdentityKey,
  RecordId,
  RecordKind,
  Record_Callable,
  Record_SourceModule,
  Record_SourceSpan,
  SirRecord,
} from '@narys/semantic-model';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import type { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import {
  AssociationKinds,
  ExtensionFields,
  FacetKinds,
  RecordKinds,
} from '@narys/semantic-model/vocabulary';
import { StructuralKnowledge } from '../../domain/structural-knowledge';
import {
  type DeclaredCallTarget,
  type ImplementationTarget,
  type ImplementationTargets,
  TypeScriptBodyAnalysis,
} from './typescript-body-analysis';
import type { TypeScriptBodyCache, BodyMaterializer } from './typescript-body-cache';
import type { BodyCapture } from './typescript-body-fragment';
import { TypeScriptCallbackTargets } from './typescript-callback-targets';
import { TypeScriptClassUses } from './typescript-class-uses';
import { TypeScriptConstructedReceivers } from './typescript-constructed-receivers';
import { TypeScriptNextBrowserRequests } from './typescript-next-browser-requests';
import { TypeScriptModuleReferences } from './typescript-module-references';
import {
  NextAppRouterKnowledge,
  TypeScriptNextRoutes,
  type NextRoute,
} from './typescript-next-routes';
import { TypeScriptProjects, type TypeScriptProject } from './typescript-projects';
import { TypeScriptStaticDispatch } from './typescript-static-dispatch';
import { TypeScriptSqlite, type StatementInvocations } from './typescript-sqlite';
import { TypeScriptWorkspaceLinks } from './typescript-workspace-links';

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
  /** Tracked path names allow the producer to detect missing or competing route inputs. */
  readonly inventoryPaths?: readonly string[];
  /** Configured source roots that can supply their declared local package dependencies. */
  readonly workspaceRoots?: readonly string[];
}

type DeclaredType = RecordId<
  | typeof RecordKinds.ClassDeclaration
  | typeof RecordKinds.InterfaceDeclaration
  | typeof RecordKinds.TypeDeclaration
>;
type CallableSyntax =
  | ts.FunctionDeclaration
  | ts.MethodDeclaration
  | ts.MethodSignature
  | ts.ConstructorDeclaration
  | ts.AccessorDeclaration
  | ts.ArrowFunction
  | ts.FunctionExpression;

/** Extracts TypeScript declaration and callable contracts from immutable file bytes. */
export class TypeScriptSirAnalysis {
  static readonly #virtualRoot = '/narys-source' as const;

  readonly #cache: TypeScriptBodyCache | undefined;
  public constructor(cache?: TypeScriptBodyCache) {
    this.#cache = cache;
  }

  /** Converts the compiler's virtual path to its authorized repository identity. */
  public static repositoryPath(virtualPath: string): string {
    const root = `${TypeScriptSirAnalysis.#virtualRoot}/`;
    return virtualPath.startsWith(root) ? virtualPath.slice(root.length) : virtualPath;
  }

  /** Builds source-backed structural records without executing the analyzed application. */
  public extract(input: TypeScriptAnalysisInput): SirDraft {
    return this.#cache
      ? this.#cache.build(input.origin.repository, (build) => this.#extract(input, build))
      : this.#extract(input);
  }

  #extract(input: TypeScriptAnalysisInput, build?: BodyMaterializer): SirDraft {
    const files = new Map<string, string>();
    const digests = new Map<string, ReturnType<typeof CanonicalIdentity.sha256>>();
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    for (const { path, bytes } of input.files) {
      PinnedEvidence.assertPath(path);
      if (digests.has(path)) throw new TypeError('Duplicate TypeScript analysis input path');
      digests.set(path, CanonicalIdentity.sha256(bytes));
      if (
        TypeScriptSirAnalysis.#isSource(path) ||
        path.endsWith('.json') ||
        TypeScriptNextRoutes.isConfiguration(path)
      ) {
        files.set(path, decoder.decode(bytes));
      }
    }
    const inventoryPaths = [
      ...new Set([...digests.keys(), ...(input.inventoryPaths ?? [])]),
    ].sort();
    const workspaceRoots = [...new Set(input.workspaceRoots ?? [])].sort();
    const sourceInputs = inventoryPaths.map((path) => ({
      path,
      digest: digests.get(path) ?? null,
    }));
    const digest = CanonicalIdentity.sha256(
      CanonicalIdentity.serialize(
        workspaceRoots.length > 1 ? { files: sourceInputs, workspaceRoots } : sourceInputs,
      ),
    );
    const knowledge = new StructuralKnowledge(input.origin, {
      id: `ts-${Buffer.from(digest, 'hex').toString('base64url')}`,
      producer: 'typescript',
      producerVersion: ts.version,
      inputSha256: digest,
      startedAt: input.startedAt,
    });
    const evidence = new TypeScriptSourceEvidence(input.origin, knowledge, digests);
    const nextRoutes = new TypeScriptNextRoutes(files, inventoryPaths);
    const nextKnowledge = new NextAppRouterKnowledge(input.origin, knowledge, (node, wholeFile) => {
      const source = node.getSourceFile();
      return evidence.establish(
        source,
        wholeFile ? 0 : node.getStart(source),
        node.getEnd(),
        wholeFile,
      );
    });
    const defaultRoots = [...files.keys()].filter(TypeScriptSirAnalysis.#isSource);
    const selection =
      input.projects === undefined
        ? TypeScriptProjects.select(files, defaultRoots, TypeScriptSirAnalysis.#virtualRoot)
        : { projects: input.projects, issues: [] };
    const examined = new Set<string>();
    const programCounts = new Map<string, number>();
    const links = new TypeScriptWorkspaceLinks(
      files,
      workspaceRoots,
      TypeScriptSirAnalysis.#virtualRoot,
    );
    const programs = selection.projects.map((project) => {
      const program = this.#program(files, project, links);
      const declarations = new TypeScriptDeclarations(
        input.origin,
        knowledge,
        digests,
        program,
        evidence,
        nextRoutes,
        nextKnowledge,
        selection.projects.length > 1,
      );
      const sources = program.getSourceFiles().filter((source) => {
        const path = TypeScriptSirAnalysis.repositoryPath(source.fileName);
        if (!digests.has(path) || !TypeScriptSirAnalysis.#isSource(path)) return false;
        programCounts.set(path, (programCounts.get(path) ?? 0) + 1);
        if (examined.has(path)) return false;
        examined.add(path);
        return true;
      });
      return { declarations, sources, program };
    });
    for (const { declarations, sources } of programs)
      for (const source of sources) declarations.establishTypes(source);
    for (const { declarations, sources } of programs)
      for (const source of sources) declarations.establishCallables(source);
    for (const { declarations, sources } of programs)
      declarations.establishModuleReferences(sources);
    for (const { declarations } of programs) declarations.establishBodyCallables();
    const implementations = new Map<
      RecordId<typeof RecordKinds.SourceSpan>,
      Map<string, ImplementationTarget>
    >();
    const applications = new Map<string, Set<RecordId<typeof RecordKinds.SourceSpan>>>();
    for (const { declarations } of programs)
      declarations.collectImplementationTargets(implementations, applications);
    for (const [id, entries] of applications)
      knowledge.resolveIn({
        id,
        kind: 'application-resolution',
        evidenceIds: [...entries].sort(),
      });
    const sharedInputs = new Set(
      [...programCounts].flatMap(([path, count]) => (count > 1 ? [path] : [])),
    );
    for (const { program, sources, declarations } of programs) {
      const eligible = sources.some((source) => source.text.includes('node:sqlite'))
        ? sources.filter(
            (source) =>
              !sharedInputs.has(TypeScriptSirAnalysis.repositoryPath(source.fileName)) &&
              program.getSyntacticDiagnostics(source).length === 0,
          )
        : [];
      const invocations = eligible.length
        ? new TypeScriptSqlite(program, input.origin, knowledge, (source, first, last) =>
            evidence.establish(source, first, last),
          ).establish(eligible)
        : undefined;
      declarations.establishBodies(implementations, sharedInputs, invocations, build);
    }
    for (const { declarations, sources } of programs)
      declarations.establishBrowserRequests(sources);
    nextKnowledge.establishApplications();
    const unexamined = defaultRoots.filter((path) => !examined.has(path));
    if (unexamined.length > 0 || selection.issues.length > 0) {
      const configurations =
        selection.issues.length === 0
          ? []
          : [...files.keys()].filter(
              (path) => path === 'tsconfig.json' || path.endsWith('/tsconfig.json'),
            );
      const spans = [...new Set([...unexamined, ...configurations])].flatMap((path) => {
        const text = files.get(path);
        if (!text) return [];
        const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest);
        return [evidence.establish(source, 0, text.length, true)];
      });
      if (spans.length === 0) {
        knowledge.assess({
          subjectId: knowledge.revision.id,
          analysis: 'structure',
          status: 'not-assessed',
          gapIds: [],
        });
        return knowledge.assemble(this.#cache?.assembly);
      }
      const identity = {
        policy: 'contextual-finding' as const,
        key: CanonicalIdentity.tuple([knowledge.revision.id, 'typescript-project-coverage']),
      };
      const gap = CanonicalIdentity.recordId<typeof RecordKinds.AnalysisGap>(
        input.origin,
        identity,
      );
      knowledge.establish({
        id: gap,
        kind: RecordKinds.AnalysisGap,
        identity,
        evidenceIds: spans,
        subjectId: knowledge.revision.id,
        reason: [
          ...(unexamined.length === 0
            ? []
            : [
                unexamined.length +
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
    return knowledge.assemble(this.#cache?.assembly);
  }

  static #isSource(this: void, path: string): boolean {
    return /\.(?:[cm]?ts|tsx)$/u.test(path);
  }

  #program(
    files: ReadonlyMap<string, string>,
    project: TypeScriptProject,
    links: TypeScriptWorkspaceLinks,
  ): ts.Program {
    const root = TypeScriptSirAnalysis.#virtualRoot;
    const options: ts.CompilerOptions = {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      jsx: ts.JsxEmit.Preserve,
      ...project.compilerOptions,
      types: [],
      noEmit: true,
    };
    const resolveExports =
      options.resolvePackageJsonExports !== false &&
      (options.moduleResolution === ts.ModuleResolutionKind.Node16 ||
        options.moduleResolution === ts.ModuleResolutionKind.NodeNext ||
        options.moduleResolution === ts.ModuleResolutionKind.Bundler);
    const realpath = (path: string) => (resolveExports ? links.resolve(path) : path);
    const normalize = (path: string) => TypeScriptSirAnalysis.repositoryPath(realpath(path));
    const directories = new Set([root, ...(resolveExports ? links.directories : [])]);
    for (const path of files.keys()) {
      for (let split = path.indexOf('/'); split !== -1; split = path.indexOf('/', split + 1)) {
        directories.add(`${root}/${path.slice(0, split)}`);
      }
    }
    const host = ts.createCompilerHost(options);
    const libraryDirectory = dirname(ts.getDefaultLibFilePath(options));
    const compilerLibrary = (path: string) =>
      dirname(path) === libraryDirectory && /^lib(?:\.[\w.]+)?\.d\.ts$/u.test(basename(path));
    // Language declarations come from the pinned compiler. All other lookups stay in the
    // acquired tree, including project dependencies and module resolution.
    host.fileExists = (path) =>
      files.has(normalize(path)) || (compilerLibrary(path) && ts.sys.fileExists(path));
    host.readFile = (path) =>
      files.get(normalize(path)) ?? (compilerLibrary(path) ? ts.sys.readFile(path) : undefined);
    host.realpath = realpath;
    host.getCurrentDirectory = () => root;
    host.directoryExists = (path) => directories.has(realpath(path)) || path === libraryDirectory;
    host.getDirectories = () => [];
    host.getSourceFile = (path, target) => {
      const text = host.readFile(path);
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
  readonly #moduleIds: Map<string, RecordId<typeof RecordKinds.SourceModule>> = new Map<
    string,
    RecordId<typeof RecordKinds.SourceModule>
  >();
  readonly #routes: Map<ts.SourceFile, NextRoute> = new Map<ts.SourceFile, NextRoute>();
  readonly #checker: ts.TypeChecker;
  readonly #staticDispatch: TypeScriptStaticDispatch;
  readonly #compilerScope: string | undefined;
  readonly #types: Map<ts.Declaration, DeclaredType> = new Map<ts.Declaration, DeclaredType>();
  readonly #bodies: {
    source: ts.SourceFile;
    body: ts.ConciseBody;
    owner: RecordId<typeof RecordKinds.Callable>;
  }[] = [];
  readonly #origin: SourceOrigin;
  readonly #knowledge: StructuralKnowledge;
  readonly #digests: ReadonlyMap<string, ReturnType<typeof CanonicalIdentity.sha256>>;
  readonly #program: ts.Program;
  readonly #evidence: TypeScriptSourceEvidence;
  readonly #nextRoutes: TypeScriptNextRoutes;
  readonly #nextKnowledge: NextAppRouterKnowledge;

  public constructor(
    origin: SourceOrigin,
    knowledge: StructuralKnowledge,
    digests: ReadonlyMap<string, ReturnType<typeof CanonicalIdentity.sha256>>,
    program: ts.Program,
    evidence: TypeScriptSourceEvidence,
    nextRoutes: TypeScriptNextRoutes,
    nextKnowledge: NextAppRouterKnowledge,
    distinguishPrograms: boolean,
  ) {
    this.#origin = origin;
    this.#knowledge = knowledge;
    this.#digests = digests;
    this.#program = program;
    this.#evidence = evidence;
    this.#nextRoutes = nextRoutes;
    this.#nextKnowledge = nextKnowledge;

    this.#checker = program.getTypeChecker();
    this.#staticDispatch = new TypeScriptStaticDispatch(program);
    if (distinguishPrograms) {
      const options = program.getCompilerOptions();
      this.#compilerScope = CanonicalIdentity.sha256(
        CanonicalIdentity.serialize(
          [
            [...program.getRootFileNames()].sort(),
            options.baseUrl ?? null,
            typeof options.pathsBasePath === 'string' ? options.pathsBasePath : null,
            options.paths ?? {},
            options.rootDirs ?? [],
            options.module ?? null,
            options.moduleResolution ?? null,
            options.moduleSuffixes ?? [],
            options.customConditions ?? [],
            options.resolvePackageJsonExports ?? null,
            options.resolvePackageJsonImports ?? null,
          ],
          'preserve',
        ),
      );
    }
  }

  public establishTypes(source: ts.SourceFile): void {
    if (source.text.length === 0) return;
    const path = TypeScriptSirAnalysis.repositoryPath(source.fileName);
    const span = this.#evidence.establish(source, 0, source.text.length, true);
    const identity = CanonicalIdentity.sourceModuleKey(path);
    const id = CanonicalIdentity.recordId<typeof RecordKinds.SourceModule>(this.#origin, identity);
    const routeAssessment = this.#nextRoutes.forModule(path, source, this.#checker);
    const route = routeAssessment?.route;
    const invalidSyntax =
      route !== undefined && this.#program.getSyntacticDiagnostics(source).length > 0;
    const verifiedRoute = route !== undefined && !invalidSyntax;
    const [dynamic] = route?.path.dynamicSegments ?? [];
    const sourceModule = {
      kind: RecordKinds.SourceModule,
      id,
      identity,
      descriptiveName: path,
      evidenceIds: [span],
      ...(verifiedRoute
        ? { facets: [{ kind: FacetKinds.NextjsAppRouter.RouteHandlerFile, evidenceIds: [span] }] }
        : {}),
      ...(verifiedRoute && dynamic !== undefined && route.path.dynamicSegments.length === 1
        ? {
            extensions: { [ExtensionFields.NextjsAppRouter.WrittenDynamicRouteSegment]: [dynamic] },
          }
        : {}),
    } satisfies Record_SourceModule;
    this.#knowledge.establish(sourceModule);
    if (verifiedRoute) this.#routes.set(source, route);
    const routeLimitation = invalidSyntax
      ? 'TypeScript syntax errors prevented verification of this route registration.'
      : routeAssessment?.limitation;
    if (routeLimitation !== undefined)
      this.#knowledge.discloseCoverageGap(id, 'nextjs_app_router', routeLimitation, [span]);
    this.#moduleIds.set(path, id);
    for (const node of source.statements) {
      if (
        ts.isClassDeclaration(node) ||
        ts.isInterfaceDeclaration(node) ||
        ts.isTypeAliasDeclaration(node) ||
        ts.isEnumDeclaration(node)
      ) {
        if (node.name === undefined) continue;
        const declaration = ts.isClassDeclaration(node)
          ? this.#declaration(source, node, RecordKinds.ClassDeclaration, node.name.text)
          : ts.isInterfaceDeclaration(node)
            ? this.#declaration(source, node, RecordKinds.InterfaceDeclaration, node.name.text)
            : this.#declaration(source, node, RecordKinds.TypeDeclaration, node.name.text);
        this.#knowledge.establish(declaration);
        this.#types.set(node, declaration.id);
        this.#knowledge.associate(this.#relation(AssociationKinds.Declares, id, declaration.id));
      }
    }
  }

  public establishCallables(source: ts.SourceFile): void {
    const moduleId = this.#moduleIds.get(TypeScriptSirAnalysis.repositoryPath(source.fileName));
    if (moduleId === undefined) return;
    for (const node of source.statements) {
      if (ts.isFunctionDeclaration(node) && node.name !== undefined) {
        this.#knowledge.associate(
          this.#relation(
            AssociationKinds.Declares,
            moduleId,
            this.#callable(source, node, node.name.text, 'function'),
          ),
        );
      }
      if (!ts.isClassDeclaration(node) && !ts.isInterfaceDeclaration(node)) continue;
      const type = this.#types.get(node);
      if (type === undefined) continue;
      for (const member of node.members) {
        let callable: RecordId<typeof RecordKinds.Callable> | undefined;
        if (ts.isMethodDeclaration(member) || ts.isMethodSignature(member)) {
          callable = this.#callable(source, member, member.name.getText(source), 'method');
        } else if (ts.isConstructorDeclaration(member)) {
          callable = this.#callable(source, member, 'constructor', 'constructor');
        } else if (ts.isGetAccessorDeclaration(member) || ts.isSetAccessorDeclaration(member)) {
          callable = this.#callable(source, member, member.name.getText(source), 'accessor');
        }
        if (callable !== undefined)
          this.#knowledge.associate(
            this.#relation(AssociationKinds.StructuralPart, type, callable),
          );
      }
    }
    this.#discoverFunctionExpressions(source, source, (callable) => {
      this.#knowledge.associate(this.#relation(AssociationKinds.Declares, moduleId, callable));
    });
    const route = this.#routes.get(source);
    const sourceModule = this.#knowledge.find(moduleId);
    if (route !== undefined && sourceModule?.kind === RecordKinds.SourceModule) {
      for (const method of route.handlers) {
        const handler = this.#knownDeclaration(method);
        if (handler?.kind === RecordKinds.Callable)
          this.#nextKnowledge.establish(route, sourceModule, handler, method.name);
      }
    }
    this.#knowledge.assess({
      subjectId: moduleId,
      analysis: 'structure',
      status: 'not-assessed',
      gapIds: [],
    });
  }

  public establishModuleReferences(sources: readonly ts.SourceFile[]): void {
    new TypeScriptModuleReferences(
      this.#origin,
      this.#checker,
      this.#knowledge,
      (source) => this.#moduleIds.get(TypeScriptSirAnalysis.repositoryPath(source.fileName)),
      (node) => {
        const source = node.getSourceFile();
        return this.#evidence.establish(source, node.getStart(source), node.getEnd());
      },
    ).establish(sources);
  }

  public establishBodyCallables(): void {
    for (const { source, body, owner } of this.#bodies) {
      this.#discoverFunctionExpressions(source, body, (callable) => {
        this.#knowledge.associate(this.#relation(AssociationKinds.StructuralPart, owner, callable));
      });
    }
  }

  public establishBodies(
    implementations: ImplementationTargets,
    sharedInputs: ReadonlySet<string>,
    invocations?: StatementInvocations,
    build?: BodyMaterializer,
  ): void {
    const sql = invocations?.size
      ? { invocations, accessors: this.#sqlAccessors(invocations, implementations) }
      : undefined;
    for (const { source, body, owner } of this.#bodies) {
      const path = TypeScriptSirAnalysis.repositoryPath(source.fileName);
      const shared = sharedInputs.has(path);
      const create = (capture?: BodyCapture) =>
        new TypeScriptBodyAnalysis(
          this.#origin,
          this.#knowledge,
          owner,
          (node) => this.#evidence.establish(source, node.getStart(source), node.getEnd()),
          (call) => this.#declaredTarget(call, shared),
          implementations,
          this.#checker,
          sql,
          capture,
        );
      const digest = this.#digests.get(path);
      if (build && digest)
        build(
          source,
          digest,
          body,
          this.#checker,
          (range) => this.#evidence.bind(source, range),
          create,
        );
      else create().analyze(body);
    }
  }

  // Limit additional implementation proofs to the upstream callers of SQL issuers.
  // This worklist only selects candidates. Static dispatch must still prove each hop.
  #sqlAccessors(invocations: StatementInvocations, implementations: ImplementationTargets) {
    type Owner = RecordId<'Callable'>;
    const callers = new Map<Owner, Set<Owner>>();
    const selected = new Set<Owner>();
    for (const { body, owner, source } of this.#bodies) {
      const remember = (id: Owner) => {
        const from = callers.get(id) ?? new Set<Owner>();
        from.add(owner);
        callers.set(id, from);
      };
      const visit = (node: ts.Node): void => {
        if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
        if (ts.isCallExpression(node)) {
          if (invocations.has(node)) selected.add(owner);
          const signature = this.#checker.getResolvedSignature(node)?.declaration;
          if (signature) {
            const record = this.#knownDeclaration(signature);
            if (record?.kind === RecordKinds.Callable) remember(record.id);
            if (ts.isMethodSignature(signature)) {
              const span = this.#evidence.establish(source, node.getStart(), node.getEnd());
              for (const binding of implementations.get(span)?.values() ?? [])
                remember(binding.callableId);
            }
          }
        }
        node.forEachChild(visit);
      };
      visit(body);
    }
    for (const id of selected) for (const caller of callers.get(id) ?? []) selected.add(caller);
    return selected;
  }

  public establishBrowserRequests(sources: readonly ts.SourceFile[]): void {
    const requests = new TypeScriptNextBrowserRequests({
      origin: this.#origin,
      program: this.#program,
      knowledge: this.#knowledge,
      routes: this.#nextRoutes,
      backend: this.#nextKnowledge,
      path: (source) => TypeScriptSirAnalysis.repositoryPath(source.fileName),
      span: (node) =>
        this.#evidence.establish(node.getSourceFile(), node.getStart(), node.getEnd()),
      callable: (node) => {
        const record = this.#knownDeclaration(node);
        return record?.kind === RecordKinds.Callable ? record : undefined;
      },
    });
    for (const source of sources) requests.establish(source);
  }

  public collectImplementationTargets(
    established: Map<RecordId<typeof RecordKinds.SourceSpan>, Map<string, ImplementationTarget>>,
    ingress: Map<string, Set<RecordId<typeof RecordKinds.SourceSpan>>>,
  ): void {
    const bodies = this.#bodies.map(({ body }) => body);
    const classes = new TypeScriptClassUses(this.#program);
    const callbacks = new TypeScriptCallbackTargets(this.#checker, classes);
    const bindings = [
      new TypeScriptConstructedReceivers(this.#checker, classes, callbacks).bindings(bodies),
      callbacks.bindings(bodies),
    ];
    const span = (node: ts.Node) => {
      const source = node.getSourceFile();
      return this.#evidence.establish(source, node.getStart(source), node.getEnd());
    };
    for (const source of bindings) {
      for (const [site, proofs] of source) {
        if (!this.#digests.has(TypeScriptSirAnalysis.repositoryPath(site.getSourceFile().fileName)))
          continue;
        const supported = proofs.flatMap((proof) => {
          const { entry, target, evidence } = proof;
          const callee = this.#knownDeclaration(target);
          if (
            callee?.kind !== RecordKinds.Callable ||
            !evidence.every((node) =>
              this.#digests.has(
                TypeScriptSirAnalysis.repositoryPath(node.getSourceFile().fileName),
              ),
            )
          )
            return [];
          const contextRoot = 'allocation' in proof ? proof.allocation : entry;
          const allocation = span(contextRoot);
          const identity =
            this.#compilerScope === undefined
              ? allocation
              : CanonicalIdentity.tuple([allocation, this.#compilerScope]);
          const contextId = `app-${CanonicalIdentity.sha256(identity).slice(0, 60)}`;
          const entrySpan = span(entry);
          const entries =
            ingress.get(contextId) ?? new Set<RecordId<typeof RecordKinds.SourceSpan>>();
          entries.add(entrySpan);
          ingress.set(contextId, entries);
          return [
            {
              key: CanonicalIdentity.tuple([contextId, callee.id]),
              callableId: callee.id,
              contextId,
              evidenceIds: [entrySpan, ...evidence.map(span)],
            },
          ];
        });
        // Register checked witness spans before the call site so fixture capture keeps its published order.
        const location = span(site);
        const local = established.get(location) ?? new Map<string, ImplementationTarget>();
        for (const { key, callableId, contextId, evidenceIds } of supported) {
          const earlier = local.get(key)?.evidenceIds ?? [];
          local.set(key, {
            callableId,
            contextId,
            evidenceIds: [...new Set([...earlier, ...evidenceIds])].sort(),
          });
        }
        if (local.size > 0) established.set(location, local);
      }
    }
  }

  #discoverFunctionExpressions(
    source: ts.SourceFile,
    root: ts.Node,
    establishOwner: (callable: RecordId<typeof RecordKinds.Callable>) => void,
  ): void {
    const visit = (node: ts.Node): void => {
      if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
        const declared = ts.isFunctionExpression(node) ? node.name : undefined;
        const assigned =
          ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name)
            ? node.parent.name
            : undefined;
        establishOwner(this.#callable(source, node, (declared ?? assigned)?.text, 'lambda'));
        return;
      }
      if (!ts.isFunctionLike(node) && !ts.isClassLike(node)) ts.forEachChild(node, visit);
    };
    visit(root);
  }

  #callable(
    source: ts.SourceFile,
    node: CallableSyntax,
    name: string | undefined,
    callableKind: NonNullable<Record_Callable['callableKind']>,
  ): RecordId<typeof RecordKinds.Callable> {
    const record = this.#declaration(source, node, RecordKinds.Callable, name);
    this.#knowledge.establish({
      ...record,
      ...(name === undefined ? {} : { callableName: name }),
      callableKind,
    });
    for (const parameter of node.parameters) {
      const name = parameter.name.getText(source);
      const declaration = this.#declaration(source, parameter, RecordKinds.OperationInput, name);
      const declaredInputTypeId = this.#declaredInputType(parameter);
      this.#knowledge.establish({
        ...declaration,
        inputName: name,
        ...(declaredInputTypeId === undefined ? {} : { declaredInputTypeId }),
      });
      this.#knowledge.associate(
        this.#relation(AssociationKinds.CallableHasInput, record.id, declaration.id),
      );
    }
    if (node.type !== undefined) {
      const outcome = this.#declaration(
        source,
        node.type,
        RecordKinds.DeclaredOutcome,
        node.type.getText(source),
      );
      this.#knowledge.establish(outcome);
      this.#knowledge.associate(
        this.#relation(AssociationKinds.CallableHasOutcome, record.id, outcome.id),
      );
    }
    if ('body' in node && node.body !== undefined) {
      this.#bodies.push({ source, body: node.body, owner: record.id });
    }
    return record.id;
  }

  #declaredInputType(node: ts.ParameterDeclaration): DeclaredType | undefined {
    if (node.type === undefined || !ts.isTypeReferenceNode(node.type)) return undefined;
    const symbol = this.#checker.getSymbolAtLocation(node.type.typeName);
    if (symbol === undefined) return undefined;
    const resolved =
      (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? this.#checker.getAliasedSymbol(symbol) : symbol;
    for (const declaration of resolved.declarations ?? []) {
      const record = this.#knownDeclaration(declaration);
      if (
        record?.kind === RecordKinds.ClassDeclaration ||
        record?.kind === RecordKinds.InterfaceDeclaration ||
        record?.kind === RecordKinds.TypeDeclaration
      )
        return record.id;
    }
    return undefined;
  }

  #declaredTarget(
    call: ts.CallExpression | ts.NewExpression,
    shared: boolean,
  ): DeclaredCallTarget | undefined {
    const anchor = ts.isPropertyAccessExpression(call.expression)
      ? call.expression.name
      : call.expression;
    const symbol = this.#checker.getSymbolAtLocation(anchor);
    if (symbol === undefined) return undefined;
    const resolved =
      (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? this.#checker.getAliasedSymbol(symbol) : symbol;
    const declarations = resolved.declarations ?? [];
    let constInitializer: ts.ArrowFunction | ts.FunctionExpression | undefined;
    if (!declarations.some((node) => this.#knownDeclaration(node)?.kind === RecordKinds.Callable)) {
      // The symbol names the variable, while the callable is established on its initializer.
      const [variable] = declarations;
      if (
        !ts.isCallExpression(call) ||
        !ts.isIdentifier(call.expression) ||
        declarations.length !== 1 ||
        variable === undefined ||
        !ts.isVariableDeclaration(variable) ||
        !ts.isVariableDeclarationList(variable.parent) ||
        (variable.parent.flags & ts.NodeFlags.Const) === 0
      )
        return undefined;
      const initializer = variable.initializer;
      if (
        initializer === undefined ||
        !(ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer)) ||
        ts.findAncestor(
          variable,
          (node) =>
            (ts.isSourceFile(node) && node.isDeclarationFile) ||
            (ts.canHaveModifiers(node) &&
              ts.getModifiers(node)?.some(({ kind }) => kind === ts.SyntaxKind.DeclareKeyword) ===
                true),
        ) !== undefined ||
        !this.#namesConstValue(symbol, resolved, variable)
      )
        return undefined;
      constInitializer = initializer;
    }

    const declaration = this.#checker.getResolvedSignature(call)?.getDeclaration();
    if (
      declaration === undefined ||
      (constInitializer !== undefined && declaration !== constInitializer)
    )
      return undefined;
    const target = this.#knownDeclaration(declaration);
    if (target?.kind !== RecordKinds.Callable) return undefined;
    const confirmed =
      shared || (constInitializer === undefined && !declarations.includes(declaration))
        ? undefined
        : this.#staticDispatch.evidence(call, resolved, declaration);
    return {
      callableId: target.id,
      ...(confirmed === undefined
        ? {}
        : {
            receiverEvidence: confirmed.map((node) => {
              const source = node.getSourceFile();
              // The loop header establishes iteration without citing unrelated body statements.
              const end = ts.isForOfStatement(node) ? node.statement.getFullStart() : node.getEnd();
              return this.#evidence.establish(source, node.getStart(source), end);
            }),
          }),
    };
  }

  #namesConstValue(
    symbol: ts.Symbol,
    target: ts.Symbol,
    variable: ts.VariableDeclaration,
  ): boolean {
    if (symbol === target) return true;

    // A named value import must refer directly to the file that exports the const declaration.
    const [specifier] = symbol.declarations ?? [];
    if (
      symbol.declarations?.length !== 1 ||
      specifier === undefined ||
      !ts.isImportSpecifier(specifier) ||
      ts.isTypeOnlyImportOrExportDeclaration(specifier) ||
      !ts.isIdentifier(variable.name) ||
      (specifier.propertyName ?? specifier.name).text !== variable.name.text ||
      (ts.getCombinedModifierFlags(variable) & ts.ModifierFlags.Export) === 0 ||
      this.#checker.getImmediateAliasedSymbol(symbol) !== target
    )
      return false;

    const { moduleSpecifier } = specifier.parent.parent.parent;
    const definingModule = this.#checker.getSymbolAtLocation(variable.getSourceFile());
    return (
      definingModule !== undefined &&
      this.#checker.getSymbolAtLocation(moduleSpecifier) === definingModule
    );
  }

  #knownDeclaration(node: ts.Declaration): SirRecord | undefined {
    const source = node.getSourceFile();
    const path = TypeScriptSirAnalysis.repositoryPath(source.fileName);
    if (!this.#digests.has(path)) return undefined;
    return this.#knowledge.find(
      CanonicalIdentity.recordId(this.#origin, this.#declarationKey(source, node)),
    );
  }

  #declaration<Kind extends RecordKind>(
    source: ts.SourceFile,
    node: ts.Node,
    kind: Kind,
    descriptiveName: string | undefined,
  ): {
    evidenceIds: RecordId<typeof RecordKinds.SourceSpan>[];
    descriptiveName?: string;
    kind: Kind;
    id: RecordId<Kind>;
    identity: IdentityKey;
  } {
    const start = node.getStart(source);
    const end = node.getEnd();
    const identity = this.#declarationKey(source, node);
    return {
      kind,
      id: CanonicalIdentity.recordId<Kind>(this.#origin, identity),
      identity,
      ...(descriptiveName === undefined ? {} : { descriptiveName }),
      evidenceIds: [this.#evidence.establish(source, start, end)],
    };
  }

  #declarationKey(source: ts.SourceFile, node: ts.Node): IdentityKey {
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

  #relation<Kind extends Association['kind'], Source extends RecordId, Target extends RecordId>(
    kind: Kind,
    sourceId: Source,
    targetId: Target,
  ) {
    return {
      kind,
      sourceId,
      targetId,
      id: CanonicalIdentity.associationId(kind, sourceId, targetId),
    };
  }
}

/** Allocates the same pinned source spans for both extracted facts and coverage gaps. */
class TypeScriptSourceEvidence {
  readonly #origin: SourceOrigin;
  readonly #knowledge: StructuralKnowledge;
  readonly #digests: ReadonlyMap<string, ReturnType<typeof CanonicalIdentity.sha256>>;

  public constructor(
    origin: SourceOrigin,
    knowledge: StructuralKnowledge,
    digests: ReadonlyMap<string, ReturnType<typeof CanonicalIdentity.sha256>>,
  ) {
    this.#origin = origin;
    this.#knowledge = knowledge;
    this.#digests = digests;
  }

  public establish(
    source: ts.SourceFile,
    first: number,
    last: number,
    file = false,
  ): RecordId<typeof RecordKinds.SourceSpan> {
    const start = source.getLineAndCharacterOfPosition(first);
    const end = source.getLineAndCharacterOfPosition(last);
    const startByte = Buffer.byteLength(source.text.slice(0, first));
    const endByteExclusive = Buffer.byteLength(source.text.slice(0, last));
    return this.bind(source, {
      startByte,
      endByteExclusive,
      startLine: start.line + 1,
      endLine: end.line + 1,
      ...(file
        ? {}
        : {
            startColumn: [...source.text.slice(first - start.character, first)].length + 1,
            endColumn: [...source.text.slice(last - end.character, last)].length,
          }),
    });
  }

  public bind(
    source: ts.SourceFile,
    range: Pick<
      Record_SourceSpan,
      'startByte' | 'endByteExclusive' | 'startLine' | 'endLine' | 'startColumn' | 'endColumn'
    >,
  ): RecordId<'SourceSpan'> {
    const path = TypeScriptSirAnalysis.repositoryPath(source.fileName);
    const fileSha256 = this.#digests.get(path);
    if (fileSha256 === undefined)
      throw new TypeError('Source file is not in the acquired analysis scope');
    const { startByte, endByteExclusive, startLine, endLine, startColumn, endColumn } = range;
    const granularity = startColumn === undefined ? 'line' : 'column';
    const sourcePath = { path, startByte, endByteExclusive, granularity } as const;
    const identity = CanonicalIdentity.spanKey(this.#origin, sourcePath);
    const id = CanonicalIdentity.recordId<typeof RecordKinds.SourceSpan>(this.#origin, identity);
    const value: Record_SourceSpan = {
      ...sourcePath,
      id,
      kind: RecordKinds.SourceSpan,
      identity,
      evidenceIds: [],
      revisionId: this.#knowledge.revision.id,
      fileSha256,
      startLine,
      endLine,
      ...(startColumn === undefined || endColumn === undefined ? {} : { startColumn, endColumn }),
    };
    this.#knowledge.establish(value);
    return id;
  }
}
