import { createHash, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import Ajv2020 from 'ajv/dist/2020';
import { z } from 'zod';
import { GitTreePath } from '../../domain/git-tree-path';
import { AnalysisPhase, AnalysisScopeStatus } from '../../domain/repository-analysis';
import type {
  ExtractionArtifacts,
  ExtractionScope,
  TaskAttempt,
} from '../../application/extraction-ports';
import type {
  ArtifactDigest,
  IndexedRevision,
  PinnedSourceCodeRepositorySource,
} from '../../application/repository-analysis';
import { readRepositoryIgnore } from './repository-ignore';
import { OntologyEvidenceChecker, type ScopedCompilerImport } from './ontology-evidence-checker';

const digestSchema = z.string().regex(/^[a-f0-9]{64}$/);
const moduleSchema = z.object({
  id: z.string(),
  version: z.string(),
  digest: digestSchema,
  dependencies: z.record(z.string(), z.string()),
  files: z.record(z.string(), digestSchema),
});
const catalogSchema = z.object({ modules: z.array(moduleSchema) });
const selectedModulesSchema = z.object({
  decisions: z.array(z.object({ status: z.string(), module: z.object({ id: z.string() }) })),
});
const artifactPointer = z.object({ path: z.string(), digest: digestSchema });
const compilerImport = z.strictObject({ from: z.string(), to: z.string(), specifier: z.string() });

const manifestSchema = z.object({
  version: z.union([z.literal(1), z.literal(2)]),
  run: z.unknown(),
  inventory: digestSchema,
  scopes: z.array(
    z.object({
      id: z.string(),
      project: z.string(),
      status: z.enum(AnalysisScopeStatus),
      reason: z.string().nullable(),
      index: digestSchema.nullable(),
      sourcePaths: z.array(z.string()).optional(),
      config: z.string().optional(),
      imports: z.array(compilerImport).optional(),
    }),
  ),
});
const scopedIndexPath = 'inputs/project-imports.json';
const candidateRange = z.strictObject({
  path: z.string(),
  fileSha256: digestSchema,
  startByte: z.number().int().nonnegative(),
  endByte: z.number().int().positive(),
});
const scopedIndexSchema = z.strictObject({
  version: z.literal(2),
  commit: z.string(),
  links: z.array(compilerImport),
  callCandidates: z
    .array(
      z.strictObject({
        caller: z.string(),
        callee: z.string(),
        writtenTarget: z.string(),
        invocation: candidateRange,
        reference: candidateRange,
        declaration: candidateRange,
      }),
    )
    .max(3)
    .optional(),
});
const scopeLimit = 64;
const fileLimit = 72;
const bytesLimit = 400_000;
const stagedSourceSchema = z.object({
  request: digestSchema,
  files: z.record(z.string(), z.string()),
});

/** SHA-256 for exact transport bytes. */
export function extractionDigest(bytes: Uint8Array | string): ArtifactDigest {
  return createHash('sha256').update(bytes).digest('hex') as ArtifactDigest;
}

/** Serializes compatible schemas and requests without introducing runtime-dependent property order. */
export function canonicalExtractionJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalExtractionJson).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a === b ? 0 : 1))
      .map(([key, child]) => `${JSON.stringify(key)}:${canonicalExtractionJson(child)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}

function safePath(path: string): boolean {
  return (
    path.length <= 1_024 &&
    !/[\\\x00-\x1f]/.test(path) &&
    path.split('/').every((part) => part !== '' && part !== '..' && part !== '.')
  );
}

const requestShape = z.object({
  schemaVersion: z.literal(1),
  runId: z.string(),
  taskId: z.string(),
  attemptId: z.string(),
  source: z.object({
    repositoryId: z.string(),
    revision: z.string(),
    snapshotDigest: digestSchema,
  }),
  registryDigest: digestSchema,
  requestDigest: digestSchema,
  scope: z.object({ id: z.string(), root: z.string(), allowedPaths: z.array(z.string()) }),
  inventory: artifactPointer,
  indexes: z.array(artifactPointer),
  mode: z.enum(['select', 'extract']),
  selection: artifactPointer.optional(),
});
export type ExtractionRequest = z.infer<typeof requestShape>;

/** Loads the reviewed capability independently of the analyzed repository. */
export class ExtractionBundle {
  private constructor(
    readonly registry: ArtifactDigest,
    readonly modules: ReadonlyMap<string, z.infer<typeof moduleSchema>>,
    private readonly trusted: ReadonlyMap<string, Uint8Array>,
    private readonly schema: Ajv2020,
    private readonly deps: {
      readonly artifacts: ExtractionArtifacts;
      readonly source: PinnedSourceCodeRepositorySource;
    },
  ) {}

  /** Pins and verifies the skill assets and all declared ontology files before use. */
  static async load(root: string, deps: ExtractionBundle['deps']): Promise<ExtractionBundle> {
    const skill = join(root, '.agents/skills/extract-semantic-model');
    const catalog = await readFile(join(skill, 'assets/approved-ontology-catalog.json'));
    const modules = catalogSchema.parse(JSON.parse(catalog.toString())).modules;
    const trusted = new Map<string, Uint8Array>([
      ['/workspace/inputs/registry/approved-ontology-catalog.json', catalog],
    ]);
    if (new Set(modules.map((entry) => entry.id)).size !== modules.length)
      throw new Error('Duplicate approved ontology module.');
    const descriptors = z
      .object({ modules: z.array(z.record(z.string(), z.unknown())) })
      .parse(JSON.parse(catalog.toString())).modules;
    for (const { digest, ...descriptor } of descriptors) {
      if (digest !== extractionDigest(canonicalExtractionJson(descriptor)))
        throw new Error('Approved ontology descriptor does not match the catalog.');
    }
    for (const entry of modules) {
      for (const [path, digest] of Object.entries(entry.files)) {
        if (!safePath(path)) throw new Error('Invalid approved module path.');
        const bytes = await readFile(join(root, 'docs/ontology', path));
        if (extractionDigest(bytes) !== digest)
          throw new Error('Approved ontology bytes do not match the catalog.');
        trusted.set(`/workspace/inputs/registry/${path}`, bytes);
      }
    }
    const schema = new Ajv2020({ strict: false });
    await Promise.all(
      ['task-request', 'selection', 'semantic-fragment'].map(async (name) => {
        const data = await readFile(join(skill, `assets/schemas/${name}.schema.json`));
        schema.addSchema(
          z.record(z.string(), z.unknown()).parse(JSON.parse(data.toString())),
          name,
        );
        trusted.set(
          `/workspace/capabilities/skills/extract-semantic-model/assets/schemas/${name}.schema.json`,
          data,
        );
      }),
    );
    trusted.set(
      '/workspace/capabilities/skills/extract-semantic-model/assets/approved-ontology-catalog.json',
      catalog,
    );
    const refs = await readdir(join(skill, 'references'));
    for (const path of [
      'SKILL.md',
      ...refs.filter((name) => name.endsWith('.md')).map((name) => `references/${name}`),
    ]) {
      trusted.set(
        `/workspace/capabilities/skills/extract-semantic-model/${path}`,
        await readFile(join(skill, path)),
      );
    }
    return new ExtractionBundle(
      extractionDigest(catalog),
      new Map(modules.map((module) => [module.id, module])),
      trusted,
      schema,
      deps,
    );
  }

  /** Uses the sealed project index manifest's run, inventory and coverage identities. */
  async plan(indexed: IndexedRevision, signal: AbortSignal): Promise<readonly ExtractionScope[]> {
    await this.deps.source.readInventory(indexed.run, indexed.inventory, signal);
    if (!indexed.index)
      return [
        this.scope(
          'repository',
          'Repository',
          '.',
          AnalysisScopeStatus.Unexamined,
          'index-unavailable',
        ),
      ];
    const data = await this.manifest(indexed, indexed.index);
    let queued = 0;
    const scopes = data.scopes.map((item) => {
      const root = item.config ? dirname(item.config) : this.projectRoot(item.project);
      if (!item.id.startsWith('typescript:') || (root !== '.' && !safePath(root))) {
        return this.scope(this.scopeId(item.id), item.project, root, item.status, item.reason);
      }
      const assigned = Boolean(
        item.index &&
        data.version === 2 &&
        item.sourcePaths?.length &&
        item.imports &&
        item.config &&
        safePath(item.config),
      );
      const eligible = assigned && queued < scopeLimit;
      if (eligible) queued++;
      const status = eligible ? AnalysisScopeStatus.Queued : AnalysisScopeStatus.Unexamined;
      const reason = eligible
        ? item.reason
        : assigned
          ? 'scope-limit'
          : (item.reason ?? 'index-membership-unavailable');
      return this.scope(
        this.scopeId(item.id),
        item.project,
        root,
        status,
        reason,
        item.index as ArtifactDigest | null,
      );
    });
    return scopes.length
      ? scopes
      : [
          this.scope(
            'repository',
            'Repository',
            '.',
            AnalysisScopeStatus.Unexamined,
            'index-unavailable',
          ),
        ];
  }

  private async manifest(indexed: IndexedRevision, digest: ArtifactDigest) {
    const data = manifestSchema.parse(
      JSON.parse(new TextDecoder().decode(await this.deps.artifacts.read(digest))),
    );
    if (
      canonicalExtractionJson(data.run) !== canonicalExtractionJson(indexed.run) ||
      data.inventory !== indexed.inventory ||
      canonicalExtractionJson(data.scopes.map((item) => item.id)) !==
        canonicalExtractionJson(indexed.projectScopeIds)
    )
      throw new Error('Index manifest does not describe the pinned run.');
    return data;
  }

  private scopeId(id: string): string {
    return `scope-${extractionDigest(id).slice(0, 20)}`;
  }

  private projectRoot(project: string): string {
    return /(?:^|\/)tsconfig[^/]*\.json$/.test(project) ? dirname(project) : project;
  }

  private scope(
    id: string,
    label: string,
    root: string,
    status: AnalysisScopeStatus,
    reason: string | null,
    index: ArtifactDigest | null = null,
  ): ExtractionScope {
    return {
      id,
      label,
      root,
      index,
      status,
      reason,
      phase: AnalysisPhase.Index,
      deadline: 0,
      attempt: null,
      sessionId: null,
      turnId: null,
      records: null,
    };
  }

  /** Pins the bounded source path list and the accepted selection before reserving an attempt. */
  async prepare(
    indexed: IndexedRevision,
    scope: ExtractionScope,
    selection: ArtifactDigest | null,
    signal: AbortSignal,
  ): Promise<TaskAttempt> {
    const entries = await this.deps.source.readInventory(indexed.run, indexed.inventory, signal);
    const ignores = await readRepositoryIgnore(
      entries,
      this.deps.source.readFile.bind(this.deps.source),
      {
        run: indexed.run,
        inventory: indexed.inventory,
        signal,
      },
    );
    const data = indexed.index ? await this.manifest(indexed, indexed.index) : undefined;
    const projects =
      data?.version === 2
        ? data.scopes.filter(
            (item) => item.index && item.sourcePaths && item.config && item.imports,
          )
        : [];
    const project = projects.find(
      (item) => this.scopeId(item.id) === scope.id && item.index === scope.index,
    );
    if (
      !project?.sourcePaths ||
      !project.config ||
      !project.imports ||
      ignores(project.config) ||
      dirname(project.config) !== scope.root
    )
      throw new Error('Assigned compiler project membership is unavailable.');
    const candidates = new Set(
      entries.flatMap((entry) => {
        const path = GitTreePath.toText(entry.path);
        return path &&
          (entry.mode === '100644' || entry.mode === '100755') &&
          safePath(path) &&
          !ignores(path) &&
          (this.isSource(path) || path === project.config || /(?:^|\/)package\.json$/.test(path)) &&
          !/(?:^|\/)(?:node_modules|vendor|dist|\.git|\.agents|\.github|__tests__|fixtures)(?:\/|$)|(?:\.test|\.spec)\./i.test(
            path,
          )
          ? [path]
          : [];
      }),
    );
    const supported = new Set(projects.flatMap((item) => item.sourcePaths ?? []));
    const packagePath = scope.root === '.' ? 'package.json' : `${scope.root}/package.json`;
    const local = [...new Set([project.config, packagePath, ...project.sourcePaths])]
      .filter((path) => candidates.has(path))
      .sort(
        (left, right) =>
          this.priority(left) - this.priority(right) || left.localeCompare(right, 'en'),
      );
    const scoped = new Set(local);
    const dependencies: string[] = [];
    const links: z.infer<typeof scopedIndexSchema>['links'] = [];
    const allowed = new Set<string>();
    const sourceFiles = new Map<string, string>();
    let total = 0;
    let position = 0;
    const importsByPath = new Map<string, ScopedCompilerImport[]>();
    for (const link of project.imports) {
      const links = importsByPath.get(link.from) ?? [];
      links.push(link);
      importsByPath.set(link.from, links);
    }
    while (allowed.size < fileLimit && total < bytesLimit) {
      signal.throwIfAborted();
      const path = dependencies.shift() ?? local[position++];
      if (path === undefined) break;
      const file = await this.deps.source.readFile({
        run: indexed.run,
        inventory: indexed.inventory,
        path: { kind: 'text', value: path },
        signal,
      });
      if (!file || file.length + total > bytesLimit || file.includes(0)) continue;
      allowed.add(path);
      sourceFiles.set(path, Buffer.from(file).toString('base64'));
      total += file.length;
      for (const link of importsByPath.get(path) ?? []) {
        if (!candidates.has(link.to)) continue;
        links.push(link);
        if (supported.has(link.to) && !scoped.has(link.to)) {
          scoped.add(link.to);
          dependencies.push(link.to);
        }
      }
    }
    const allowedPaths = [...allowed];
    const scopedLinks = links.filter(({ to }) => allowed.has(to));
    const selected =
      selection &&
      selectedModulesSchema.parse(
        JSON.parse(new TextDecoder().decode(await this.deps.artifacts.read(selection))),
      );
    const backendSelected =
      selected &&
      selected.decisions.some(
        ({ status, module }) => status === 'selected' && module.id === 'backend',
      );
    const callSources = [...new Set(scopedLinks.map(({ from }) => from))].sort(
      (left, right) =>
        Number(/\b(?:workers?|jobs?)\b/i.test(right)) -
        Number(/\b(?:workers?|jobs?)\b/i.test(left)),
    );
    const callCandidates = backendSelected
      ? new OntologyEvidenceChecker(
          new Map(
            [...sourceFiles].map(([path, encoded]) => [
              path,
              Buffer.from(encoded, 'base64').toString('utf8'),
            ]),
          ),
          scopedLinks,
        ).callCandidates(callSources)
      : undefined;
    const paths = new Set(allowedPaths.map(GitTreePath.fromText.bind(GitTreePath)));
    const scopedInventory = await this.deps.artifacts.write(
      Buffer.from(
        canonicalExtractionJson({
          commit: indexed.run.source.commit,
          entries: entries.filter((entry) => paths.has(entry.path)),
          sourceInventory: indexed.inventory,
        }),
      ),
    );
    // The full SCIP artifact is local. Send only import locators within the selected source set.
    const indexes = scope.index
      ? [
          {
            path: scopedIndexPath,
            digest: await this.deps.artifacts.write(
              Buffer.from(
                canonicalExtractionJson({
                  version: 2,
                  commit: indexed.run.source.commit,
                  links: scopedLinks,
                  ...(callCandidates && { callCandidates }),
                }),
              ),
            ),
          },
        ]
      : [];
    const mode = selection ? 'extract' : 'select';
    const taskId = `${scope.id}-${mode}`;
    const attemptId = randomUUID();
    const input = {
      schemaVersion: 1,
      mode,
      runId: indexed.run.runId,
      taskId,
      attemptId,
      source: {
        repositoryId: indexed.run.source.sourceCodeRepository.id,
        revision: indexed.run.source.commit,
        snapshotDigest: indexed.inventory,
      },
      sourceRoot: 'inputs/source',
      inventory: { path: 'inputs/inventory.json', digest: scopedInventory },
      registryPath: 'inputs/registry/approved-ontology-catalog.json',
      registryDigest: indexed.registry,
      indexes,
      scope: { id: scope.id, root: scope.root, kind: 'typescript-project', allowedPaths },
      competencyQuestions:
        mode === 'select'
          ? [
              'Which approved ontology modules apply to this scope based on pinned source and wired entry points?',
            ]
          : [
              'Using only the accepted module selection, check the call candidates in inputs/project-imports.json in order. When backend is selected, propose at least one source-supported cross-file invocation and its implementation using the exact backend call recipe in references/graph-contract.md. If no candidate is supported, report the gap.',
            ],
      budgets: { maxOutputBytes: 256000, maxToolCalls: 40, maxRepairAttempts: 1, maxSubagents: 0 },
      outputDirectory: 'outputs',
      ...(selection ? { selection: { path: 'inputs/selection.json', digest: selection } } : {}),
    };
    const request = { ...input, requestDigest: extractionDigest(canonicalExtractionJson(input)) };
    if (!this.valid('task-request', request))
      throw new Error('Invalid managed extraction request.');
    const requestArtifact = await this.deps.artifacts.write(
      Buffer.from(canonicalExtractionJson(request)),
    );
    const sourceBundle = await this.deps.artifacts.write(
      Buffer.from(
        canonicalExtractionJson({
          request: requestArtifact,
          files: Object.fromEntries(sourceFiles),
        }),
      ),
    );
    return {
      run: indexed.run,
      scopeId: scope.id,
      taskId,
      attemptId,
      mode,
      request: requestArtifact,
      submissionKey: randomUUID(),
      selection,
      compilerAssignmentVersion: 2,
      sourceBundle,
      sourceComplete:
        allowed.size === scoped.size && links.length === scopedLinks.length && indexes.length > 0,
    };
  }

  private isSource(path: string): boolean {
    return /\.(?:[cm]?ts|tsx|sql)$/.test(path) && !path.endsWith('.d.ts');
  }

  private priority(path: string): number {
    if (/(?:^|\/)(?:package|tsconfig)\.json$/.test(path)) return 0;
    if (/(?:^|\/)(?:worker|runtime|routes?|server|jobs?|api)(?:[\/.\-]|$)/.test(path)) return 1;
    return 2;
  }

  /** Decodes the exact stored request after validating the approved transport contract. */
  async request(attempt: TaskAttempt): Promise<ExtractionRequest> {
    const value: unknown = JSON.parse(
      new TextDecoder().decode(await this.deps.artifacts.read(attempt.request)),
    );
    if (!this.valid('task-request', value))
      throw new Error('Stored extraction request is invalid.');
    const { requestDigest, ...payload } = z.record(z.string(), z.unknown()).parse(value);
    if (requestDigest !== extractionDigest(canonicalExtractionJson(payload)))
      throw new Error('Stored request digest does not match its inputs.');
    const request = requestShape.parse(value);
    if (
      request.runId !== attempt.run.runId ||
      request.source.revision !== attempt.run.source.commit ||
      request.source.repositoryId !== attempt.run.source.sourceCodeRepository.id ||
      request.taskId !== attempt.taskId ||
      request.attemptId !== attempt.attemptId ||
      request.mode !== attempt.mode ||
      request.scope.id !== attempt.scopeId ||
      (request.selection?.digest ?? null) !== attempt.selection ||
      request.registryDigest !== this.registry
    )
      throw new Error('Stored extraction request belongs to a different attempt.');
    return request;
  }

  /** Builds a hosted file set from the trusted catalog and just the assigned pinned source. */
  async stage(attempt: TaskAttempt, signal: AbortSignal): Promise<ReadonlyMap<string, Uint8Array>> {
    if (attempt.compilerAssignmentVersion !== 2)
      throw new Error('Stored attempt does not have a checked compiler assignment.');
    const request = await this.request(attempt);
    await this.compilerImports(request);
    const staged =
      attempt.sourceBundle === undefined
        ? undefined
        : stagedSourceSchema.parse(
            JSON.parse(
              new TextDecoder().decode(await this.deps.artifacts.read(attempt.sourceBundle)),
            ),
          );
    if (staged && staged.request !== attempt.request)
      throw new Error('Pinned source bundle does not describe the requested attempt.');
    if (!staged) {
      const inventory = request.source.snapshotDigest as ArtifactDigest;
      const entries = await this.deps.source.readInventory(attempt.run, inventory, signal);
      const ignores = await readRepositoryIgnore(
        entries,
        this.deps.source.readFile.bind(this.deps.source),
        {
          run: attempt.run,
          inventory,
          signal,
        },
      );
      if (request.scope.allowedPaths.some(ignores))
        throw new Error('Stored request includes excluded source.');
    }
    const result = new Map(this.trusted);
    for (const index of request.indexes)
      result.set(
        `/workspace/${index.path}`,
        await this.deps.artifacts.read(index.digest as ArtifactDigest),
      );
    result.set('/workspace/inputs/request.json', await this.deps.artifacts.read(attempt.request));
    result.set(
      '/workspace/inputs/inventory.json',
      await this.deps.artifacts.read(request.inventory.digest as ArtifactDigest),
    );
    if (attempt.selection) {
      const bytes = await this.deps.artifacts.read(attempt.selection);
      const selection = selectedModulesSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
      const selected = new Set(
        selection.decisions
          .filter((decision) => decision.status === 'selected')
          .map((decision) => decision.module.id),
      );
      for (const entry of this.modules.values()) {
        if (selected.has(entry.id)) continue;
        for (const path of Object.keys(entry.files))
          result.delete(`/workspace/inputs/registry/${path}`);
      }
      result.set('/workspace/inputs/selection.json', bytes);
    }
    let total = 0;
    for (const path of request.scope.allowedPaths) {
      if (!safePath(path)) throw new Error('Unsafe extraction source path.');
      const encoded = staged && Object.hasOwn(staged.files, path) ? staged.files[path] : undefined;
      const bytes = staged
        ? encoded === undefined
          ? undefined
          : Buffer.from(encoded, 'base64')
        : await this.source(request, attempt, path, signal);
      if (bytes === undefined || bytes.includes(0)) throw new Error('Pinned source unavailable.');
      total += bytes.length;
      if (total > bytesLimit) throw new Error('Scoped bundle exceeds the byte limit.');
      result.set(`/workspace/inputs/source/${path}`, bytes);
    }
    return result;
  }

  /** Exposes only compiler-resolved imports whose endpoints are in the bounded request. */
  async compilerImports(request: ExtractionRequest): Promise<readonly ScopedCompilerImport[]> {
    const allowed = new Set(request.scope.allowedPaths);
    if (request.indexes.length !== 1 || request.indexes[0]?.path !== scopedIndexPath)
      throw new Error('Unscoped extraction index.');
    const bytes = await this.deps.artifacts.read(request.indexes[0].digest as ArtifactDigest);
    const scoped = scopedIndexSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
    if (
      scoped.commit !== request.source.revision ||
      scoped.links.some(({ from, to }) => !allowed.has(from) || !allowed.has(to)) ||
      scoped.callCandidates?.some(({ invocation, reference, declaration }) =>
        [invocation, reference, declaration].some(({ path }) => !allowed.has(path)),
      )
    )
      throw new Error('Import index contains evidence outside this task.');
    return scoped.links;
  }

  /** Reads a trusted pinned blob only when the request allows its exact path. */
  async source(
    request: ExtractionRequest,
    attempt: TaskAttempt,
    path: string,
    signal: AbortSignal,
  ): Promise<Uint8Array | undefined> {
    if (
      !safePath(path) ||
      !request.scope.allowedPaths.includes(path) ||
      request.source.revision !== attempt.run.source.commit ||
      request.source.repositoryId !== attempt.run.source.sourceCodeRepository.id
    )
      return undefined;
    return this.deps.source.readFile({
      run: attempt.run,
      inventory: request.source.snapshotDigest as ArtifactDigest,
      path: { kind: 'text', value: path },
      signal,
    });
  }

  /** Applies a schema from the worker-owned release to a decoded artifact. */
  valid(name: 'task-request' | 'selection' | 'semantic-fragment', value: unknown): boolean {
    return this.schema.getSchema(name)?.(value) === true;
  }
}
