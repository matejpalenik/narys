import { createHash, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import Ajv2020 from 'ajv/dist/2020';
import ts from 'typescript';
import { z } from 'zod';
import { GitTreePath } from '../../domain/git-tree-path';
import {
  AnalysisPhase,
  AnalysisScopeStatus,
  OnboardingMode,
  RepositoryPolicyCoverageReason,
  type TrackedRepositoryEntry,
} from '../../domain/repository-analysis';
import type {
  AssignedSourceSpan,
  CheckExtractionCandidate,
  CrossProjectEvidence,
  CrossProjectRecord,
  ExtractionArtifacts,
  ExtractionProtocol,
  ExtractionScope,
  InvestigationFollowUp,
  InvestigationSeed,
  PreparationCheckpoint,
  PreparationRead,
  RequiredClaimEvidence,
  TaskAttempt,
  MappingDiscoveryCursor,
  MappingDiscoveryPage,
  AssignedSourceRange,
} from '../../application/extraction-ports';
import { ManagedAttemptFailed, extractionRequestPath } from '../../application/extraction-ports';
import type {
  ArtifactDigest,
  IndexedRevision,
  PinnedSourceCodeRepositorySource,
  PinnedSourceWindow,
} from '../../application/repository-analysis';
import {
  RepositoryAnalysisPolicy,
  RepositoryAnalysisPolicyKind,
} from './repository-analysis-policy';
import { OntologyEvidenceChecker, type ScopedCompilerImport } from './ontology-evidence-checker';
import { onboardingClaimRules } from './onboarding-claim-rules';
import { isNextRoutingFile } from './onboarding-evidence';
import {
  crossProjectCallMap,
  type JoinedProjectCalls,
  type LocalProjectEvidence,
} from './cross-project-calls';
import {
  InvestigationPlan,
  investigationByteLimit,
  investigationFileLimit,
} from './investigation-plan';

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
const verifiedSelectionSchema = selectedModulesSchema.extend({
  runId: z.string(),
  source: z.object({
    repositoryId: z.string(),
    revision: z.string(),
    snapshotDigest: digestSchema,
  }),
  registryDigest: digestSchema,
  decisions: z.array(
    z.object({
      status: z.string(),
      module: z.object({ id: z.string(), version: z.string(), digest: digestSchema }),
    }),
  ),
});
const artifactPointer = z.object({ path: z.string(), digest: digestSchema });
const compilerImport = z.strictObject({ from: z.string(), to: z.string(), specifier: z.string() });

const manifestSchema = z.object({
  version: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  run: z.unknown(),
  inventory: digestSchema,
  policy: z
    .object({
      kind: z.enum(RepositoryAnalysisPolicyKind),
      configurationBlob: z
        .string()
        .regex(/^[a-f0-9]{40}$/)
        .nullable(),
      ignoreBlob: z
        .string()
        .regex(/^[a-f0-9]{40}$/)
        .nullable(),
    })
    .optional(),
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
      onboardingPaths: z.array(z.string()).max(65).optional(),
      postingPages: z.array(z.object({ path: z.string(), digest: digestSchema })).optional(),
    }),
  ),
});
type IndexedProject = z.infer<typeof manifestSchema>['scopes'][number];
const scopedIndexPath = 'inputs/project-imports.json';
const projectIndexPath = (digest: string) => `inputs/indexes/${digest}/project-imports.json`;
const candidateRange = z.strictObject({
  path: z.string(),
  fileSha256: digestSchema,
  startByte: z.number().int().nonnegative(),
  endByte: z.number().int().positive(),
});
const postingPageSchema = z.strictObject({
  commit: z.string(),
  index: digestSchema,
  path: z.string(),
  postings: z
    .array(
      z.object({
        symbol: z.string(),
        kind: z.enum(['definition', 'reference']),
        startByte: z.number().int().nonnegative(),
        endByte: z.number().int().positive(),
      }),
    )
    .max(128),
});
const architectureCandidate = z.strictObject({
  kind: z.enum(Object.keys(onboardingClaimRules) as (keyof typeof onboardingClaimRules)[]),
  module: z.string(),
  predicate: z.string(),
  source: z.string(),
  target: z.string(),
  sourceProof: z
    .strictObject({ moduleId: z.string(), typeIri: z.string(), role: z.string() })
    .optional(),
  targetProof: z
    .strictObject({ moduleId: z.string(), typeIri: z.string(), role: z.string() })
    .optional(),
  evidence: z.array(candidateRange.extend({ role: z.string() })).max(40),
  presentationEvidence: z.array(candidateRange.extend({ role: z.string() })).optional(),
});
const scopedIndexSchema = z.strictObject({
  version: z.literal(2),
  commit: z.string(),
  links: z.array(compilerImport),
  onboardingCandidates: z.array(architectureCandidate).optional(),
  scipTargets: z.record(z.string(), z.array(z.string())).optional(),
  seeds: z
    .array(
      z.strictObject({
        id: z.string(),
        path: z.string(),
        anchor: z
          .strictObject({
            kind: z.enum(['entry-point', 'binding', 'source-region']),
            startByte: z.number().int().nonnegative(),
            endByte: z.number().int().positive(),
          })
          .optional(),
      }),
    )
    .optional(),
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
const fileLimit = investigationFileLimit;
const bytesLimit = investigationByteLimit;

const stagedSourceSchema = z.object({
  request: digestSchema,
  files: z.record(z.string(), z.string()),
});
const scopedInventorySchema = z.object({
  commit: z.string(),
  sourceInventory: digestSchema,
  entries: z.array(
    z.object({
      path: z.string(),
      mode: z.string(),
      objectId: z.string(),
      fileSha256: digestSchema.optional(),
    }),
  ),
  ranges: z.array(candidateRange).optional(),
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
  scope: z.object({
    id: z.string(),
    root: z.string(),
    allowedPaths: z.array(z.string()),
    seedIds: z.array(z.string()).optional(),
  }),
  inventory: artifactPointer,
  indexes: z.array(artifactPointer),
  mode: z.enum(['select', 'extract']),
  selection: artifactPointer.optional(),
  workContext: artifactPointer.optional(),
});
export type ExtractionRequest = z.infer<typeof requestShape>;

const acceptedClaimSchema = z.object({
  id: z.string(),
  ruleId: z.string(),
  sourceId: z.string(),
  targetId: z.string(),
});
const checkedDecisionsSchema = z.object({
  runId: z.string(),
  projectScopeId: z.string(),
  revision: z.string(),
  proofProfile: digestSchema,
  accepted: z.array(acceptedClaimSchema),
});
const workContextSchema = z.object({
  version: z.literal(1),
  coverageProtocol: z.literal('structured-coverage-1').optional(),
  runId: z.string(),
  projectScopeId: z.string(),
  snapshot: digestSchema,
  selection: digestSchema,
  proofProfile: digestSchema,
  stage: z.enum(['component-inventory', 'continue', 'repair-proof']),
  pending: z.array(
    z.object({
      seedId: z.string(),
      path: z.string(),
      range: z
        .object({
          path: z.string(),
          startByte: z.number(),
          endByte: z.number(),
          fileSha256: digestSchema,
        })
        .optional(),
    }),
  ),
  missingEvidence: z.array(
    z.object({
      candidateKey: digestSchema,
      ruleId: z.string(),
      owner: z.enum(['source', 'target', 'relationship']),
      role: z.string(),
      region: z.object({
        path: z.string(),
        startByte: z.number(),
        endByte: z.number(),
        fileSha256: digestSchema,
      }),
    }),
  ),
  acceptedClaimPages: z.array(digestSchema),
});
const workContextPath = (digest: string) => `inputs/work/${digest}.json`;
const acceptedClaimsPath = (digest: string) => `inputs/checked-claims/${digest}.json`;
const legacyOnboardingProofProfile = extractionDigest(
  canonicalExtractionJson({
    version: 'single-session-evidence-1',
    rules: onboardingClaimRules,
  }),
);
const onboardingProofProfile = extractionDigest(
  canonicalExtractionJson({
    precedingProfile: legacyOnboardingProofProfile,
    coverageProtocol: 'structured-coverage-1',
  }),
);

/** Loads the reviewed capability independently of the analyzed repository. */
export class ExtractionBundle {
  readonly batchedInvestigations = true;
  readonly singleSessionProofProfile = onboardingProofProfile;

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
  async plan(
    indexed: IndexedRevision,
    signal: AbortSignal,
    investigations = false,
    project?: number,
  ): Promise<readonly ExtractionScope[]> {
    if (project !== undefined && project > 0 && !indexed.index) return [];
    const entries = await this.deps.source.readInventory(indexed.run, indexed.inventory, signal);
    const data = indexed.index ? await this.manifest(indexed, indexed.index) : undefined;
    if (
      data?.version !== 3 &&
      entries.some(({ path }) => path === 'narys.toml' || path === '.narysignore')
    ) {
      const policy = await this.policy(indexed.run, indexed.inventory, signal);
      if (policy.kind !== RepositoryAnalysisPolicyKind.Repository)
        return project !== undefined && project > 0
          ? []
          : [
              this.scope(
                'policy-reindex',
                policy.kind === RepositoryAnalysisPolicyKind.Failed ? policy.file : 'narys.toml',
                '.',
                AnalysisScopeStatus.Failed,
                policy.kind === RepositoryAnalysisPolicyKind.Failed
                  ? policy.reason
                  : RepositoryPolicyCoverageReason.ReindexRequired,
              ),
            ];
    }
    if (!data)
      return project !== undefined && project > 0
        ? []
        : [
            this.scope(
              'repository',
              'Repository',
              '.',
              AnalysisScopeStatus.Unexamined,
              'index-unavailable',
            ),
          ];
    const policy = investigations
      ? await RepositoryAnalysisPolicy.read({
          entries,
          run: indexed.run,
          inventory: indexed.inventory,
          signal,
          readFile: this.deps.source.readFile.bind(this.deps.source),
        })
      : undefined;
    const single = indexed.run.onboardingMode === OnboardingMode.SingleSession;
    const candidates =
      policy && policy.kind !== RepositoryAnalysisPolicyKind.Failed
        ? this.candidatePaths(entries, policy.ignores, single)
        : undefined;
    const projects = project === undefined ? data.scopes : data.scopes.slice(project, project + 1);
    if (projects.length === 0 && project !== undefined && (project > 0 || data.scopes.length > 0))
      return [];
    const scopes = await Promise.all(
      projects.map(async (item): Promise<ExtractionScope> => {
        const root = item.config ? dirname(item.config) : this.projectRoot(item.project);
        if (!item.id.startsWith('typescript:') || (root !== '.' && !safePath(root))) {
          return this.scope(this.scopeId(item.id), item.project, root, item.status, item.reason);
        }
        const assigned = Boolean(
          item.index &&
          data.version !== 1 &&
          item.sourcePaths?.length &&
          item.imports &&
          item.config &&
          safePath(item.config),
        );
        const status = assigned
          ? AnalysisScopeStatus.Queued
          : item.status === AnalysisScopeStatus.Failed
            ? item.status
            : AnalysisScopeStatus.Unexamined;
        const reason = assigned ? item.reason : (item.reason ?? 'index-membership-unavailable');
        const scope = this.scope(
          this.scopeId(item.id),
          item.project,
          root,
          status,
          reason,
          item.index as ArtifactDigest | null,
        );
        if (!assigned || !candidates) return scope;
        const paths = single
          ? this.ownedSourcePaths(item, data.scopes, candidates, true).toSorted()
          : this.orderedSources(
              this.ownedSourcePaths(item, data.scopes, candidates),
              item.onboardingPaths ?? [],
              candidates,
            );
        const checkedContexts = single
          ? []
          : this.alternateBindingContexts(item, data.scopes, paths, candidates);
        const related = await this.postingTargets(indexed, item, new Set(paths), signal);
        const plan = await this.deps.artifacts.write(
          Buffer.from(
            canonicalExtractionJson({
              inventory: indexed.inventory,
              index: indexed.index,
              scope: scope.id,
              paths,
              related,
              ...(checkedContexts.length > 0 && { contexts: checkedContexts }),
            }),
          ),
        );
        return {
          ...scope,
          pendingPaths: paths,
          ...(single && { singleSessionProgress: { proofProfile: onboardingProofProfile } }),
          investigationProgress: {
            ordinal: 0,
            sourceOffset: 0,
            firstGap: reason,
            initialGap: reason,
            plan,
            version: 3,
            ...(checkedContexts.length > 0 && { followUps: checkedContexts }),
          },
        };
      }),
    );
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

  /** Seals one project plan, then pages its members from the same immutable artifact. */
  async discover(
    indexed: IndexedRevision,
    cursor: MappingDiscoveryCursor,
    signal: AbortSignal,
  ): Promise<MappingDiscoveryPage> {
    const { project, remainder } = cursor;
    const [scope] = remainder ? [] : await this.plan(indexed, signal, true, project);
    const owner = remainder?.scopeId ?? scope?.id;
    if (!owner) return { paths: [], next: null };
    const plan = remainder?.plan ?? scope?.investigationProgress?.plan;
    const sealed = remainder && (await this.readProjectPlan(indexed, remainder.plan, owner));
    const paths = sealed?.paths ?? scope?.pendingPaths ?? [];
    const contexts = sealed?.contexts ?? scope?.investigationProgress?.followUps ?? [];
    const offset = remainder?.offset ?? 0;
    const workOffset = remainder?.workOffset ?? 0;
    const page = paths.slice(offset, offset + 64);
    const work = contexts.slice(workOffset, workOffset + 64);
    const nextOffset = offset + page.length;
    const nextWorkOffset = workOffset + work.length;
    return {
      ...(scope && { scope }),
      owner,
      paths: page,
      work,
      workOffset,
      next:
        plan && (nextOffset < paths.length || nextWorkOffset < contexts.length)
          ? {
              project,
              remainder: { scopeId: owner, plan, offset: nextOffset, workOffset: nextWorkOffset },
            }
          : { project: project + 1 },
    };
  }

  private orderedSources(
    source: readonly string[],
    preferred: readonly string[],
    candidates: ReadonlySet<string>,
  ) {
    const ranks = new Map(
      preferred.filter((path) => candidates.has(path)).map((path, index) => [path, index]),
    );
    return [...new Set(source)]
      .filter((path) => this.isSource(path) && candidates.has(path))
      .sort(
        (left, right) =>
          (ranks.get(left) ?? 65) - (ranks.get(right) ?? 65) ||
          this.priority(left) - this.priority(right) ||
          left.localeCompare(right, 'en'),
      );
  }

  private ownedSourcePaths(
    project: IndexedProject,
    indexedProjects: readonly IndexedProject[],
    candidates: ReadonlySet<string>,
    single = false,
  ): readonly string[] {
    const root = project.config && dirname(project.config);
    if (!root) return [];
    const projects = indexedProjects
      .flatMap((item) =>
        item.config && (single || (item.index && item.sourcePaths && item.imports))
          ? [
              {
                id: item.id,
                root: dirname(item.config),
                config: item.config,
                source: new Set(item.sourcePaths),
              },
            ]
          : [],
      )
      .sort(
        (left, right) =>
          right.root.split('/').length - left.root.split('/').length ||
          Number(right.config.endsWith('/tsconfig.json')) -
            Number(left.config.endsWith('/tsconfig.json')) ||
          left.config.localeCompare(right.config, 'en'),
      );
    return [...candidates].filter((path) => {
      if ((!single && !this.isSource(path)) || (root !== '.' && !path.startsWith(root + '/')))
        return false;
      const applicable = projects.filter(
        (item) => item.root === '.' || path.startsWith(item.root + '/'),
      );
      const [nearest] = applicable;
      const owner =
        applicable.find(
          ({ source, root }) => (!single || root === nearest?.root) && source.has(path),
        ) ?? nearest;
      return owner?.id === project.id;
    });
  }

  private alternateBindingContexts(
    project: IndexedProject,
    indexedProjects: readonly IndexedProject[],
    owned: readonly string[],
    candidates: ReadonlySet<string>,
  ): readonly InvestigationFollowUp[] {
    if (!project.config || !project.sourcePaths) return [];
    const root = dirname(project.config);
    const primary = new Set(owned);
    const member = new Set(project.sourcePaths);
    const effectiveTargets = Map.groupBy(
      indexedProjects.flatMap((item) => (item.id === project.id ? [] : (item.imports ?? []))),
      ({ from, specifier }) => canonicalExtractionJson([from, specifier]),
    );
    const differs = (link: ScopedCompilerImport): boolean =>
      effectiveTargets
        .get(canonicalExtractionJson([link.from, link.specifier]))
        ?.some(({ to }) => to !== link.to) === true;
    const alternate = Map.groupBy(
      (project.imports ?? []).filter(
        ({ from, ...link }) =>
          !primary.has(from) && candidates.has(from) && differs({ from, ...link }),
      ),
      ({ from }) => from,
    );
    const packagePath = root === '.' ? 'package.json' : root + '/package.json';
    const context = [
      packagePath,
      project.config,
      ...project.sourcePaths.filter(
        (path) =>
          isNextRoutingFile(root, path) ||
          /(?:^|\/)routes?\.ts$/.test(path) ||
          /\/route\.ts$/.test(path),
      ),
    ];
    return [...alternate].map(([seed, links]) => ({
      kind: 'binding',
      seed,
      key: extractionDigest(canonicalExtractionJson([project.id, seed, links])),
      paths: [
        ...new Set([
          seed,
          ...context,
          ...links.map(({ to }) => to).filter((path) => member.has(path)),
        ]),
      ].filter((path) => candidates.has(path)),
    }));
  }

  private async postingTargets(
    indexed: IndexedRevision,
    project: z.infer<typeof manifestSchema>['scopes'][number],
    eligible: ReadonlySet<string>,
    signal: AbortSignal,
  ): Promise<Readonly<Record<string, readonly string[]>>> {
    const definitions = new Map<string, Set<string>>();
    const references = new Map<string, Set<string>>();
    for (const { path, digest } of project.postingPages ?? []) {
      signal.throwIfAborted();
      if (!eligible.has(path)) continue;
      const bytes = await this.deps.artifacts.read(digest as ArtifactDigest);
      const page = postingPageSchema.parse(JSON.parse(bytes.toString()));
      if (
        extractionDigest(bytes) !== digest ||
        page.commit !== indexed.run.source.commit ||
        page.index !== project.index ||
        page.path !== path
      )
        throw new Error('SCIP posting page belongs to another pinned index.');
      for (const { symbol, kind } of page.postings) {
        const locations = kind === 'definition' ? definitions : references;
        const paths = locations.get(symbol) ?? new Set<string>();
        paths.add(path);
        locations.set(symbol, paths);
      }
    }
    const related = new Map<string, Set<string>>();
    for (const [symbol, callers] of references) {
      const targets = definitions.get(symbol);
      if (targets?.size !== 1) continue;
      const [target] = targets;
      if (!target) continue;
      for (const caller of callers) {
        if (caller === target) continue;
        const paths = related.get(caller) ?? new Set<string>();
        paths.add(target);
        related.set(caller, paths);
      }
    }
    return Object.fromEntries([...related].map(([path, targets]) => [path, [...targets].sort()]));
  }

  private async sealedProject(indexed: IndexedRevision, scope: ExtractionScope) {
    const digest = scope.investigationProgress?.plan;
    if (!digest) return undefined;
    return this.readProjectPlan(indexed, digest, scope.id);
  }

  private async readProjectPlan(indexed: IndexedRevision, digest: ArtifactDigest, scopeId: string) {
    const bytes = await this.deps.artifacts.read(digest);
    if (extractionDigest(bytes) !== digest)
      throw new Error('Project preparation plan digest changed.');
    const plan = z
      .strictObject({
        inventory: digestSchema,
        index: digestSchema,
        scope: z.string(),
        paths: z.array(z.string()),
        related: z.record(z.string(), z.array(z.string())).optional(),
        contexts: z
          .array(
            z.strictObject({
              kind: z.literal('binding'),
              seed: z.string(),
              key: z.string(),
              paths: z.array(z.string()),
            }),
          )
          .optional(),
      })
      .parse(JSON.parse(bytes.toString()));
    if (
      plan.inventory !== indexed.inventory ||
      plan.index !== indexed.index ||
      plan.scope !== scopeId ||
      plan.paths.some((path) => !safePath(path))
    )
      throw new Error('Project preparation plan belongs to another assignment.');
    return plan;
  }

  private preparation(
    scope: ExtractionScope,
    paths: readonly string[],
    read: PreparationRead,
    followUpKey?: string,
  ): PreparationCheckpoint {
    const progress = scope.investigationProgress;
    if (!progress?.plan) throw new Error('Source read has no sealed preparation plan.');
    const { ordinal, sourceOffset, plan } = progress;
    return {
      plan,
      ordinal,
      sourceOffset,
      windowEnd: Math.min(
        paths.length,
        (Math.floor(sourceOffset / investigationFileLimit) + 1) * investigationFileLimit,
      ),
      sourceCount: paths.length,
      ...(read.kind === 'primary' && { readOffset: paths.indexOf(read.path, sourceOffset) }),
      ...(followUpKey && { followUpKey }),
      read,
    };
  }

  /** Narrows the next turn to unfinished seeds of the original authorized request. */
  async continueInvestigation(
    attempt: TaskAttempt,
    paths: readonly string[],
    proof: readonly RequiredClaimEvidence[] = [],
    seedIds?: readonly string[],
  ): Promise<readonly InvestigationFollowUp[]> {
    const assignment = attempt.investigation;
    if (!assignment) return [];
    const request = await this.request(attempt);
    const owned = Map.groupBy(this.coverageSeeds(assignment) ?? [], ({ path }) => path);
    if (attempt.projectSessionKey) {
      const pending = [...new Set(paths)].filter((path) => owned.has(path)).sort();
      const requested = seedIds && new Set(seedIds);
      const current = new Map(
        pending
          .flatMap((path) => owned.get(path) ?? [])
          .filter(({ id }) => !requested || requested.has(id))
          .map((seed) => [seed.id, seed]),
      );
      if (current.size === 0 && proof.length > 0) {
        // A proof-only turn refers to its exact locators in workContext. Keep one
        // existing seed so the ledger does not assign a second owner to either endpoint.
        const seed =
          proof.flatMap(({ region }) => owned.get(region.path) ?? [])[0] ??
          owned.values().next().value?.[0];
        if (seed) current.set(seed.id, seed);
      }
      const [seed] = current.values();
      if (!seed || (!attempt.workContext && assignment.followUp && pending.length === owned.size))
        return [];
      return [
        {
          kind: 'continuation',
          key: extractionDigest(
            canonicalExtractionJson([
              assignment.projectScopeId,
              [...current.keys()].sort(),
              [...new Set(proof.map(({ candidateKey }) => candidateKey))].sort(),
            ]),
          ),
          seed: seed.path,
          paths: request.scope.allowedPaths,
          seeds: [...current.values()],
          ...(assignment.ranges && {
            ranges: assignment.ranges.filter((range) =>
              [...current.values()].some(
                ({ path, anchor }) =>
                  path === range.path &&
                  (!anchor ||
                    (anchor.startByte === range.startByte && anchor.endByte === range.endByte)),
              ),
            ),
          }),
        },
      ];
    }
    if (assignment.followUp?.kind === 'continuation') {
      if (!attempt.sourceBundle) return [];
      const source = stagedSourceSchema.parse(
        JSON.parse(Buffer.from(await this.deps.artifacts.read(attempt.sourceBundle)).toString()),
      );
      if (source.request !== attempt.request)
        throw new Error('Pending work has a different source request.');
      return [...new Set(paths)].flatMap((path) => {
        const encoded = Object.hasOwn(source.files, path) && source.files[path];
        if (!encoded || !owned.has(path)) return [];
        const bytes = Buffer.from(encoded, 'base64');
        let split = Math.floor(bytes.length / 2);
        while (split > 0 && ((bytes[split] ?? 0) & 0xc0) === 0x80) split--;
        if (split === 0) return [];
        const origin = assignment.ranges?.find((range) => range.path === path);
        const start = origin?.startByte ?? 0;
        const fileSha256 = origin?.fileSha256 ?? extractionDigest(bytes);
        return [
          { path, startByte: start, endByte: start + split, fileSha256 },
          { path, startByte: start + split, endByte: start + bytes.length, fileSha256 },
        ].map((range) => {
          const key = extractionDigest(
            canonicalExtractionJson([
              attempt.run.runId,
              assignment.projectScopeId,
              attempt.assignment?.manifest,
              range,
            ]),
          );
          return {
            kind: 'continuation' as const,
            key,
            seed: path,
            paths: [path],
            ranges: [range],
            seeds: [
              {
                id: `source-region-${key.slice(0, 24)}`,
                path,
                anchor: {
                  kind: 'source-region' as const,
                  startByte: range.startByte,
                  endByte: range.endByte,
                },
              },
            ],
          };
        });
      });
    }
    const locator = request.indexes.find(({ path }) => path === scopedIndexPath);
    const scoped = locator
      ? scopedIndexSchema.parse(
          JSON.parse(
            Buffer.from(
              await this.deps.artifacts.read(locator.digest as ArtifactDigest),
            ).toString(),
          ),
        )
      : undefined;
    const allowed = new Set(request.scope.allowedPaths);
    const nearby = Map.groupBy(scoped?.links ?? [], ({ from }) => from);
    const common = [...allowed].filter(
      (path) =>
        /(?:^|\/)(?:package|tsconfig)\.json$/.test(path) ||
        /(?:^|\/)routes?\.ts$/.test(path) ||
        isNextRoutingFile(request.scope.root, path),
    );
    return [...new Set(paths)]
      .filter((seed) => owned.has(seed) && allowed.has(seed))
      .map((seed) => {
        const context = new Set([seed, ...common]);
        const page = assignment.followUp?.candidatePage;
        if (page !== undefined) {
          for (const path of allowed) context.add(path);
        } else {
          for (const file of context) {
            for (const { to } of nearby.get(file) ?? []) if (allowed.has(to)) context.add(to);
          }
          for (const hint of scoped?.onboardingCandidates ?? []) {
            if (!hint.evidence.some(({ path }) => path === seed)) continue;
            for (const { path } of hint.evidence) if (allowed.has(path)) context.add(path);
          }
        }
        const files = [...allowed].filter((path) => context.has(path));
        const ranges = assignment.ranges?.filter(({ path }) => files.includes(path));
        return {
          kind: 'continuation',
          key: extractionDigest(
            canonicalExtractionJson([
              assignment.projectScopeId,
              assignment.followUp?.key,
              seed,
              files,
            ]),
          ),
          seed,
          paths: files,
          seeds: owned.get(seed) ?? [],
          ...(ranges?.length && { ranges }),
          ...(page !== undefined && { candidatePage: page }),
        };
      });
  }

  /** Schedules only missing direct bindings observed in a checked artifact. */
  async followBindings(
    { attempt, indexed }: CheckExtractionCandidate,
    evidence: readonly CrossProjectEvidence[],
    signal: AbortSignal,
  ): Promise<readonly InvestigationFollowUp[]> {
    const assignment = attempt.investigation;
    if (!assignment || !indexed.index || assignment.followUp?.kind === 'binding') return [];
    const request = await this.request(attempt);
    if (!(await this.assigned(attempt, request, signal, indexed))) return [];
    const manifest = await this.manifest(indexed, indexed.index);
    const project = manifest.scopes.find(
      ({ id }) => this.scopeId(id) === assignment.projectScopeId,
    );
    if (!project?.sourcePaths || !project.imports) return [];
    const membership = new Set(project.sourcePaths);
    const input = new Set(request.scope.allowedPaths);
    const imports = Map.groupBy(project.imports, ({ from }) => from);
    const policy = await this.policy(attempt.run, indexed.inventory, signal);
    if (policy.kind === RepositoryAnalysisPolicyKind.Failed) return [];
    const bytes = new Map<string, Uint8Array | undefined>();
    const read = async (path: string) => {
      if (!bytes.has(path))
        bytes.set(
          path,
          await this.deps.source.readFile({
            run: attempt.run,
            inventory: indexed.inventory,
            path: { kind: 'text', value: path },
            signal,
          }),
        );
      return bytes.get(path);
    };
    const byTarget = new Map<
      string,
      Array<Extract<CrossProjectEvidence, { kind: 'invocation' }>>
    >();
    for (const binding of evidence) {
      if (
        binding.kind !== 'invocation' ||
        !input.has(binding.call.path) ||
        assignment.ranges?.some(({ path }) => path === binding.call.path)
      )
        continue;
      const source = await read(binding.call.path);
      if (!source) continue;
      const specifier = this.bindingSpecifier(binding.call.path, source, binding.written);
      if (!specifier) continue;
      const targets = new Set(
        (imports.get(binding.call.path) ?? []).flatMap(({ to, specifier: id }) =>
          id === specifier && membership.has(to) && !input.has(to) && !policy.ignores(to)
            ? [to]
            : [],
        ),
      );
      if (targets.size !== 1) continue;
      const [target] = targets;
      if (!target) continue;
      const sameTarget = byTarget.get(target) ?? [];
      if (!sameTarget.some(({ key }) => key === binding.key)) sameTarget.push(binding);
      byTarget.set(target, sameTarget);
    }
    const common = [...input].filter(
      (path) =>
        path === project.config ||
        path.endsWith('/package.json') ||
        /(?:^|\/)routes?\.ts$/.test(path) ||
        isNextRoutingFile(request.scope.root, path),
    );
    const result: InvestigationFollowUp[] = [];
    for (const [target, bindings] of byTarget) {
      const pathSize = async (path: string) => (await read(path))?.byteLength ?? Infinity;
      let paths = new Set([target, ...common]);
      let keys: string[] = [];
      let seeds: InvestigationSeed[] = [];
      let total = (await Promise.all([...paths].map(pathSize))).reduce(
        (sum, size) => sum + size,
        0,
      );
      const flush = () => {
        const [first] = seeds;
        if (!first) return;
        result.push({
          kind: 'binding',
          seed: first.path,
          key: extractionDigest(
            canonicalExtractionJson([
              indexed.index,
              assignment.projectScopeId,
              target,
              keys.toSorted(),
            ]),
          ),
          bindingKeys: keys,
          bindingTarget: target,
          pathBytes: Object.fromEntries(
            [...paths].map((path) => [path, bytes.get(path)?.byteLength ?? 0]),
          ),
          paths: [...paths],
          seeds,
        });
      };
      for (const binding of bindings) {
        const path = binding.call.path;
        const length = paths.has(path) ? 0 : await pathSize(path);
        if (
          (!paths.has(path) && paths.size === investigationFileLimit) ||
          total + length > investigationByteLimit
        ) {
          flush();
          paths = new Set([target, ...common]);
          total = (await Promise.all([...paths].map(pathSize))).reduce(
            (sum, size) => sum + size,
            0,
          );
          keys = [];
          seeds = [];
        }
        const extra = paths.has(path) ? 0 : await pathSize(path);
        if (
          total + extra > investigationByteLimit ||
          (!paths.has(path) && paths.size === investigationFileLimit)
        )
          continue;
        paths.add(path);
        total += extra;
        keys.push(binding.key);
        seeds.push({
          path,
          id: `binding-${binding.key}`,
          anchor: {
            kind: 'binding',
            startByte: binding.call.startByte,
            endByte: binding.call.endByte,
          },
        });
      }
      flush();
    }
    return result;
  }

  private bindingSpecifier(path: string, bytes: Uint8Array, written: string): string | undefined {
    const [identifier] = written.split('.');
    const file = ts.createSourceFile(
      path,
      Buffer.from(bytes).toString('utf8'),
      ts.ScriptTarget.Latest,
    );
    const matches = file.statements.flatMap((statement) => {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))
        return [];
      const clause = statement.importClause;
      if (!clause || clause.isTypeOnly) return [];
      const bindings = clause.namedBindings;
      const match =
        clause.name?.text === identifier ||
        (bindings &&
          (ts.isNamespaceImport(bindings)
            ? bindings.name.text === identifier
            : bindings.elements.some((item) => !item.isTypeOnly && item.name.text === identifier)));
      return match ? [statement.moduleSpecifier.text] : [];
    });
    return matches.length === 1 ? matches[0] : undefined;
  }

  /** Locates an expired preparation using its saved read or next sealed seed. */
  async expirePreparation(
    indexed: IndexedRevision,
    scope: ExtractionScope,
  ): Promise<PreparationCheckpoint | undefined> {
    const progress = scope.investigationProgress;
    if (!progress) return undefined;
    const paths = (await this.sealedProject(indexed, scope))?.paths;
    if (!paths) return undefined;
    if (progress.preparation) return progress.preparation;
    const [head] = progress.followUps ?? [];
    const followUp =
      head?.kind === 'binding' && progress.sourceOffset < paths.length ? undefined : head;
    const path =
      followUp?.seed ??
      paths
        .slice(
          progress.sourceOffset,
          (Math.floor(progress.sourceOffset / investigationFileLimit) + 1) * investigationFileLimit,
        )
        .find(
          (path) =>
            !progress.skippedReads?.some(
              ({ read }) => read.kind === 'primary' && read.path === path,
            ),
        );
    return path
      ? this.preparation(
          scope,
          paths,
          {
            path,
            seed: path,
            kind: followUp ? 'follow-up' : 'primary',
          },
          followUp?.key,
        )
      : undefined;
  }

  /** Reopens legacy capacity gaps or stops an incompatible pending assignment. */
  async reconcilePlan(
    indexed: IndexedRevision,
    saved: readonly ExtractionScope[],
    signal: AbortSignal,
  ): Promise<readonly ExtractionScope[]> {
    const plan = await this.plan(indexed, signal);
    if (plan.some(({ id }) => id === 'policy-reindex')) return plan;
    const assignments = new Map(plan.map((scope) => [scope.id, scope]));
    return saved.map((scope) =>
      scope.reason === 'scope-limit' ? (assignments.get(scope.id) ?? scope) : scope,
    );
  }

  private async manifest(indexed: IndexedRevision, digest: ArtifactDigest) {
    const data = manifestSchema.parse(
      JSON.parse(new TextDecoder().decode(await this.deps.artifacts.read(digest))),
    );
    if (
      canonicalExtractionJson(data.run) !== canonicalExtractionJson(indexed.run) ||
      data.inventory !== indexed.inventory ||
      (data.version === 3 && !data.policy) ||
      new Set(data.scopes.map(({ id }) => id)).size !== data.scopes.length ||
      canonicalExtractionJson(data.scopes.map((item) => item.id)) !==
        canonicalExtractionJson(indexed.projectScopeIds)
    )
      throw new Error('Index manifest does not describe the pinned run.');
    return data;
  }

  private async policy(run: TaskAttempt['run'], inventory: ArtifactDigest, signal: AbortSignal) {
    const entries = await this.deps.source.readInventory(run, inventory, signal);
    return RepositoryAnalysisPolicy.read({
      run,
      inventory,
      entries,
      signal,
      readFile: this.deps.source.readFile.bind(this.deps.source),
    });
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
    beforeSourceRead?: Parameters<ExtractionProtocol['prepare']>[4],
    frontier?: Parameters<ExtractionProtocol['prepare']>[5],
  ): Promise<TaskAttempt> {
    const entries = await this.deps.source.readInventory(indexed.run, indexed.inventory, signal);
    const policy = await RepositoryAnalysisPolicy.read({
      entries,
      run: indexed.run,
      inventory: indexed.inventory,
      signal,
      readFile: this.deps.source.readFile.bind(this.deps.source),
    });
    if (policy.kind === RepositoryAnalysisPolicyKind.Failed || !indexed.index)
      throw new Error('Pinned source policy or project manifest is unavailable.');
    const { ignores } = policy;
    const data = await this.manifest(indexed, indexed.index);
    const configured = policy.kind === RepositoryAnalysisPolicyKind.Configured;
    if (
      data.version === 3
        ? data.policy?.kind !== policy.kind ||
          data.policy.configurationBlob !== policy.configurationBlob ||
          data.policy.ignoreBlob !== policy.ignoreBlob
        : configured
    )
      throw new Error('Pinned source policy does not match the project manifest.');
    const projects =
      data.version !== 1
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
    const packagePath = scope.root === '.' ? 'package.json' : `${scope.root}/package.json`;
    const progress = scope.investigationProgress;
    const single = indexed.run.onboardingMode === OnboardingMode.SingleSession;
    const eligible = this.candidatePaths(entries, ignores, single);
    const owned = progress
      ? this.ownedSourcePaths(project, single ? data.scopes : projects, eligible, single)
      : undefined;
    const assignment =
      configured || progress
        ? new Set([project.config, packagePath, ...project.sourcePaths, ...(owned ?? [])])
        : null;
    if (
      configured &&
      (!policy.directories.some((directory) => project.config?.startsWith(`${directory}/`)) ||
        project.sourcePaths.some((path) => !path.startsWith(`${scope.root}/`)))
    )
      throw new Error('Project assignment crosses the configured source scope.');
    const candidates = new Set(
      [...eligible].filter(
        (path) =>
          (assignment === null || assignment.has(path)) &&
          (single ||
            this.isSource(path) ||
            path === project.config ||
            /(?:^|\/)package\.json$/.test(path)),
      ),
    );
    const supported = new Set(projects.flatMap((item) => item.sourcePaths ?? []));
    const preferred = (project.onboardingPaths ?? []).filter((path) => candidates.has(path));
    const ranks = new Map(preferred.map((path, index) => [path, index]));
    const local = [
      ...new Set([project.config, packagePath, ...project.sourcePaths, ...(owned ?? [])]),
    ]
      .filter((path) => candidates.has(path))
      .sort(
        (left, right) =>
          (ranks.get(left) ?? 65) - (ranks.get(right) ?? 65) ||
          this.priority(left) - this.priority(right) ||
          left.localeCompare(right, 'en'),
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
    const profileKey =
      progress && indexed.index
        ? extractionDigest(
            canonicalExtractionJson({
              run: indexed.run,
              inventory: indexed.inventory,
              index: indexed.index,
              project: scope.id,
              plan: progress.plan,
              registry: indexed.registry,
              files: [...this.trusted]
                .filter(([path]) => path.startsWith('/workspace/capabilities/'))
                .sort(([left], [right]) => left.localeCompare(right, 'en'))
                .map(([path, bytes]) => [path, extractionDigest(bytes)]),
              protocol: 'project-selection-1',
            }),
          )
        : undefined;
    const priorCandidate =
      scope.attempt?.mode === 'select' ? scope.attempt : scope.selectionOutcome?.attempt;
    const prior =
      progress && selection && priorCandidate?.investigation?.ordinal === progress.ordinal
        ? priorCandidate
        : undefined;
    const reusing = Boolean(progress && selection && !prior && scope.selectionOutcome);
    if (
      reusing &&
      (scope.selectionOutcome?.artifact !== selection ||
        scope.selectionOutcome?.attempt.selectionProfileKey !== profileKey)
    )
      selection = null;
    const routingContext = local.filter((path) => isNextRoutingFile(scope.root, path));
    const bindingContext = [
      project.config,
      packagePath,
      ...routingContext,
      ...local.filter((path) => /(?:^|\/)routes?\.ts$/.test(path)).slice(0, 1),
    ].filter((path) => candidates.has(path));
    const ordered = single
      ? (owned ?? []).toSorted()
      : owned
        ? this.orderedSources(owned, project.onboardingPaths ?? [], candidates)
        : local.filter((path) => path !== project.config && path !== packagePath);
    const pendingBindings = progress?.followUps ?? [];
    const [head] = pendingBindings;
    const followUp =
      head?.kind === 'binding' && (progress?.sourceOffset ?? 0) < ordered.length ? undefined : head;
    const sealedProject = await this.sealedProject(indexed, scope);
    const sealed = sealedProject?.paths;
    if (sealed && canonicalExtractionJson(sealed) !== canonicalExtractionJson(ordered))
      throw new Error('Source order changed after sealing the project preparation plan.');
    const prepareRead = (read: PreparationRead) => {
      if (!sealed) return true;
      if (
        progress?.skippedReads?.some(
          ({ read: skipped }) =>
            skipped.path === read.path &&
            (skipped.kind === 'primary' || skipped.seed === read.seed),
        )
      )
        return false;
      beforeSourceRead?.(this.preparation(scope, sealed, read, followUp?.key));
      return true;
    };
    const planner =
      progress && !prior && !single
        ? new InvestigationPlan({
            paths: ordered,
            context: [...bindingContext, ...(progress.ordinal === 0 ? preferred : [])],
            ...(sealedProject?.related && { nearby: sealedProject.related }),
            ...(this.deps.source.readFileWindow && {
              readWindow: (read: PreparationRead, startByte: number, maximumBytes: number) =>
                !candidates.has(read.path) || !prepareRead(read)
                  ? Promise.resolve(undefined)
                  : (this.deps.source.readFileWindow?.({
                      run: indexed.run,
                      inventory: indexed.inventory,
                      path: { kind: 'text', value: read.path },
                      signal,
                      startByte,
                      maximumBytes,
                    }) ?? Promise.resolve(undefined)),
            }),
            dependencies: new Map(
              ordered.map((path) => [
                path,
                (importsByPath.get(path)?.map(({ to }) => to) ?? []).filter((target) =>
                  candidates.has(target),
                ),
              ]),
            ),
            read: (path, read) =>
              !candidates.has(path) || (read && !prepareRead(read))
                ? Promise.resolve(undefined)
                : this.deps.source.readFile({
                    run: indexed.run,
                    inventory: indexed.inventory,
                    path: { kind: 'text', value: path },
                    signal,
                  }),
          })
        : undefined;
    const prepared =
      !planner || !progress
        ? undefined
        : followUp
          ? await planner.prepareFollowUp(
              followUp,
              progress.sourceOffset,
              pendingBindings.length > 1,
              signal,
            )
          : await planner.prepare(
              progress.sourceOffset,
              signal,
              sealed
                ? Math.min(
                    sealed.length,
                    (Math.floor(progress.sourceOffset / investigationFileLimit) + 1) *
                      investigationFileLimit,
                  )
                : undefined,
              progress.skippedReads?.flatMap(({ read }) =>
                read.kind === 'primary' ? [read.path] : [],
              ),
              progress.sourceByteOffset,
            );
    let investigation =
      prepared && progress
        ? {
            projectScopeId: scope.id,
            ordinal: progress.ordinal,
            sourceOffset: progress.sourceOffset,
            nextSourceOffset: prepared.nextSourceOffset,
            ...(prepared.nextSourceByteOffset !== undefined
              ? { nextSourceByteOffset: prepared.nextSourceByteOffset }
              : followUp && progress.sourceByteOffset !== undefined
                ? { nextSourceByteOffset: progress.sourceByteOffset }
                : {}),
            exhausted: prepared.exhausted,
            ownedPaths: prepared.ownedPaths,
            gaps: prepared.gaps,
            ...(prepared.ranges && { ranges: prepared.ranges }),
            ...(prepared.ownedRanges && { ownedRanges: prepared.ownedRanges }),
            ...(followUp && { followUp }),
            ...(prepared.followUps.length > 0 && { followUps: prepared.followUps }),
          }
        : prior?.investigation;
    if (single) {
      if (!progress?.plan || !sealed || !ordered.length)
        throw new ManagedAttemptFailed('source-unavailable', false);
      const previous = prior ?? scope.selectionOutcome?.attempt;
      const cached =
        previous?.sourceBundle &&
        stagedSourceSchema.parse(
          JSON.parse(Buffer.from(await this.deps.artifacts.read(previous.sourceBundle)).toString()),
        );
      if (
        cached &&
        (cached.request !== previous?.request ||
          Object.keys(cached.files).length !== ordered.length)
      )
        throw new ManagedAttemptFailed('source-unavailable', false);
      for (const path of ordered) {
        signal.throwIfAborted();
        const encoded = cached ? cached.files[path] : undefined;
        const content = cached
          ? encoded === undefined
            ? undefined
            : Buffer.from(encoded, 'base64')
          : await this.deps.source.readFile({
              run: indexed.run,
              inventory: indexed.inventory,
              path: { kind: 'text', value: path },
              signal,
            });
        if (content === undefined) throw new ManagedAttemptFailed('source-unavailable', false);
        allowed.add(path);
        sourceFiles.set(path, Buffer.from(content).toString('base64'));
      }
      const ownedRanges = (followUp?.seeds?.map(({ path }) => path) ?? ordered).map((path) => {
        const bytes = Buffer.from(sourceFiles.get(path) ?? '', 'base64');
        return { path, startByte: 0, endByte: bytes.length, fileSha256: extractionDigest(bytes) };
      });
      investigation = {
        projectScopeId: scope.id,
        ordinal: progress.ordinal,
        sourceOffset: progress.sourceOffset,
        nextSourceOffset: followUp ? progress.sourceOffset : ordered.length,
        exhausted: true,
        ownedPaths: followUp ? [] : ordered,
        ownedRanges,
        gaps: [],
        ...(followUp && { followUp, seeds: followUp.seeds }),
      };
    }
    if (progress && !investigation) throw new Error('Missing sealed investigation assignment.');
    if (prepared) {
      for (const [path, content] of prepared.files) {
        allowed.add(path);
        sourceFiles.set(path, Buffer.from(content).toString('base64'));
      }
    } else if (prior && !single) {
      if (
        !prior.sourceBundle ||
        investigation?.projectScopeId !== scope.id ||
        investigation.ordinal !== progress?.ordinal
      )
        throw new Error('Selection belongs to another investigation.');
      const source = stagedSourceSchema.parse(
        JSON.parse(new TextDecoder().decode(await this.deps.artifacts.read(prior.sourceBundle))),
      );
      if (source.request !== prior.request) throw new Error('Selection source assignment changed.');
      for (const [path, encoded] of Object.entries(source.files)) {
        if (!candidates.has(path))
          throw new Error('Selection source is outside the pinned project.');
        allowed.add(path);
        sourceFiles.set(path, encoded);
      }
    }
    if (investigation) {
      links.push(...project.imports.filter(({ from, to }) => allowed.has(from) && allowed.has(to)));
    }
    while (!investigation && allowed.size < fileLimit && total < bytesLimit) {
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
    let selected =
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
    const sourceContents = new Map(
      [...sourceFiles]
        .filter(([path]) => !investigation?.ranges?.some((range) => range.path === path))
        .map(([path, encoded]) => [path, Buffer.from(encoded, 'base64').toString('utf8')]),
    );
    const checker =
      project.postingPages?.length || backendSelected || preferred.length > 0 || followUp
        ? new OntologyEvidenceChecker(sourceContents, scopedLinks)
        : undefined;
    const page = followUp?.candidatePage ?? 0;
    const callPage =
      !single && project.postingPages?.length
        ? checker?.callCandidates(callSources, { offset: page * 3, limit: 4 })
        : undefined;
    const callCandidates =
      !single && backendSelected
        ? (callPage?.slice(0, 3) ?? checker?.callCandidates(callSources))
        : undefined;
    const handoffs = checker?.onboardingHandoffs(scope.root, sourceContents, single);
    const handoffPage = single ? handoffs : handoffs?.slice(page * 16, (page + 1) * 16 + 1);
    if (
      selected &&
      reusing &&
      handoffPage?.some(
        ({ kind }) =>
          !selected ||
          !selected.decisions.some(
            ({ status, module }) =>
              status === 'selected' && module.id === onboardingClaimRules[kind].module,
          ),
      )
    ) {
      selection = null;
      selected = null;
    }
    const activePaths = new Set(followUp?.seeds?.map(({ path }) => path));
    for (const { region } of scope.singleSessionProgress?.missingEvidence ?? [])
      activePaths.add(region.path);
    const onboardingCandidates = (single ? handoffPage : handoffPage?.slice(0, 16))?.flatMap(
      (proof) => {
        const { module, predicate, from, to } = onboardingClaimRules[proof.kind];
        if (single && followUp && !proof.evidence.some(({ path }) => activePaths.has(path)))
          return [];
        if (
          selected &&
          !selected.decisions.some(
            (entry) => entry.module.id === module && entry.status === 'selected',
          )
        )
          return [];
        const presentationEvidence = single
          ? [
              ...(proof.validation
                ? [
                    { ...proof.validation.guard, role: 'validation-guard' },
                    { ...proof.validation.rejection, role: 'validation-rejection' },
                  ]
                : []),
              ...(proof.sqliteMigration
                ? [
                    { ...proof.sqliteMigration.invocation, role: 'migration-runner' },
                    { ...proof.sqliteMigration.command, role: 'migration-entry' },
                  ]
                : []),
            ]
          : [];
        return [
          {
            kind: proof.kind,
            module,
            predicate,
            source: proof.source.label,
            target: proof.target.label,
            ...(single && {
              sourceProof: { moduleId: from[0], typeIri: from[1], role: from[2] },
              targetProof: { moduleId: to[0], typeIri: to[1], role: to[2] },
            }),
            evidence: proof.evidence.map((span) => ({
              ...span,
              fileSha256: extractionDigest(sourceContents.get(span.path) ?? ''),
            })),
            ...(presentationEvidence.length > 0 && {
              presentationEvidence: presentationEvidence.map((span) => ({
                ...span,
                fileSha256: extractionDigest(sourceContents.get(span.path) ?? ''),
              })),
            }),
          },
        ];
      },
    );
    if (
      investigation &&
      !single &&
      !prior &&
      followUp?.kind !== 'continuation' &&
      project.postingPages?.length &&
      ((callPage?.length ?? 0) > 3 || (handoffPage?.length ?? 0) > 16)
    ) {
      const seed = followUp?.seed ?? investigation.ownedPaths[0];
      if (seed) {
        investigation = {
          ...investigation,
          exhausted: false,
          followUps: [
            ...(investigation.followUps ?? []),
            {
              kind: 'candidates',
              key: extractionDigest(
                canonicalExtractionJson([scope.id, seed, allowedPaths, page + 1]),
              ),
              seed,
              paths: allowedPaths,
              candidatePage: page + 1,
            },
          ],
        };
      }
    }
    if (investigation && !prior) {
      const seeds: InvestigationSeed[] = followUp?.seeds
        ? [...followUp.seeds]
        : (this.coverageSeeds(investigation) ?? []);
      if (!single && project.postingPages?.length && followUp?.kind !== 'continuation') {
        const append = (
          { path, startByte, endByte }: { path: string; startByte: number; endByte: number },
          kind: 'entry-point' | 'binding',
        ) => {
          if (!allowed.has(path) || !scoped.has(path)) return;
          const id =
            kind +
            '-' +
            extractionDigest(
              canonicalExtractionJson([
                indexed.run.source.commit,
                scope.id,
                path,
                kind,
                startByte,
                endByte,
              ]),
            ).slice(0, 24);
          if (!seeds.some((seed) => seed.id === id))
            seeds.push({ id, path, anchor: { kind, startByte, endByte } });
        };
        for (const { invocation } of callPage?.slice(0, 3) ?? []) append(invocation, 'binding');
        for (const proof of handoffPage?.slice(0, 16) ?? [])
          append(proof.source.anchor, 'entry-point');
      }
      investigation = { ...investigation, seeds };
    }
    const seeds = this.coverageSeeds(investigation);
    const paths = new Set(allowedPaths.map(GitTreePath.fromText.bind(GitTreePath)));
    const scopedInventory = await this.deps.artifacts.write(
      Buffer.from(
        canonicalExtractionJson({
          commit: indexed.run.source.commit,
          entries: entries
            .filter((entry) => paths.has(entry.path))
            .map((entry) =>
              single
                ? {
                    ...entry,
                    fileSha256: extractionDigest(
                      Buffer.from(
                        sourceFiles.get(GitTreePath.toText(entry.path) ?? '') ?? '',
                        'base64',
                      ),
                    ),
                  }
                : entry,
            ),
          sourceInventory: indexed.inventory,
          ...(investigation?.ranges && { ranges: investigation.ranges }),
        }),
      ),
    );
    // The full SCIP artifact is local. Send only import locators within the selected source set.
    const indexDigest = scope.index
      ? await this.deps.artifacts.write(
          Buffer.from(
            canonicalExtractionJson({
              version: 2,
              commit: indexed.run.source.commit,
              links: scopedLinks,
              ...(single && sealedProject?.related && { scipTargets: sealedProject.related }),
              ...(seeds && { seeds }),
              ...(callCandidates && { callCandidates }),
              ...(onboardingCandidates?.length && { onboardingCandidates }),
            }),
          ),
        )
      : null;
    const indexes = indexDigest
      ? [{ path: single ? projectIndexPath(indexDigest) : scopedIndexPath, digest: indexDigest }]
      : [];
    const mode = selection ? 'extract' : 'select';
    const taskScopeId = investigation
      ? this.investigationId(
          indexed.run.runId,
          indexed.index,
          scope.id,
          investigation.ordinal,
          investigation.followUp?.key,
        )
      : scope.id;
    const taskId = `${taskScopeId}-${mode}`;
    const attemptId = randomUUID();
    const source = {
      repositoryId: indexed.run.source.sourceCodeRepository.id,
      revision: indexed.run.source.commit,
      snapshotDigest: indexed.inventory,
    };
    if (reusing && selection) {
      const profile = verifiedSelectionSchema.parse(
        JSON.parse(Buffer.from(await this.deps.artifacts.read(selection)).toString()),
      );
      if (
        profile.runId !== indexed.run.runId ||
        profile.registryDigest !== indexed.registry ||
        canonicalExtractionJson(profile.source) !== canonicalExtractionJson(source)
      )
        throw new Error(
          'The checked ontology selection does not match the pinned project profile.',
        );
      const certificate = {
        schemaVersion: 1,
        runId: indexed.run.runId,
        taskId: `${taskScopeId}-profile`,
        attemptId,
        source,
        registryDigest: indexed.registry,
        requestDigest: scope.selectionOutcome?.attempt.request,
        scopes: [{ id: taskScopeId, root: scope.root, kind: 'typescript-project' }],
        decisions: profile.decisions
          .filter(({ status }) => status === 'selected')
          .map(({ module }) => ({
            scopeId: taskScopeId,
            module,
            status: 'selected',
            basis: 'task-required',
            reason: 'The caller verified this module for the same pinned project profile.',
            evidenceIds: [],
          })),
        evidence: [],
        gaps: [],
      };
      if (!this.valid('selection', certificate))
        throw new Error('Invalid scoped selection certificate.');
      selection = await this.deps.artifacts.write(
        Buffer.from(canonicalExtractionJson(certificate)),
      );
    }
    const workContext =
      single && selection
        ? await this.buildWorkContext({
            indexed,
            scope,
            selection,
            snapshot: scopedInventory,
            seeds: seeds ?? [],
            allowedPaths,
            frontier,
            ranges: investigation?.ranges ?? investigation?.followUp?.ranges ?? [],
          })
        : undefined;
    const input = {
      schemaVersion: 1,
      mode,
      runId: indexed.run.runId,
      taskId,
      attemptId,
      source,
      sourceRoot: 'inputs/source',
      inventory: { path: 'inputs/inventory.json', digest: scopedInventory },
      registryPath: 'inputs/registry/approved-ontology-catalog.json',
      registryDigest: indexed.registry,
      ...(workContext && {
        workContext: { path: workContextPath(workContext), digest: workContext },
      }),
      indexes,
      scope: {
        id: taskScopeId,
        root: scope.root,
        kind: 'typescript-project',
        allowedPaths,
        ...(seeds && { seedIds: seeds.map(({ id }) => id) }),
      },
      competencyQuestions: single
        ? mode === 'select'
          ? [
              'Use the entire staged project snapshot to discover source-supported capabilities and select the applicable ontologies. Cite exact pinned byte ranges and account for uncertainty.',
            ]
          : [
              'Read workContext before inspecting source. For component-inventory, identify source-backed components, their responsibilities, owned entry points, mounts, dispatch, storage and integrations. Use the complete snapshot and scoped index to locate both endpoints of actual bindings.',
              'For continue or repair-proof, work only on outstanding seeds and missing proof roles. Read the accepted claim pages under inputs/checked-claims/<digest>.json. Output newly supported claims with the local endpoint references they need, and a disposition for each assigned seed. Repeating an earlier map does not advance this work.',
              'Use coverage.reasonCode for incomplete work. Mark work unfinished-analysis when you have yet to trace its behavior or bindings. Report tool-budget or output-budget when it ends this turn. Distinguish a checked but unproved binding, unsupported construct, and unavailable assigned input. Include the evidence that supports the outcome.',
              'For onboardingCandidates, use exactly the proposed module and type on each endpoint with its own evidence role, and attach every decisive evidence role to the relationship. Cite exact pinned byte ranges. Do not copy one role onto an endpoint unless its span establishes that role. Distinguish incomplete evidence from source you did not examine.',
            ]
        : mode === 'select'
          ? [
              'Which approved ontology modules apply to this scope based on pinned source and wired entry points? Use onboardingCandidates as evidence locators where present.',
              'Before writing selection.json, check each evidence span against the pinned source. Use exact UTF-8 byte ranges. Cite the decisive declarations, call sites or configuration. Use separate evidence spans when a decision needs multiple source locations. Record a gap if assigned evidence does not support a decision.',
              ...(investigation?.ranges
                ? [
                    'When inventory.json lists ranges, use the SHA-256 and original starting offset from the matching range for each citation. The staged file is a segment of the original pinned blob.',
                  ]
                : []),
            ]
          : [
              ...(investigation
                ? [
                    'Investigate the assigned source and seed IDs. Extract all source-supported workflow facts in this scope using the accepted modules and their evidence rules. Cite each endpoint and its binding when proposing a relationship. Record unexamined source and unresolved bindings explicitly.',
                    'If project-imports.json lists onboardingCandidates, validate their pinned excerpts and use the ontology handoff recipe with the exact roles in each proof.',
                    'For a call with no assigned declaration, cite the local CallSite and WrittenCallTarget with the backend reference relation. Report local callable declarations with their declaration spans. A compiler check can join separately assigned endpoints.',
                  ]
                : []),
              ...(investigation?.ranges
                ? [
                    'When inventory.json lists ranges, the file under inputs/source contains only the listed bytes. Cite absolute byte offsets by adding startByte from the range to the local offset. Use the range fileSha256, which identifies the full pinned file. Do not infer code outside the range.',
                  ]
                : []),
              'Using only the accepted module selection, check the call candidates in inputs/project-imports.json in order. When backend is selected, use the backend call recipe in references/graph-contract.md for each supported cross-file invocation. Record the gap for a candidate that cannot be established.',
            ],
      budgets: { maxOutputBytes: 256000, maxToolCalls: 40, maxRepairAttempts: 1, maxSubagents: 0 },
      outputDirectory: single ? `outputs/${attemptId}` : 'outputs',
      ...(selection
        ? {
            selection: {
              path: single ? `inputs/selections/${selection}.json` : 'inputs/selection.json',
              digest: selection,
            },
          }
        : {}),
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
      scopeId: taskScopeId,
      taskId,
      attemptId,
      mode,
      request: requestArtifact,
      submissionKey: randomUUID(),
      selection,
      ...(single && {
        projectSessionKey: (scope.sessionId && scope.projectSessionKey) || randomUUID(),
        proofProfile: onboardingProofProfile,
      }),
      ...(workContext && { workContext }),
      ...(profileKey && { selectionProfileKey: profileKey }),
      ...(data.version === 3
        ? { assignment: { version: 3, manifest: indexed.index } as const }
        : { compilerAssignmentVersion: 2 as const }),
      sourceBundle,
      ...(investigation && { investigation }),
      sourceComplete: investigation
        ? indexes.length > 0
        : allowed.size === scoped.size && links.length === scopedLinks.length && indexes.length > 0,
    };
  }

  private async buildWorkContext(input: {
    readonly indexed: IndexedRevision;
    readonly scope: ExtractionScope;
    readonly selection: ArtifactDigest;
    readonly snapshot: ArtifactDigest;
    readonly seeds: readonly InvestigationSeed[];
    readonly allowedPaths: readonly string[];
    readonly frontier: Parameters<ExtractionProtocol['prepare']>[5];
    readonly ranges: readonly AssignedSourceRange[];
  }): Promise<ArtifactDigest> {
    const { indexed, scope, selection, snapshot, seeds, allowedPaths, frontier } = input;
    const seen = new Set<string>();
    const acceptedClaimPages: ArtifactDigest[] = [];
    for (const digest of frontier?.checkedDecisionArtifacts() ?? []) {
      const decision = checkedDecisionsSchema.parse(
        JSON.parse(Buffer.from(await this.deps.artifacts.read(digest)).toString()),
      );
      if (
        decision.runId !== indexed.run.runId ||
        decision.projectScopeId !== scope.id ||
        decision.revision !== indexed.run.source.commit ||
        decision.proofProfile !== onboardingProofProfile
      )
        throw new Error('Checked receipt belongs to a different project assignment.');
      const unique = decision.accepted.filter(({ id }) => {
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      if (unique.length > 0)
        acceptedClaimPages.push(
          await this.deps.artifacts.write(Buffer.from(canonicalExtractionJson(unique))),
        );
    }
    const progress = scope.singleSessionProgress;
    const corrective = Boolean(
      progress?.correctiveWorkKey &&
      progress.correctiveWorkKey === scope.investigationProgress?.followUps?.[0]?.key,
    );
    const owned = new Set(allowedPaths);
    const seedIds = new Set(seeds.map(({ id }) => id));
    const pending = this.pendingSourceWork(seeds, input.ranges);
    if (pending.some(({ path }) => !owned.has(path)) || seedIds.size !== pending.length)
      throw new Error('Work context seeds do not match the authorized source snapshot.');
    const context = workContextSchema.parse({
      version: 1,
      coverageProtocol: 'structured-coverage-1',
      runId: indexed.run.runId,
      projectScopeId: scope.id,
      snapshot,
      selection,
      proofProfile: onboardingProofProfile,
      stage: corrective
        ? 'repair-proof'
        : scope.investigationProgress?.ordinal
          ? 'continue'
          : 'component-inventory',
      pending,
      missingEvidence: (progress?.missingEvidence ?? []).filter(({ region }) =>
        owned.has(region.path),
      ),
      acceptedClaimPages,
    });
    return this.deps.artifacts.write(Buffer.from(canonicalExtractionJson(context)));
  }

  /** Addresses each pending seed at its original owned range when one was assigned. */
  private pendingSourceWork(
    seeds: readonly InvestigationSeed[],
    ranges: readonly AssignedSourceRange[],
  ): z.infer<typeof workContextSchema>['pending'] {
    const byPath = Map.groupBy(ranges, ({ path }) => path);
    return seeds.map(({ id, path, anchor }) => {
      const candidates = byPath.get(path) ?? [];
      const range = anchor
        ? candidates.find(
            ({ startByte, endByte }) =>
              startByte === anchor.startByte && endByte === anchor.endByte,
          )
        : candidates.length === 1
          ? candidates[0]
          : undefined;
      return { seedId: id, path, ...(range && { range }) };
    });
  }

  private isSource(path: string): boolean {
    return /\.(?:[cm]?ts|tsx|sql)$/.test(path) && !path.endsWith('.d.ts');
  }

  private candidatePaths(
    entries: readonly TrackedRepositoryEntry[],
    ignores: (path: string) => boolean,
    single = false,
  ): Set<string> {
    const excluded = single
      ? /(?:^|\/)(?:node_modules|vendor|\.git)(?:\/|$)/i
      : /(?:^|\/)(?:node_modules|vendor|dist|\.git|\.agents|\.github|__tests__|fixtures)(?:\/|$)|(?:\.test|\.spec)\./i;
    return new Set(
      entries.flatMap(({ path: raw, mode }) => {
        const path = GitTreePath.toText(raw);
        return path &&
          (mode === '100644' || mode === '100755') &&
          safePath(path) &&
          !ignores(path) &&
          !excluded.test(path)
          ? [path]
          : [];
      }),
    );
  }

  private priority(path: string): number {
    if (/(?:^|\/)(?:package|tsconfig)\.json$/.test(path)) return 0;
    if (/(?:^|\/)(?:worker|runtime|routes?|server|jobs?|api)(?:[\/.\-]|$)/.test(path)) return 1;
    return 2;
  }

  private investigationSeeds(investigation: TaskAttempt['investigation']) {
    if (!investigation?.followUp) return investigation?.ownedPaths;
    return investigation.gaps.length === 0
      ? (investigation.followUp.seeds?.map(({ path }) => path) ?? [investigation.followUp.seed])
      : [];
  }

  private coverageSeeds(
    investigation: TaskAttempt['investigation'],
  ): InvestigationSeed[] | undefined {
    return investigation?.seeds
      ? [...investigation.seeds]
      : this.investigationSeeds(investigation)?.map((path) => {
          const range = investigation?.ranges?.find((item) => item.path === path);
          return {
            id: `${range ? 'source-region' : 'seed'}-${extractionDigest(range ? canonicalExtractionJson(range) : path).slice(0, 24)}`,
            path,
            ...(range && {
              anchor: {
                kind: 'source-region' as const,
                startByte: range.startByte,
                endByte: range.endByte,
              },
            }),
          };
        });
  }

  private investigationId(
    runId: string,
    manifest: string,
    project: string,
    ordinal: number,
    binding?: string,
  ) {
    return `investigation-${extractionDigest(JSON.stringify([runId, manifest, project, ordinal, ...(binding ? [binding] : [])])).slice(0, 24)}`;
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
      request.workContext?.digest !== attempt.workContext ||
      request.registryDigest !== this.registry
    )
      throw new Error('Stored extraction request belongs to a different attempt.');
    if (request.workContext) await this.readWorkContext(attempt, request);
    return request;
  }

  private async readWorkContext(attempt: TaskAttempt, request: ExtractionRequest) {
    const pointer = request.workContext;
    if (!pointer || !attempt.projectSessionKey || pointer.path !== workContextPath(pointer.digest))
      throw new Error('Stored work context does not match the project session.');
    const bytes = await this.deps.artifacts.read(pointer.digest as ArtifactDigest);
    const context = workContextSchema.parse(JSON.parse(Buffer.from(bytes).toString()));
    const legacy = context.coverageProtocol === undefined;
    const expected = this.pendingSourceWork(
      this.coverageSeeds(attempt.investigation) ?? [],
      legacy
        ? []
        : (attempt.investigation?.ranges ?? attempt.investigation?.followUp?.ranges ?? []),
    );
    if (
      extractionDigest(bytes) !== pointer.digest ||
      context.runId !== request.runId ||
      context.projectScopeId !== attempt.investigation?.projectScopeId ||
      context.snapshot !== request.inventory.digest ||
      context.selection !== attempt.selection ||
      context.proofProfile !== attempt.proofProfile ||
      context.proofProfile !== (legacy ? legacyOnboardingProofProfile : onboardingProofProfile) ||
      canonicalExtractionJson(context.pending) !== canonicalExtractionJson(expected) ||
      context.missingEvidence.some(
        ({ region }) => !request.scope.allowedPaths.includes(region.path),
      )
    )
      throw new Error('Stored work context does not match its checked assignment.');
    return { bytes, context };
  }

  /** Loads verified claim references from this project's immutable continuation context. */
  async acceptedClaims(attempt: TaskAttempt, request: ExtractionRequest) {
    const { context } = await this.readWorkContext(attempt, request);
    const result = new Map<string, z.infer<typeof checkedDecisionsSchema>['accepted'][number]>();
    for (const digest of context.acceptedClaimPages) {
      const bytes = await this.deps.artifacts.read(digest as ArtifactDigest);
      if (extractionDigest(bytes) !== digest) throw new Error('Stored checked claim page changed.');
      const page = checkedDecisionsSchema.shape.accepted.parse(
        JSON.parse(Buffer.from(bytes).toString()),
      );
      for (const claim of page) result.set(claim.id, claim);
    }
    return result;
  }

  /** Builds a hosted file set from the trusted catalog and just the assigned pinned source. */
  async stage(attempt: TaskAttempt, signal: AbortSignal): Promise<ReadonlyMap<string, Uint8Array>> {
    const request = await this.request(attempt);
    const single = attempt.projectSessionKey !== undefined;
    if (!(await this.assigned(attempt, request, signal)))
      throw new Error('Stored attempt does not have a checked compiler assignment.');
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
    const result = new Map(this.trusted);
    for (const index of request.indexes)
      result.set(
        `/workspace/${index.path}`,
        await this.deps.artifacts.read(index.digest as ArtifactDigest),
      );
    result.set(extractionRequestPath(attempt), await this.deps.artifacts.read(attempt.request));
    if (request.workContext) {
      const { bytes, context } = await this.readWorkContext(attempt, request);
      result.set(`/workspace/${request.workContext.path}`, bytes);
      for (const digest of context.acceptedClaimPages) {
        const page = await this.deps.artifacts.read(digest as ArtifactDigest);
        if (extractionDigest(page) !== digest)
          throw new Error('Checked claim page does not match the authorized work context.');
        result.set(`/workspace/${acceptedClaimsPath(digest)}`, page);
      }
    }
    const inventoryBytes = await this.deps.artifacts.read(
      request.inventory.digest as ArtifactDigest,
    );
    result.set('/workspace/inputs/inventory.json', inventoryBytes);
    const hashes = single
      ? new Map(
          scopedInventorySchema
            .parse(JSON.parse(Buffer.from(inventoryBytes).toString()))
            .entries.map(({ path, fileSha256 }) => [path, fileSha256]),
        )
      : undefined;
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
      result.set(`/workspace/${request.selection?.path ?? 'inputs/selection.json'}`, bytes);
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
      if (bytes === undefined || (!single && bytes.includes(0)))
        throw new Error('Pinned source unavailable.');
      if (hashes && hashes.get(GitTreePath.fromText(path)) !== extractionDigest(bytes))
        throw new Error('Snapshot bytes do not match the pinned project manifest.');
      const range = attempt.investigation?.ranges?.find((item) => item.path === path);
      if (range && bytes.length !== range.endByte - range.startByte)
        throw new Error('Scoped bundle does not match the authorized range.');
      total += bytes.length;
      if (!single && total > bytesLimit) throw new Error('Scoped bundle exceeds the byte limit.');
      result.set(`/workspace/inputs/source/${path}`, bytes);
    }
    return result;
  }

  /** Checks that tracked routing configuration was available in the authorized source bundle. */
  async hasCompleteRoutingContext(
    attempt: TaskAttempt,
    request: ExtractionRequest,
    source: ReadonlyMap<string, string>,
    signal: AbortSignal,
  ): Promise<boolean> {
    const inventory = await this.deps.source.readInventory(
      attempt.run,
      request.source.snapshotDigest as ArtifactDigest,
      signal,
    );
    return inventory.every(({ path }) => {
      const text = GitTreePath.toText(path);
      return !text || !isNextRoutingFile(request.scope.root, text) || source.has(text);
    });
  }

  /** Checks the saved source assignment before disclosure or independent admission. */
  async assigned(
    attempt: TaskAttempt,
    request: ExtractionRequest,
    signal: AbortSignal,
    indexed?: IndexedRevision,
  ): Promise<boolean> {
    const inventory = request.source.snapshotDigest as ArtifactDigest;
    const single = attempt.run.onboardingMode === OnboardingMode.SingleSession;
    if (single !== Boolean(attempt.projectSessionKey)) return false;
    if (indexed && indexed.inventory !== inventory) return false;
    if (!attempt.assignment) {
      if (attempt.compilerAssignmentVersion !== 2) return false;
      const entries = await this.deps.source.readInventory(attempt.run, inventory, signal);
      // Old cached bundles already applied .narysignore during preparation. A pinned config
      // requires a policy check because the original planner did not read it.
      if (attempt.sourceBundle && !entries.some(({ path }) => path === 'narys.toml')) return true;
      const policy = await this.policy(attempt.run, inventory, signal);
      return (
        policy.kind === RepositoryAnalysisPolicyKind.Repository &&
        !request.scope.allowedPaths.some(policy.ignores)
      );
    }
    if (
      attempt.assignment.version !== 3 ||
      (indexed && indexed.index !== attempt.assignment.manifest)
    )
      return false;
    const bytes = await this.deps.artifacts.read(attempt.assignment.manifest);
    const decoded = manifestSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
    if (
      !decoded.success ||
      decoded.data.version !== 3 ||
      !decoded.data.policy ||
      decoded.data.policy.kind === RepositoryAnalysisPolicyKind.Failed ||
      canonicalExtractionJson(decoded.data.run) !== canonicalExtractionJson(attempt.run) ||
      decoded.data.inventory !== inventory
    )
      return false;
    const { policy, scopes } = decoded.data;
    const entries = await this.deps.source.readInventory(attempt.run, inventory, signal);
    if (
      (entries.find(({ path }) => path === 'narys.toml')?.objectId ?? null) !==
        policy.configurationBlob ||
      (entries.find(({ path }) => path === '.narysignore')?.objectId ?? null) !== policy.ignoreBlob
    )
      return false;
    const project = scopes.find(
      (item) =>
        item.id.startsWith('typescript:') &&
        this.scopeId(item.id) === (attempt.investigation?.projectScopeId ?? attempt.scopeId),
    );
    if (
      !project?.config ||
      !project.index ||
      !project.sourcePaths?.length ||
      dirname(project.config) !== request.scope.root
    )
      return false;
    if (
      attempt.investigation &&
      (this.investigationId(
        attempt.run.runId,
        attempt.assignment.manifest,
        attempt.investigation.projectScopeId,
        attempt.investigation.ordinal,
        attempt.investigation.followUp?.key,
      ) !== attempt.scopeId ||
        this.coverageSeeds(attempt.investigation)?.some(
          ({ path }) => !request.scope.allowedPaths.includes(path),
        ) ||
        (attempt.investigation.followUp !== undefined &&
          (attempt.investigation.ownedPaths.length !== 0 ||
            attempt.investigation.nextSourceOffset !== attempt.investigation.sourceOffset ||
            canonicalExtractionJson(attempt.investigation.followUp.paths.toSorted()) !==
              canonicalExtractionJson(request.scope.allowedPaths.toSorted()))) ||
        canonicalExtractionJson(request.scope.seedIds) !==
          canonicalExtractionJson(this.coverageSeeds(attempt.investigation)?.map(({ id }) => id)))
    )
      return false;
    let extraOwned: readonly string[] = [];
    if (attempt.investigation) {
      const currentPolicy = await RepositoryAnalysisPolicy.read({
        entries,
        run: attempt.run,
        inventory,
        signal,
        readFile: this.deps.source.readFile.bind(this.deps.source),
      });
      if (
        currentPolicy.kind === RepositoryAnalysisPolicyKind.Failed ||
        currentPolicy.kind !== policy.kind ||
        request.scope.allowedPaths.some(currentPolicy.ignores)
      )
        return false;
      extraOwned = this.ownedSourcePaths(
        project,
        scopes,
        this.candidatePaths(entries, currentPolicy.ignores, single),
        single,
      );
    }
    const packagePath =
      request.scope.root === '.' ? 'package.json' : `${request.scope.root}/package.json`;
    const configured = policy.kind === RepositoryAnalysisPolicyKind.Configured;
    const paths = new Set(
      single
        ? extraOwned
        : [
            project.config,
            packagePath,
            ...extraOwned,
            ...(configured || attempt.investigation
              ? project.sourcePaths
              : scopes.flatMap((item) => item.sourcePaths ?? [])),
          ],
    );
    const tracked = new Map(
      entries
        .filter((entry) => entry.mode === '100644' || entry.mode === '100755')
        .map((entry) => [GitTreePath.toText(entry.path), entry]),
    );
    const scoped = scopedInventorySchema.safeParse(
      JSON.parse(
        new TextDecoder().decode(
          await this.deps.artifacts.read(request.inventory.digest as ArtifactDigest),
        ),
      ),
    );
    const allowed = new Set(request.scope.allowedPaths);
    if (
      (single &&
        (paths.size !== allowed.size || !attempt.investigation || !attempt.sourceBundle)) ||
      !scoped.success ||
      scoped.data.commit !== request.source.revision ||
      scoped.data.sourceInventory !== inventory ||
      scoped.data.entries.length !== allowed.size ||
      canonicalExtractionJson(scoped.data.ranges) !==
        canonicalExtractionJson(attempt.investigation?.ranges) ||
      (scoped.data.ranges &&
        (new Set(scoped.data.ranges.map(({ path }) => path)).size !== scoped.data.ranges.length ||
          scoped.data.ranges.some(
            ({ path, startByte, endByte }) => !allowed.has(path) || startByte >= endByte,
          ))) ||
      new Set(scoped.data.entries.map(({ path }) => path)).size !== allowed.size ||
      scoped.data.entries.some((entry) => {
        const path = GitTreePath.toText(entry.path);
        const original = tracked.get(path);
        return (
          path === undefined ||
          !allowed.has(path) ||
          original?.objectId !== entry.objectId ||
          original.mode !== entry.mode
        );
      })
    )
      return false;
    return request.scope.allowedPaths.every(
      (path) =>
        safePath(path) &&
        paths.has(path) &&
        tracked.has(path) &&
        (!configured || path.startsWith(`${request.scope.root}/`)),
    );
  }

  /** Exposes only compiler-resolved imports whose endpoints are in the bounded request. */
  async compilerImports(request: ExtractionRequest): Promise<readonly ScopedCompilerImport[]> {
    const allowed = new Set(request.scope.allowedPaths);
    const [index] = request.indexes;
    const project = index?.path === projectIndexPath(index?.digest ?? '');
    if (request.indexes.length !== 1 || !index || (index.path !== scopedIndexPath && !project))
      throw new Error('Unscoped extraction index.');
    const bytes = await this.deps.artifacts.read(index.digest as ArtifactDigest);
    const scoped = scopedIndexSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
    if (
      scoped.commit !== request.source.revision ||
      (!project &&
        ((scoped.seeds?.length ?? 0) > investigationFileLimit + 19 ||
          (scoped.onboardingCandidates?.length ?? 0) > 16)) ||
      Object.entries(scoped.scipTargets ?? {}).some(
        ([path, targets]) => !allowed.has(path) || targets.some((target) => !allowed.has(target)),
      ) ||
      scoped.links.some(({ from, to }) => !allowed.has(from) || !allowed.has(to)) ||
      scoped.onboardingCandidates?.some(({ evidence, presentationEvidence }) =>
        [...evidence, ...(presentationEvidence ?? [])].some(({ path }) => !allowed.has(path)),
      ) ||
      (request.scope.seedIds !== undefined &&
        canonicalExtractionJson(scoped.seeds?.map(({ id }) => id)) !==
          canonicalExtractionJson(request.scope.seedIds)) ||
      scoped.seeds?.some(
        ({ id, path, anchor }) =>
          !allowed.has(path) ||
          (anchor
            ? !id.startsWith(anchor.kind + '-') ||
              !/^[a-f0-9]{24}$/.test(id.slice(anchor.kind.length + 1)) ||
              anchor.startByte >= anchor.endByte
            : id !== `seed-${extractionDigest(path).slice(0, 24)}`),
      ) ||
      scoped.callCandidates?.some(({ invocation, reference, declaration }) =>
        [invocation, reference, declaration].some(({ path }) => !allowed.has(path)),
      )
    )
      throw new Error('Import index contains evidence outside this task.');
    return scoped.links;
  }

  /** Finds reachable first-party declaration paths for a single checked invocation. */
  async joinTargets(
    indexed: IndexedRevision,
    record: CrossProjectRecord,
  ): Promise<readonly string[]> {
    if (!indexed.index) return [];
    const data = await this.manifest(indexed, indexed.index);
    const invocation = record.evidence.find((evidence) => evidence.kind === 'invocation');
    const owner = record.attempt.investigation?.projectScopeId;
    const project = data.scopes.find(({ id }) => this.scopeId(id) === owner);
    if (!invocation || !project?.imports) return [];
    const starts = project.imports
      .filter(({ from }) => from === invocation.call.path)
      .map(({ to }) => to);
    const links = Map.groupBy(
      data.scopes
        .flatMap((item) => item.imports ?? [])
        .filter(({ from }) => from !== invocation.call.path),
      ({ from }) => from,
    );
    const reached = new Set(starts);
    for (const path of reached) {
      for (const { to } of links.get(path) ?? []) if (to !== invocation.call.path) reached.add(to);
    }
    return [...reached].sort();
  }

  /** Joins local evidence under the checked compiler link without expanding either hosted assignment. */
  async joinCrossProjectCalls(
    indexed: IndexedRevision,
    records: readonly CrossProjectRecord[],
    signal = new AbortController().signal,
  ): Promise<JoinedProjectCalls> {
    if (
      !indexed.index ||
      new Set(records.map(({ attempt }) => attempt.investigation?.projectScopeId)).size < 2
    )
      return { map: null, resolvedBindings: [] };
    const manifest = await this.manifest(indexed, indexed.index);
    if (manifest.version !== 3 || manifest.policy?.kind === RepositoryAnalysisPolicyKind.Failed)
      return { map: null, resolvedBindings: [] };
    const projects = new Map(manifest.scopes.map((item) => [this.scopeId(item.id), item]));
    const sides: LocalProjectEvidence[] = [];
    const seen = new Set<string>();
    for (const { attempt, evidence } of records) {
      const owner = attempt.investigation?.projectScopeId;
      const project = owner && projects.get(owner);
      if (
        !owner ||
        !project ||
        !project.config ||
        !project.index ||
        !attempt.sourceBundle ||
        attempt.mode !== 'extract' ||
        attempt.assignment?.manifest !== indexed.index ||
        canonicalExtractionJson(attempt.run) !== canonicalExtractionJson(indexed.run) ||
        seen.has(attempt.request)
      )
        continue;
      seen.add(attempt.request);
      const request = await this.request(attempt);
      if (
        request.source.snapshotDigest !== indexed.inventory ||
        request.registryDigest !== indexed.registry ||
        dirname(project.config) !== request.scope.root
      )
        continue;
      const stored = stagedSourceSchema.parse(
        JSON.parse(Buffer.from(await this.deps.artifacts.read(attempt.sourceBundle)).toString()),
      );
      if (stored.request !== attempt.request) continue;
      const sources = new Map<string, string>();
      const byteOffsets = new Map<string, number>();
      const sourcePaths = new Set(project.sourcePaths);
      const allowed = new Set(request.scope.allowedPaths);
      let total = 0;
      for (const [path, encoded] of Object.entries(stored.files)) {
        if (!allowed.has(path) || !sourcePaths.has(path)) continue;
        const bytes = Buffer.from(encoded, 'base64');
        const range = attempt.investigation?.ranges?.find((item) => item.path === path);
        if (range) {
          const pinned = await this.sourceWindow(request, attempt, range, signal);
          if (!pinned?.triviaPrefix || pinned.hasMore || !bytes.equals(pinned.bytes)) continue;
          byteOffsets.set(path, range.startByte);
        }
        total += bytes.length;
        sources.set(path, bytes.toString('utf8'));
      }
      if (sources.size > investigationFileLimit || total > investigationByteLimit) continue;
      const owns = new Set(this.investigationSeeds(attempt.investigation));
      const check = (span: AssignedSourceSpan): boolean => {
        const { path } = span;
        const encoded = stored.files[path];
        if (
          !encoded ||
          !sources.has(path) ||
          !owns.has(path) ||
          !allowed.has(path) ||
          !sourcePaths.has(path) ||
          span.revision !== indexed.run.source.commit ||
          span.workspaceId !== indexed.run.workspaceId
        )
          return false;
        const bytes = Buffer.from(encoded, 'base64');
        const base = byteOffsets.get(path) ?? 0;
        const start = span.startByte - base;
        const end = span.endByte - base;
        if (
          start < 0 ||
          end > bytes.length ||
          end <= start ||
          bytes.subarray(start, end).toString('utf8') !== span.excerpt
        )
          return false;
        return true;
      };
      const verified = evidence.filter((entry) =>
        entry.kind === 'declaration'
          ? check(entry.declaration)
          : entry.call.path === entry.reference.path && check(entry.call) && check(entry.reference),
      );
      if (verified.length)
        sides.push({
          scope: owner,
          label: project.config,
          imports: project.imports?.filter(({ from }) => sources.has(from)) ?? [],
          sources,
          byteOffsets,
          evidence: verified,
        });
    }
    return crossProjectCallMap(indexed.run, sides);
  }

  /** Rechecks original authorized bytes and coordinates for a staged source slice. */
  async sourceWindow(
    request: ExtractionRequest,
    attempt: TaskAttempt,
    range: AssignedSourceRange,
    signal: AbortSignal,
  ): Promise<PinnedSourceWindow | undefined> {
    if (!this.permittedSource(request, attempt, range.path)) return undefined;
    const read = this.deps.source.readFileWindow?.bind(this.deps.source);
    if (read) {
      const window = await read({
        run: attempt.run,
        inventory: request.source.snapshotDigest as ArtifactDigest,
        path: { kind: 'text', value: range.path },
        signal,
        startByte: range.startByte,
        maximumBytes: range.endByte - range.startByte,
      });
      return window?.endByte === range.endByte && window.fileSha256 === range.fileSha256
        ? window
        : undefined;
    }
    const file = await this.source(request, attempt, range.path, signal);
    if (!file || file.length < range.endByte || extractionDigest(file) !== range.fileSha256)
      return undefined;
    const prefix = Buffer.from(file.subarray(0, range.startByte)).toString('utf8');
    return {
      bytes: file.subarray(range.startByte, range.endByte),
      endByte: range.endByte,
      fileSha256: range.fileSha256,
      hasMore: range.endByte < file.length,
      startLine: prefix.split('\n').length,
      triviaPrefix: /^(?:[ \t\r\n]|\/\/[^\n]*\n)*$/.test(prefix),
    };
  }

  /** Reads a trusted pinned blob only when the request allows its exact path. */
  async source(
    request: ExtractionRequest,
    attempt: TaskAttempt,
    path: string,
    signal: AbortSignal,
  ): Promise<Uint8Array | undefined> {
    if (!this.permittedSource(request, attempt, path)) return undefined;
    return this.deps.source.readFile({
      run: attempt.run,
      inventory: request.source.snapshotDigest as ArtifactDigest,
      path: { kind: 'text', value: path },
      signal,
    });
  }

  private permittedSource(request: ExtractionRequest, attempt: TaskAttempt, path: string): boolean {
    return (
      safePath(path) &&
      request.scope.allowedPaths.includes(path) &&
      request.source.revision === attempt.run.source.commit &&
      request.source.repositoryId === attempt.run.source.sourceCodeRepository.id
    );
  }

  /** Applies a schema from the worker-owned release to a decoded artifact. */
  valid(name: 'task-request' | 'selection' | 'semantic-fragment', value: unknown): boolean {
    return this.schema.getSchema(name)?.(value) === true;
  }
}
