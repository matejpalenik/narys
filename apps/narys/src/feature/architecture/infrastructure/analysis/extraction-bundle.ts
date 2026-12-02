import { createHash, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import ts from 'typescript';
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
const manifestSchema = z.object({
  version: z.literal(1),
  run: z.unknown(),
  inventory: digestSchema,
  scopes: z.array(
    z.object({
      id: z.string(),
      project: z.string(),
      status: z.enum(AnalysisScopeStatus),
      reason: z.string().nullable(),
      index: digestSchema.nullable(),
    }),
  ),
});
const scopedIndexPath = 'inputs/project-imports.json';
const scopedIndexSchema = z.strictObject({
  version: z.literal(1),
  commit: z.string(),
  links: z.array(z.strictObject({ from: z.string(), to: z.string() })),
});
const scopeLimit = 64;
const fileLimit = 72;
const bytesLimit = 400_000;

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
    const scopes = data.scopes.map((item, index) => {
      const root = this.projectRoot(item.project);
      const eligible =
        index < scopeLimit && item.id.startsWith('typescript:') && (root === '.' || safePath(root));
      const status =
        eligible && item.index
          ? AnalysisScopeStatus.Queued
          : eligible || item.status === AnalysisScopeStatus.Checked
            ? AnalysisScopeStatus.Unexamined
            : item.status;
      return this.scope(
        `scope-${extractionDigest(item.id).slice(0, 20)}`,
        item.project,
        root,
        status,
        item.reason ?? (index >= scopeLimit ? 'scope-limit' : null),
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
    const candidates = new Set(
      entries.flatMap((entry) => {
        const path = GitTreePath.toText(entry.path);
        return path &&
          (entry.mode === '100644' || entry.mode === '100755') &&
          safePath(path) &&
          (this.isSource(path) || /(?:^|\/)(?:package|tsconfig[^/]*)\.json$/.test(path)) &&
          !/(?:^|\/)(?:node_modules|vendor|dist|\.git|\.agents|\.github|__tests__|fixtures)(?:\/|$)|(?:\.test|\.spec)\./i.test(
            path,
          )
          ? [path]
          : [];
      }),
    );
    const projects = indexed.index ? (await this.manifest(indexed, indexed.index)).scopes : [];
    const roots = new Set([scope.root]);
    const supported = new Set([scope.root]);
    for (const project of projects) {
      if (!project.id.startsWith('typescript:')) continue;
      const root = this.projectRoot(project.project);
      roots.add(root);
      if (project.index) supported.add(root);
    }
    const owner = (path: string) => {
      let directory = dirname(path);
      while (directory !== '.' && !roots.has(directory)) directory = dirname(directory);
      return roots.has(directory) ? directory : undefined;
    };
    const local = [...candidates]
      .filter((path) => owner(path) === scope.root)
      .sort(
        (left, right) =>
          this.priority(left) - this.priority(right) || left.localeCompare(right, 'en'),
      );
    const scoped = new Set(local);
    const dependencies: string[] = [];
    const links: z.infer<typeof scopedIndexSchema>['links'] = [];
    const allowed = new Set<string>();
    let total = 0;
    let position = 0;
    const host = {
      fileExists: (path: string) => candidates.has(path.slice(1)),
      readFile: () => undefined,
    };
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
      total += file.length;
      for (const specifier of this.relativeImports(path, file)) {
        const resolved = ts.resolveModuleName(
          specifier,
          `/${path}`,
          { moduleResolution: ts.ModuleResolutionKind.Node10 },
          host,
        ).resolvedModule;
        const target = resolved?.resolvedFileName.slice(1);
        if (!target || !candidates.has(target)) continue;
        links.push({ from: path, to: target });
        const project = owner(target);
        if (project !== undefined && supported.has(project) && !scoped.has(target)) {
          scoped.add(target);
          dependencies.push(target);
        }
      }
    }
    const allowedPaths = [...allowed];
    const scopedLinks = links.filter(({ to }) => allowed.has(to));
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
                  version: 1,
                  commit: indexed.run.source.commit,
                  links: scopedLinks,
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
      competencyQuestions: [
        'Which approved ontology modules apply to this scope? Can the pinned source establish a concrete cross-file invocation and its declaration? Where the backend module applies, propose a target binding with implementation level, a written call target, and the callable, with the exact source evidence for each.',
      ],
      budgets: { maxOutputBytes: 256000, maxToolCalls: 40, maxRepairAttempts: 1, maxSubagents: 0 },
      outputDirectory: 'outputs',
      ...(selection ? { selection: { path: 'inputs/selection.json', digest: selection } } : {}),
    };
    const request = { ...input, requestDigest: extractionDigest(canonicalExtractionJson(input)) };
    if (!this.valid('task-request', request))
      throw new Error('Invalid managed extraction request.');
    return {
      run: indexed.run,
      scopeId: scope.id,
      taskId,
      attemptId,
      mode,
      request: await this.deps.artifacts.write(Buffer.from(canonicalExtractionJson(request))),
      submissionKey: randomUUID(),
      selection,
      sourceComplete:
        allowed.size === scoped.size && links.length === scopedLinks.length && indexes.length > 0,
    };
  }

  private relativeImports(path: string, file: Uint8Array): readonly string[] {
    if (!/\.[cm]?tsx?$/.test(path)) return [];
    const source = ts.createSourceFile(
      path,
      new TextDecoder().decode(file),
      ts.ScriptTarget.Latest,
    );
    return source.statements.flatMap((statement) => {
      if (ts.isImportDeclaration(statement)) {
        const clause = statement.importClause;
        const bindings = clause?.namedBindings;
        if (
          clause?.isTypeOnly ||
          (!clause?.name &&
            bindings &&
            ts.isNamedImports(bindings) &&
            bindings.elements.length > 0 &&
            bindings.elements.every((item) => item.isTypeOnly))
        )
          return [];
      } else if (
        !ts.isExportDeclaration(statement) ||
        statement.isTypeOnly ||
        (statement.exportClause &&
          ts.isNamedExports(statement.exportClause) &&
          statement.exportClause.elements.length > 0 &&
          statement.exportClause.elements.every((item) => item.isTypeOnly))
      )
        return [];
      const target = statement.moduleSpecifier;
      return target && ts.isStringLiteral(target) && /^\.\.?\//.test(target.text)
        ? [target.text]
        : [];
    });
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
    const request = await this.request(attempt);
    const inventory = request.source.snapshotDigest as ArtifactDigest;
    await this.deps.source.readInventory(attempt.run, inventory, signal);
    const result = new Map(this.trusted);
    const allowed = new Set(request.scope.allowedPaths);
    for (const index of request.indexes) {
      if (index.path !== scopedIndexPath) throw new Error('Unscoped extraction index.');
      const bytes = await this.deps.artifacts.read(index.digest as ArtifactDigest);
      const scoped = scopedIndexSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
      if (
        scoped.commit !== request.source.revision ||
        scoped.links.some(({ from, to }) => !allowed.has(from) || !allowed.has(to))
      )
        throw new Error('Import index contains evidence outside this task.');
      result.set(`/workspace/${scopedIndexPath}`, bytes);
    }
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
      const bytes = await this.source(request, attempt, path, signal);
      if (bytes === undefined || bytes.includes(0)) throw new Error('Pinned source unavailable.');
      total += bytes.length;
      if (total > bytesLimit) throw new Error('Scoped bundle exceeds the byte limit.');
      result.set(`/workspace/inputs/source/${path}`, bytes);
    }
    return result;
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
