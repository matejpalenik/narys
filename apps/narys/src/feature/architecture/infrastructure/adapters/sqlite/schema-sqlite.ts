import { randomUUID } from 'node:crypto';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type {
  ExtractionScope,
  MappingDiscoveryCursor,
  AssignedSourceRange,
  CrossProjectRecord,
  InvestigationFollowUp,
  ResolvedBinding,
  ManagedDispatchCheckpoint,
} from '../../../application/extraction-ports';
import type { ArtifactDigest } from '../../../application/repository-analysis';
import type { RecordedIntegrationChecks } from '../../../application/merge-ports';
import type { GitHubSignal, TrackedIntegration } from '../../../domain/integration';
import type { MergeComparisonView } from '../../../view-contract';
import {
  OnboardingMode,
  type AnalysisPhase,
  type AnalysisScopeStatus,
  type ProjectIndexCoverage,
  type TrackedRepositoryEntry,
} from '../../../domain/repository-analysis';
import type {
  ArchitectureElement,
  ArchitectureRelationship,
  ArchitectureScope,
  Observation,
  StartingMap,
} from '../../../domain/observations';
import type { MappingCompositionCheckpoint } from '../../../application/mapping-composition';

/** One configured repository area and the current complete map revision. */
export const architectureWorkspace = sqliteTable('architecture_workspace', {
  id: text('id').primaryKey(),
  repositoryId: text('repository_id').notNull(),
  repositoryOwner: text('repository_owner').notNull(),
  repositoryName: text('repository_name').notNull(),
  repositoryUrl: text('repository_url').notNull(),
  selectedPath: text('selected_path').notNull(),
  trackedBranch: text('tracked_branch'),
  initialRevision: text('initial_revision').notNull(),
  currentRevision: text('current_revision'),
  configuredBy: text('configured_by').notNull(),
  version: integer('version').notNull().default(1),
  createdAt: integer('created_at').notNull(),
});

/** Durable, retryable first-map analysis work with an expiring worker lease. */
export const analysisJob = sqliteTable(
  'analysis_job',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => architectureWorkspace.id, { onDelete: 'cascade' }),
    repositoryId: text('repository_id').notNull(),
    path: text('path').notNull(),
    revision: text('revision').notNull(),
    status: text('status', { enum: ['queued', 'running', 'retry', 'complete'] })
      .notNull()
      .default('queued'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: integer('next_attempt_at').notNull(),
    leaseToken: text('lease_token'),
    leaseExpiresAt: integer('lease_expires_at'),
    lastFailure: text('last_failure'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('analysis_job_workspace_unique').on(table.workspaceId),
    index('analysis_job_due_idx').on(table.status, table.nextAttemptAt, table.leaseExpiresAt),
  ],
);

/** One durable onboarding run for the accepted workspace and revision. */
export const repositoryAnalysisRun = sqliteTable(
  'repository_analysis_run',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    workspaceId: text('workspace_id')
      .notNull()
      .unique()
      .references(() => architectureWorkspace.id, { onDelete: 'cascade' }),
    commit: text('commit').notNull(),
    onboardingMode: text('onboarding_mode')
      .$type<OnboardingMode>()
      .notNull()
      .default(OnboardingMode.Batched),
    status: text('status').$type<AnalysisScopeStatus>().notNull(),
    phase: text('phase').$type<AnalysisPhase>().notNull(),
    nextAttemptAt: integer('next_attempt_at').notNull(),
    leaseToken: text('lease_token'),
    leaseExpiresAt: integer('lease_expires_at'),
    inventoryDigest: text('inventory_digest').$type<ArtifactDigest>(),
    indexDigest: text('index_digest').$type<ArtifactDigest>(),
    coverage: text('coverage', { mode: 'json' }).$type<readonly ProjectIndexCoverage[]>(),
  },
  (table) => [
    index('repository_analysis_due_idx').on(
      table.status,
      table.nextAttemptAt,
      table.leaseExpiresAt,
    ),
  ],
);

/** A file, tree, link, or submodule from an exact tracked Git inventory. */
export const repositoryInventoryEntry = sqliteTable(
  'repository_inventory_entry',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    runId: text('run_id')
      .notNull()
      .references(() => repositoryAnalysisRun.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    parent: text('parent').notNull(),
    mode: text('mode').$type<TrackedRepositoryEntry['mode']>().notNull(),
    objectId: text('object_id').notNull(),
  },
  (table) => [
    uniqueIndex('repository_inventory_path_unique').on(table.runId, table.path),
    index('repository_inventory_parent_idx').on(table.runId, table.parent, table.path),
  ],
);

/** A complete map and all evidence for one immutable repository revision. */
export const architecturePublication = sqliteTable(
  'architecture_publication',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => architectureWorkspace.id, { onDelete: 'cascade' }),
    revision: text('revision').notNull(),
    payload: text('payload', { mode: 'json' }).$type<StartingMap>().notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('architecture_publication_workspace_revision_unique').on(
      table.workspaceId,
      table.revision,
    ),
  ],
);

/** Local workspace grants are checked on every protected request. */
export const workspaceGrant = sqliteTable(
  'workspace_grant',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => architectureWorkspace.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull(),
    role: text('role', { enum: ['viewer', 'maintainer'] }).notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('workspace_grant_workspace_user_unique').on(table.workspaceId, table.userId),
  ],
);

/** Successful upstream access checks are scoped to one session and repository. */
export const repositoryAccessVerification = sqliteTable(
  'repository_access_verification',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    sessionId: text('session_id').notNull(),
    repositoryId: text('repository_id').notNull(),
    verifiedAt: integer('verified_at').notNull(),
  },
  (table) => [
    uniqueIndex('repository_access_session_repository_unique').on(
      table.sessionId,
      table.repositoryId,
    ),
  ],
);

/** Accepted delivery and its scan wake-up. An unread sequence number is outstanding work. */
export const githubDelivery = sqliteTable(
  'github_delivery',
  {
    sequence: integer('sequence').primaryKey({ autoIncrement: true }),
    workspaceId: text('workspace_id').notNull(),
    deliveryId: text('delivery_id').notNull(),
    signal: text('signal', { mode: 'json' }).$type<GitHubSignal>().notNull(),
    recordedAt: integer('recorded_at').notNull(),
  },
  (table) => [
    uniqueIndex('github_delivery_id_unique').on(table.workspaceId, table.deliveryId),
    index('github_delivery_watermark_idx').on(table.workspaceId, table.sequence),
  ],
);

/** A leased scan advances the branch frontier and consumes only the captured delivery watermark. */
export const mergeScan = sqliteTable('merge_scan', {
  workspaceId: text('workspace_id')
    .primaryKey()
    .references(() => architectureWorkspace.id, { onDelete: 'cascade' }),
  frontier: text('frontier').notNull(),
  watermark: integer('watermark').notNull().default(0),
  attributionCursor: text('attribution_cursor'),
  nextScanAt: integer('next_scan_at').notNull(),
  leaseToken: text('lease_token'),
  leaseExpiresAt: integer('lease_expires_at'),
  failure: text('failure'),
});

/** An independently retried first-parent interval and its immutable checked comparison. */
export const mergeIntegration = sqliteTable(
  'merge_integration',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => architectureWorkspace.id, { onDelete: 'cascade' }),
    before: text('before').notNull(),
    after: text('after').notNull(),
    integration: text('integration', { mode: 'json' })
      .$type<
        TrackedIntegration & {
          readonly replaces?: string;
        }
      >()
      .notNull(),
    status: text('status', { enum: ['queued', 'running', 'retry', 'complete'] })
      .notNull()
      .default('queued'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: integer('next_attempt_at').notNull(),
    leaseToken: text('lease_token'),
    leaseExpiresAt: integer('lease_expires_at'),
    failure: text('failure'),
    beforeMap: text('before_map', { mode: 'json' }).$type<StartingMap>(),
    afterMap: text('after_map', { mode: 'json' }).$type<{
      readonly focused: StartingMap;
      readonly area: StartingMap;
      readonly checkedAgainst: string | null;
      readonly needsRecheck?: true;
      readonly recordedChecks?: RecordedIntegrationChecks;
      readonly analyzedAttribution: TrackedIntegration['attribution']['kind'];
    }>(),
    comparison: text('comparison', { mode: 'json' }).$type<MergeComparisonView>(),
    advancesMap: integer('advances_map', { mode: 'boolean' }).notNull().default(false),
    superseded: integer('superseded', { mode: 'boolean' }).notNull().default(false),
  },
  (table) => [
    uniqueIndex('merge_integration_revision_pair_unique').on(
      table.workspaceId,
      table.before,
      table.after,
    ),
    index('merge_integration_due_idx').on(table.workspaceId, table.status, table.nextAttemptAt),
  ],
);

/** Durable first-map progress and the pointer to the visible publication. */
export const repositoryExtraction = sqliteTable('repository_extraction', {
  runId: text('run_id')
    .primaryKey()
    .references(() => repositoryAnalysisRun.id, { onDelete: 'cascade' }),
  registryDigest: text('registry_digest').$type<ArtifactDigest>().notNull(),
  scopes: text('scopes', { mode: 'json' }).$type<readonly ExtractionScope[]>(),
  leaseToken: text('lease_token'),
  leaseExpiresAt: integer('lease_expires_at'),
  nextAttemptAt: integer('next_attempt_at').notNull(),
  completedAt: integer('completed_at'),
  publicationId: text('publication_id'),
  mappingDiscovery: text('mapping_discovery', { mode: 'json' }).$type<{
    readonly cursor: MappingDiscoveryCursor | null;
  }>(),
});

/** Keeps one independently schedulable project checkpoint at the pinned run. */
export const repositoryMappingProject = sqliteTable(
  'repository_mapping_project',
  {
    runId: text('run_id')
      .notNull()
      .references(() => repositoryExtraction.runId, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    status: text('status').$type<AnalysisScopeStatus>().notNull(),
    dueAt: integer('due_at').notNull(),
    checkpoint: text('checkpoint', { mode: 'json' }).$type<ExtractionScope>().notNull(),
  },
  (table) => [
    uniqueIndex('repository_mapping_project_identity').on(table.runId, table.id),
    index('repository_mapping_project_due').on(table.runId, table.status, table.dueAt, table.id),
  ],
);

/** Records an owned primary region and its independent disposition at original coordinates. */
export const repositoryMappingRegion = sqliteTable(
  'repository_mapping_region',
  {
    runId: text('run_id')
      .notNull()
      .references(() => repositoryExtraction.runId, { onDelete: 'cascade' }),
    projectId: text('project_id').notNull(),
    path: text('path').notNull(),
    startByte: integer('start_byte').notNull(),
    endByte: integer('end_byte').notNull(),
    range: text('range', { mode: 'json' }).$type<AssignedSourceRange>(),
    disposition: text('disposition', { enum: ['pending', 'checked', 'gap'] }).notNull(),
    reason: text('reason'),
  },
  (table) => [
    uniqueIndex('repository_mapping_region_identity').on(
      table.runId,
      table.path,
      table.startByte,
      table.endByte,
    ),
    index('repository_mapping_region_disposition').on(
      table.runId,
      table.disposition,
      table.projectId,
    ),
  ],
);

/** Supporting work has a durable deduplication key and a bounded project queue. */
export const repositoryMappingWork = sqliteTable(
  'repository_mapping_work',
  {
    runId: text('run_id')
      .notNull()
      .references(() => repositoryExtraction.runId, { onDelete: 'cascade' }),
    projectId: text('project_id').notNull(),
    key: text('key').notNull(),
    target: text('target'),
    ordinal: integer('ordinal').notNull(),
    pending: integer('pending', { mode: 'boolean' }).notNull(),
    followUp: text('follow_up', { mode: 'json' }).$type<InvestigationFollowUp>().notNull(),
  },
  (table) => [
    uniqueIndex('repository_mapping_work_identity').on(table.runId, table.projectId, table.key),
    index('repository_mapping_work_ready').on(
      table.runId,
      table.projectId,
      table.pending,
      table.ordinal,
      table.key,
    ),
    index('repository_mapping_work_target').on(
      table.runId,
      table.projectId,
      table.target,
      table.pending,
      table.ordinal,
    ),
  ],
);

/** Lets the job look up the first still-active gap without reloading earlier receipts. */
export const repositoryMappingGap = sqliteTable(
  'repository_mapping_gap',
  {
    runId: text('run_id')
      .notNull()
      .references(() => repositoryExtraction.runId, { onDelete: 'cascade' }),
    projectId: text('project_id').notNull(),
    groupId: text('group_id').notNull(),
    ordinal: integer('ordinal').notNull(),
    reason: text('reason').notNull(),
  },
  (table) => [
    uniqueIndex('repository_mapping_gap_identity').on(table.runId, table.projectId, table.groupId),
    index('repository_mapping_gap_first').on(table.runId, table.projectId, table.ordinal),
  ],
);

/** Unpublished canonical facts are addressed by their checked identity. */
export const repositoryMappingFact = sqliteTable(
  'repository_mapping_fact',
  {
    runId: text('run_id')
      .notNull()
      .references(() => repositoryExtraction.runId, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['scope', 'element', 'edge', 'claim'] }).notNull(),
    id: text('id').notNull(),
    scopeId: text('scope_id').notNull(),
    opens: text('opens'),
    binding: text('binding', { mode: 'json' }).$type<ResolvedBinding>(),
    payload: text('payload', { mode: 'json' })
      .$type<ArchitectureScope | ArchitectureElement | ArchitectureRelationship | Observation>()
      .notNull(),
  },
  (table) => [
    uniqueIndex('repository_mapping_fact_identity').on(table.runId, table.kind, table.id),
    index('repository_mapping_fact_scope').on(table.runId, table.scopeId, table.kind, table.id),
    index('repository_mapping_fact_expansion').on(table.runId, table.kind, table.opens, table.id),
  ],
);

/** Verified assignment endpoints are keyed separately for bounded cross-project joins. */
export const repositoryMappingEndpoint = sqliteTable(
  'repository_mapping_endpoint',
  {
    runId: text('run_id')
      .notNull()
      .references(() => repositoryExtraction.runId, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    kind: text('kind', { enum: ['invocation', 'declaration'] }).notNull(),
    path: text('path').notNull(),
    record: text('record', { mode: 'json' }).$type<CrossProjectRecord>().notNull(),
  },
  (table) => [
    uniqueIndex('repository_mapping_endpoint_identity').on(table.runId, table.kind, table.id),
    index('repository_mapping_endpoint_path').on(table.runId, table.kind, table.path, table.id),
  ],
);

/** Owns the recovery cursor for the private graph and its immutable seal. */
export const repositoryMappingComposition = sqliteTable('repository_mapping_composition', {
  runId: text('run_id')
    .primaryKey()
    .references(() => repositoryExtraction.runId, { onDelete: 'cascade' }),
  checkpoint: text('checkpoint', { mode: 'json' }).$type<MappingCompositionCheckpoint>().notNull(),
});

/** Dispatch intent and upload acknowledgments are durable before the next external action. */
export const repositoryMappingAttempt = sqliteTable(
  'repository_mapping_attempt',
  {
    id: text('id').primaryKey(),
    runId: text('run_id')
      .notNull()
      .references(() => repositoryExtraction.runId, { onDelete: 'cascade' }),
    request: text('request').$type<ArtifactDigest>().notNull(),
    checkpoint: text('checkpoint', { mode: 'json' }).$type<ManagedDispatchCheckpoint>().notNull(),
  },
  (table) => [index('repository_mapping_attempt_run').on(table.runId)],
);

/** Shares a provider retry decision across workers targeting the same configured destination. */
export const repositoryMappingProviderBlock = sqliteTable('repository_mapping_provider_block', {
  destination: text('destination').primaryKey(),
  retryAt: integer('retry_at').notNull(),
});

/** Durable terminal receipts for the bounded investigations of one scheduled project. */
export const repositoryExtractionInvestigation = sqliteTable(
  'repository_extraction_investigation',
  {
    id: text('id').primaryKey(),
    runId: text('run_id')
      .notNull()
      .references(() => repositoryExtraction.runId, { onDelete: 'cascade' }),
    projectScopeId: text('project_scope_id').notNull(),
    ordinal: integer('ordinal').notNull(),
    outcome: text('outcome', { mode: 'json' }).$type<ExtractionScope>().notNull(),
  },
  (table) => [
    uniqueIndex('repository_extraction_investigation_ordinal').on(
      table.runId,
      table.projectScopeId,
      table.ordinal,
    ),
  ],
);

/** Indexes the exact Files members of a protected coverage group. */
export const repositoryCoverageEntry = sqliteTable(
  'repository_coverage_entry',
  {
    runId: text('run_id')
      .notNull()
      .references(() => repositoryAnalysisRun.id, { onDelete: 'cascade' }),
    groupId: text('group_id').notNull(),
    path: text('path').notNull(),
  },
  (table) => [
    uniqueIndex('repository_coverage_entry_group').on(table.runId, table.groupId, table.path),
  ],
);

/** A generation and its coverage remain addressable by ID even at an identical source revision. */
export const repositoryMapPublication = sqliteTable(
  'repository_map_publication',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    runId: text('run_id')
      .notNull()
      .references(() => repositoryAnalysisRun.id, { onDelete: 'cascade' }),
    commit: text('commit').notNull(),
    graphDigest: text('graph_digest').$type<ArtifactDigest>().notNull(),
    coverageDigest: text('coverage_digest').$type<ArtifactDigest>().notNull(),
    payload: text('payload', { mode: 'json' }).$type<StartingMap>().notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('repository_map_publication_run_idx').on(table.runId)],
);

/** Child pages are visible only through the publication for this sealed graph. */
export const repositoryMapStage = sqliteTable('repository_map_stage', {
  runId: text('run_id')
    .primaryKey()
    .references(() => repositoryAnalysisRun.id, { onDelete: 'cascade' }),
  graph: text('graph_digest').$type<ArtifactDigest>().notNull(),
  coverage: text('coverage_digest').$type<ArtifactDigest>().notNull(),
  registry: text('registry_digest').$type<ArtifactDigest>().notNull(),
  workspaceVersion: integer('workspace_version').notNull(),
  offset: integer('row_offset').notNull(),
  sealed: integer('sealed', { mode: 'boolean' }).notNull(),
  descriptor: text('descriptor', { mode: 'json' }).$type<StartingMap>().notNull(),
});

/** Child pages are visible only through the publication for this sealed graph. */
export const repositoryMapPage = sqliteTable(
  'repository_map_page',
  {
    runId: text('run_id')
      .notNull()
      .references(() => repositoryAnalysisRun.id, { onDelete: 'cascade' }),
    graph: text('graph_digest').$type<ArtifactDigest>().notNull(),
    scopeId: text('scope_id').notNull(),
    cursor: text('cursor').notNull(),
    nextCursor: text('next_cursor'),
    payload: text('payload', { mode: 'json' }).$type<StartingMap>().notNull(),
  },
  (table) => [
    uniqueIndex('repository_map_page_scope').on(
      table.runId,
      table.graph,
      table.scopeId,
      table.cursor,
    ),
  ],
);

/** Looks up one canonical claim without scanning all the pages in its scope. */
export const repositoryMapClaim = sqliteTable(
  'repository_map_claim',
  {
    runId: text('run_id')
      .notNull()
      .references(() => repositoryAnalysisRun.id, { onDelete: 'cascade' }),
    graph: text('graph_digest').$type<ArtifactDigest>().notNull(),
    scopeId: text('scope_id').notNull(),
    claimId: text('claim_id').notNull(),
    observation: text('observation', { mode: 'json' }).$type<Observation>().notNull(),
  },
  (table) => [
    uniqueIndex('repository_map_claim_identity').on(
      table.runId,
      table.graph,
      table.scopeId,
      table.claimId,
    ),
  ],
);
