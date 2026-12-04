import { createHash } from 'node:crypto';
import {
  extractionOutputPath,
  ManagedAttemptFailed,
  ManagedDestinationBlocked,
  ManagedServiceUnavailable,
} from './extraction-ports';
import type {
  ExtractionArtifacts,
  ExtractionLease,
  ExtractionPathCoverage,
  ExtractionProtocol,
  ExtractionScope,
  ExtractionStore,
  ManagedExtractionPort,
  ManagedDispatchCheckpoint,
  PreparationCheckpoint,
  TaskAttempt,
  InvestigationFollowUp,
  RequiredClaimEvidence,
  SingleSessionProgress,
} from './extraction-ports';
import {
  AnalysisPhase,
  AnalysisScopeStatus,
  OnboardingMode,
  type ProjectIndexCoverage,
  type TrackedRepositoryEntry,
} from '../domain/repository-analysis';
import { RepositoryMappingBudget } from '../domain/repository-mapping';
import {
  WorkerRunKind,
  type RunDueAnalysis,
  type WorkerRunResult,
  analysisAttemptTimeoutMs,
} from './analysis-worker';

export type {
  AnalysisRunReference,
  ArtifactDigest,
  IndexedRevision,
  PinnedSourceCodeRepository,
} from './repository-analysis-contract';
import type {
  AnalysisRunReference,
  ArtifactDigest,
  IndexedRevision,
} from './repository-analysis-contract';

/** Records the coverage and verified index manifest for a single indexing run. */
export interface RepositoryIndexResult {
  readonly index: ArtifactDigest | null;
  readonly coverage: readonly ProjectIndexCoverage[];
}

/** Fences writes to an active repository analysis attempt. */
export interface RepositoryAnalysisLease {
  readonly run: AnalysisRunReference;
  readonly token: string;
  readonly phase: AnalysisPhase;
}

/** Supplies the exact inventory from Git at the accepted revision. */
export interface PinnedSourceCodeRepositorySource {
  /** Verifies installation access and writes an exact tracked-tree inventory. */
  inventory(run: AnalysisRunReference, signal: AbortSignal): Promise<ArtifactDigest>;
  /** Reads a regular tracked blob using its inventory key or an explicitly identified Unicode path. */
  readFile(input: {
    readonly run: AnalysisRunReference;
    readonly inventory: ArtifactDigest;
    readonly path:
      | { readonly kind: 'inventory'; readonly value: string }
      | { readonly kind: 'text'; readonly value: string };
    readonly signal: AbortSignal;
  }): Promise<Uint8Array | undefined>;
  /** Reads a bounded UTF-8 window and the digest of the original pinned blob. */
  readFileWindow?(input: ReadPinnedSourceWindow): Promise<PinnedSourceWindow | undefined>;
  /** Resolves a verified inventory artifact with the accepted run identity. */
  readInventory(
    run: AnalysisRunReference,
    inventory: ArtifactDigest,
    signal: AbortSignal,
  ): Promise<readonly TrackedRepositoryEntry[]>;
}

/** Extends an authorized pinned read with a byte cursor and one transfer budget. */
export interface ReadPinnedSourceWindow {
  readonly run: AnalysisRunReference;
  readonly inventory: ArtifactDigest;
  readonly path: { readonly kind: 'inventory' | 'text'; readonly value: string };
  readonly signal: AbortSignal;
  readonly startByte: number;
  readonly maximumBytes: number;
}

/** Provides one exact window of a pinned source file and its continuation boundary. */
export interface PinnedSourceWindow {
  readonly bytes: Uint8Array;
  readonly endByte: number;
  readonly fileSha256: string;
  readonly hasMore: boolean;
  /** One-based line number at the start of the returned bytes. */
  readonly startLine?: number;
  /** Omitted prefix contains only whitespace and complete single-line comments. */
  readonly triviaPrefix?: boolean;
}

/** Runs isolated SCIP using the verified inventory for the accepted commit. */
export interface RepositoryProjectIndexer {
  index(
    run: AnalysisRunReference,
    inventory: readonly TrackedRepositoryEntry[],
    signal: AbortSignal,
    inventoryDigest: ArtifactDigest,
  ): Promise<RepositoryIndexResult>;
}

/** Stores durable setup, verified inventory and project coverage under the current lease. */
export interface RepositoryAnalysisStore {
  leaseDue(now: number, workspaceId?: string): RepositoryAnalysisLease | undefined;
  inventoryFor(lease: RepositoryAnalysisLease): ArtifactDigest | undefined;
  saveInventory(
    lease: RepositoryAnalysisLease,
    inventory: readonly TrackedRepositoryEntry[],
    digest: ArtifactDigest,
  ): boolean;
  saveIndex(lease: RepositoryAnalysisLease, result: RepositoryIndexResult): boolean;
  /** Reads the sealed run and binds it to the caller's approved registry snapshot. */
  indexedRevision(run: AnalysisRunReference, registry: ArtifactDigest): IndexedRevision | undefined;

  fail(lease: RepositoryAnalysisLease, retryAt: number, inventoryReady: boolean): void;
}

/** Completes pinned inventory once, then records an outcome for each index scope. */
export class RepositoryAnalysis {
  constructor(
    private readonly deps: {
      readonly store: RepositoryAnalysisStore;
      readonly source: PinnedSourceCodeRepositorySource;
      readonly indexer: RepositoryProjectIndexer;
    },
  ) {}

  /** Resumes incomplete work at the accepted revision without a browser session. */
  async runDueWork(input: RunDueAnalysis): Promise<WorkerRunResult> {
    const lease = this.deps.store.leaseDue(input.now, input.workspaceId);
    if (lease === undefined) return { kind: WorkerRunKind.idle };
    const signal = AbortSignal.any([input.signal, AbortSignal.timeout(analysisAttemptTimeoutMs)]);
    let inventoryReady = lease.phase === AnalysisPhase.Index;
    try {
      const digest = inventoryReady
        ? this.deps.store.inventoryFor(lease)
        : await this.deps.source.inventory(lease.run, signal);
      if (digest === undefined) throw new Error('The sealed inventory is unavailable.');
      const inventory = await this.deps.source.readInventory(lease.run, digest, signal);
      signal.throwIfAborted();
      if (!inventoryReady) {
        inventoryReady = this.deps.store.saveInventory(lease, inventory, digest);
        if (!inventoryReady) return { kind: WorkerRunKind.processed };
      }
      const result = await this.deps.indexer.index(lease.run, inventory, signal, digest);
      signal.throwIfAborted();
      this.deps.store.saveIndex(lease, result);
    } catch {
      this.deps.store.fail(lease, input.now + 60_000, inventoryReady);
    }
    return { kind: WorkerRunKind.processed };
  }
}

/** Matches a complete repository inventory against the recorded Git tree entries. */
export class RepositoryInventory {
  /** Rejects ambiguous or incomplete directory structure before the inventory becomes visible. */
  static verify(entries: readonly TrackedRepositoryEntry[]): void {
    const entriesByPath = new Map(entries.map((entry) => [entry.path, entry]));
    if (entriesByPath.size !== entries.length)
      throw new Error('Duplicate tracked repository path.');
    for (const entry of entries) {
      const parts = entry.path.split('/');
      if (
        parts.some(
          (part) => part.length === 0 || part === '.' || part === '..' || part.includes('\0'),
        ) ||
        !/^[a-f0-9]{40}$/.test(entry.objectId) ||
        (parts.length > 1 && entriesByPath.get(parts.slice(0, -1).join('/'))?.mode !== '040000')
      )
        throw new Error('Invalid tracked repository inventory.');
    }
  }
}

/** Advances the first-map plan while each managed turn runs independently of the worker lease. */
export class RepositoryExtraction {
  constructor(
    private readonly deps: {
      readonly store: ExtractionStore;
      readonly remote: ManagedExtractionPort;
      readonly protocol: ExtractionProtocol;
      readonly artifacts: ExtractionArtifacts;
      readonly registry: ArtifactDigest;
    },
  ) {}

  /** Claims one due revision, advances a scope, and releases the lease between remote polls. */
  async runDueWork(input: RunDueAnalysis): Promise<WorkerRunResult> {
    const lease = this.deps.store.lease(input.now, this.deps.registry, input.workspaceId);
    if (!lease) return { kind: WorkerRunKind.idle };
    const signal = AbortSignal.any([input.signal, AbortSignal.timeout(analysisAttemptTimeoutMs)]);
    try {
      const expectedProfile =
        lease.indexed.run.onboardingMode === OnboardingMode.SingleSession
          ? this.deps.protocol.singleSessionProofProfile
          : undefined;
      if (
        this.deps.protocol.discover &&
        this.deps.store.saveDiscovery &&
        (lease.scopes === null || (lease.mapping && lease.mapping.cursor !== null))
      ) {
        const page = await this.deps.protocol.discover(
          lease.indexed,
          lease.mapping?.cursor ?? { project: 0 },
          signal,
        );
        signal.throwIfAborted();
        this.deps.store.saveDiscovery(lease, page, input.now);
      } else if (lease.scopes === null) {
        const scopes = await this.deps.protocol.plan(lease.indexed, signal).catch(() => {
          input.signal.throwIfAborted();
          return [
            {
              id: 'repository-plan',
              label: 'Repository',
              root: '.',
              index: null,
              deadline: 0,
              phase: AnalysisPhase.Selection,
              status: AnalysisScopeStatus.Failed,
              reason: 'scope-planning-failed',
              attempt: null,
              records: null,
              sessionId: null,
              turnId: null,
            },
          ] satisfies readonly ExtractionScope[];
        });
        if (new Set(scopes.map(({ id }) => id)).size !== scopes.length)
          throw new Error('Duplicate extraction scope in the pinned plan.');
        this.deps.store.save(
          lease,
          scopes.map((scope) => ({ ...scope, policyChecked: true })),
          input.now,
        );
      } else if (
        this.deps.protocol.requiresInvestigationPlan &&
        lease.scopes.some((scope) =>
          this.hasLegacyWork(
            scope,
            !lease.mapping && Boolean(this.deps.protocol.discover),
            expectedProfile,
          ),
        )
      ) {
        this.deps.store.save(
          lease,
          lease.scopes.map((scope) =>
            this.hasLegacyWork(
              scope,
              !lease.mapping && Boolean(this.deps.protocol.discover),
              expectedProfile,
            )
              ? this.failed(scope, 'legacy-plan-requires-restart')
              : scope,
          ),
          Number.MAX_SAFE_INTEGER,
        );
      } else if (
        this.deps.protocol.reconcilePlan &&
        lease.scopes.some((scope) => !scope.policyChecked)
      ) {
        const scopes = await this.deps.protocol.reconcilePlan(lease.indexed, lease.scopes, signal);
        this.deps.store.save(
          lease,
          scopes.map((scope) => ({ ...scope, policyChecked: true })),
          input.now,
        );
      } else {
        const pending = lease.scopes.filter(
          (item) =>
            item.status === AnalysisScopeStatus.Queued ||
            item.status === AnalysisScopeStatus.Running,
        );
        const runnable = this.runnable(pending);
        const scope = runnable.find((item) => this.dueAt(item, input.now) <= input.now);
        if (scope) {
          const outcome = await this.advance(lease, scope, input.now, signal);
          const completedChild =
            scope.investigationProgress &&
            (outcome.attempt?.investigation || outcome.expiredPreparation) &&
            outcome.status !== AnalysisScopeStatus.Running &&
            outcome.status !== AnalysisScopeStatus.Queued;
          const updated = completedChild ? this.finishInvestigation(outcome, input.now) : outcome;
          const next = [...lease.scopes.filter((item) => item.id !== scope.id), updated];
          const nextDue = this.runnable(next).reduce(
            (earliest, item) => Math.min(earliest, this.dueAt(item, input.now)),
            Infinity,
          );
          const nextDueAt = Number.isFinite(nextDue) ? nextDue : input.now;
          if (completedChild) {
            if (!this.deps.store.saveInvestigation)
              throw new Error('Investigation checkpoint storage is unavailable.');
            this.deps.store.saveInvestigation({
              lease,
              scopes: next,
              project: scope,
              outcome,
              nextDueAt,
            });
          } else this.deps.store.save(lease, next, nextDueAt);
        } else if (lease.mapping?.nextDueAt != null) {
          this.deps.store.save(lease, [], lease.mapping.nextDueAt);
        } else if (pending.length > 0) {
          this.deps.store.save(
            lease,
            lease.scopes,
            runnable.reduce(
              (earliest, item) => Math.min(earliest, this.dueAt(item, input.now)),
              Infinity,
            ),
          );
        } else if (
          lease.mapping &&
          this.deps.store.composePage &&
          this.deps.protocol.readFragment
        ) {
          await this.deps.store.composePage(lease, this.deps.protocol, input.now, signal);
        } else {
          const previous = this.deps.store.pendingProjection?.(lease);
          if (previous && this.deps.protocol.restoreComposed) {
            const map = await this.deps.protocol.restoreComposed(previous.graph);
            signal.throwIfAborted();
            this.stageOrPublish(
              lease,
              lease.scopes,
              map,
              previous.graph,
              previous.coverage,
              input.now,
            );
            return { kind: WorkerRunKind.processed };
          }
          const projectOutcomes = lease.scopes;
          const investigations = this.deps.store.investigationOutcomes?.(lease) ?? [];
          function* outcomes(): Iterable<ExtractionScope> {
            yield* projectOutcomes;
            for (const outcome of investigations) {
              signal.throwIfAborted();
              yield outcome;
            }
          }
          const { map, resolvedBindings } = await this.deps.protocol.compose(
            lease.indexed,
            outcomes(),
          );
          if (resolvedBindings.length > 0) {
            if (!this.deps.store.reconcileComposedCoverage)
              throw new Error('Composed coverage storage is unavailable.');
            if (
              this.deps.store.reconcileComposedCoverage({ lease, resolvedBindings }) !== 'unchanged'
            )
              return { kind: WorkerRunKind.processed };
          }
          const graph = await this.deps.artifacts.write(
            new TextEncoder().encode(JSON.stringify(map)),
          );
          const coverage = await this.deps.artifacts.write(
            new TextEncoder().encode(JSON.stringify(lease.scopes)),
          );
          signal.throwIfAborted();
          this.stageOrPublish(lease, lease.scopes, map, graph, coverage, input.now);
        }
      }
    } catch (error) {
      this.deps.store.save(lease, lease.scopes, input.now + 5_000);
      if (input.signal.aborted) input.signal.throwIfAborted();
      if (lease.scopes === null) throw error;
    }
    input.signal.throwIfAborted();
    return { kind: WorkerRunKind.processed };
  }

  private stageOrPublish(
    ...[lease, scopes, map, graph, coverage, now]: [
      ...Parameters<ExtractionStore['publish']>,
      number,
    ]
  ): void {
    const projection = map?.projectionRoot
      ? this.deps.store.stageProjection({ lease, map, graph, coverage })
      : 'ready';
    if (projection === 'ready') this.deps.store.publish(lease, scopes, map, graph, coverage);
    else this.deps.store.save(lease, scopes, now);
  }

  private runnable(scopes: readonly ExtractionScope[]): readonly ExtractionScope[] {
    const hasCapacity =
      scopes.filter(({ status }) => status === AnalysisScopeStatus.Running).length < 64;
    return scopes.filter(
      ({ status }) =>
        status === AnalysisScopeStatus.Running ||
        (hasCapacity && status === AnalysisScopeStatus.Queued),
    );
  }

  private hasLegacyWork(
    scope: ExtractionScope,
    legacyScheduling: boolean,
    expectedProfile?: ArtifactDigest,
  ): boolean {
    if (scope.reason === 'legacy-plan-requires-restart') return true;
    return (
      (legacyScheduling ||
        (expectedProfile !== undefined &&
          (scope.singleSessionProgress?.proofProfile !== expectedProfile ||
            (scope.attempt !== null && scope.attempt.proofProfile !== expectedProfile))) ||
        !scope.investigationProgress ||
        (this.deps.protocol.requiresBatchedPlan === true &&
          scope.investigationProgress.version !== 3) ||
        (this.deps.protocol.requiresPagedPlan === true &&
          scope.investigationProgress.version === undefined) ||
        (this.deps.protocol.requiresSealedPreparation === true &&
          !scope.investigationProgress.plan)) &&
      (scope.status === AnalysisScopeStatus.Running ||
        scope.status === AnalysisScopeStatus.Queued ||
        (scope.status === AnalysisScopeStatus.Checked && scope.index !== null) ||
        scope.attempt !== null ||
        scope.sessionId !== null ||
        scope.turnId !== null ||
        scope.records !== null)
    );
  }

  private dueAt(scope: ExtractionScope, now: number): number {
    return Math.min(scope.retryAt ?? now, scope.deadline || Infinity);
  }

  private async advance(
    lease: ExtractionLease,
    scope: ExtractionScope,
    now: number,
    signal: AbortSignal,
  ): Promise<ExtractionScope> {
    if (scope.status === AnalysisScopeStatus.Running && scope.deadline === 0)
      scope = { ...scope, deadline: now + 900_000, retryAt: 0 };
    let staging = scope.staging ?? null;
    let checkpoint = scope.investigationProgress?.preparation;
    try {
      const result = await this.advanceAttempt(
        lease,
        scope,
        now,
        signal,
        (checkpoint) => {
          staging = checkpoint;
        },
        (read) => {
          if (!this.deps.store.savePreparation?.({ lease, project: scope, checkpoint: read }))
            throw new Error('Source preparation lease changed.');
          checkpoint = read;
        },
      );
      const waiting = result === scope && staging === (scope.staging ?? null);
      const progressMade =
        (staging?.uploadedPaths.length ?? 0) > (scope.staging?.uploadedPaths.length ?? 0);
      return {
        ...result,
        ...(progressMade && !result.turnId && { deadline: now + 900_000 }),
        ...(result.reason === 'managed-destination-waiting' && { reason: null }),
        ...(result.investigationProgress && {
          investigationProgress: {
            ...result.investigationProgress,
            preparation: result.attempt || result.expiredPreparation ? undefined : checkpoint,
          },
        }),
        staging: result.sessionId === scope.sessionId ? staging : null,
        retryAt: waiting ? now + 2_500 : (result.retryAt ?? now),
        transportFailures: 0,
      };
    } catch (error) {
      if (scope.investigationProgress && checkpoint)
        scope = {
          ...scope,
          investigationProgress: { ...scope.investigationProgress, preparation: checkpoint },
        };
      if (error instanceof ManagedAttemptFailed) {
        if (error.reasonCode === 'managed-usage-blocked')
          this.deps.store.blockProvider?.(lease, now + 300_000);
        return this.recoverAttempt({ ...scope, staging }, error.reasonCode, error.retryable, now);
      }
      if (!(error instanceof ManagedServiceUnavailable))
        return { ...scope, staging, retryAt: now + 5_000 };
      const failures = (scope.transportFailures ?? 0) + 1;
      const backoff = Math.min(300_000, 5_000 * 2 ** Math.min(failures - 1, 6));
      return {
        ...scope,
        staging,
        deadline: 0,
        ...(error instanceof ManagedDestinationBlocked && {
          reason: 'managed-destination-waiting',
        }),
        transportFailures: failures,
        retryAt: now + Math.max(backoff, error.retryDelayMs),
      };
    }
  }

  private async advanceAttempt(
    lease: ExtractionLease,
    scope: ExtractionScope,
    now: number,
    signal: AbortSignal,
    rememberStaging: NonNullable<Parameters<ManagedExtractionPort['start']>[0]['rememberStaging']>,
    beforeSourceRead: (checkpoint: PreparationCheckpoint) => void,
  ): Promise<ExtractionScope> {
    const { indexed } = lease;
    const { attempt, sessionId, turnId } = scope;
    if (scope.deadline !== 0 && now >= scope.deadline) {
      if (attempt) {
        const assignment = attempt.investigation;
        const paths = assignment?.seeds
          ? [...new Set(assignment.seeds.map(({ path }) => path))]
          : assignment?.followUp
            ? [assignment.followUp.seed]
            : assignment?.ownedPaths;
        return {
          ...this.failed(scope, 'scope-deadline'),
          phase: AnalysisPhase.Extraction,
          ...(assignment?.seeds && {
            dispositions: assignment.seeds.map(({ id }) => ({
              seedId: id,
              kind: 'gap',
              reason: 'scope-deadline',
            })),
          }),
          ...(paths && {
            pathCoverage: paths.map((path) => ({
              path,
              phase: AnalysisPhase.Extraction,
              status: AnalysisScopeStatus.Unexamined,
              reason: 'scope-deadline',
            })),
          }),
        };
      }
      const expiredPreparation = await this.deps.protocol.expirePreparation?.(indexed, scope);
      if (!expiredPreparation && scope.investigationProgress)
        return this.failed(scope, 'legacy-plan-requires-restart');
      return this.failed({ ...scope, expiredPreparation }, 'scope-deadline');
    }
    if (scope.status === AnalysisScopeStatus.Queued) {
      return {
        ...scope,
        status: AnalysisScopeStatus.Running,
        phase: AnalysisPhase.Selection,
        deadline: now + 900_000,
      };
    }
    if (!attempt) {
      const prepared = await this.deps.protocol.prepare(
        indexed,
        scope,
        scope.selectionOutcome?.artifact ?? null,
        signal,
        beforeSourceRead,
        this.deps.store.singleSessionWork?.(lease, scope),
      );
      if (
        prepared.investigation &&
        prepared.investigation.ownedPaths.length === 0 &&
        (!prepared.investigation.followUp || prepared.investigation.gaps.length > 0)
      ) {
        return {
          ...scope,
          attempt: prepared,
          status: AnalysisScopeStatus.Unexamined,
          reason: prepared.investigation.gaps[0]?.reason ?? 'empty-investigation',
        };
      }
      return {
        ...scope,
        attempt: prepared,
        ...(prepared.projectSessionKey && { projectSessionKey: prepared.projectSessionKey }),
        ...(prepared.proofProfile && {
          singleSessionProgress: scope.singleSessionProgress ?? {
            proofProfile: prepared.proofProfile,
          },
        }),
        phase: prepared.mode === 'extract' ? AnalysisPhase.Extraction : AnalysisPhase.Selection,
      };
    }
    let journal = this.deps.store.dispatchCheckpoint?.(lease, attempt) ?? {};
    if (!turnId) {
      const retryAt = this.deps.store.providerRetryAt?.();
      if (retryAt !== undefined && retryAt > now)
        throw new ManagedDestinationBlocked(retryAt - now);
    }
    const saveJournal = (checkpoint: ManagedDispatchCheckpoint) => {
      if (!this.deps.store.saveDispatchCheckpoint?.({ lease, attempt, checkpoint }))
        throw new Error('Managed dispatch lease changed.');
      journal = checkpoint;
    };
    if (!sessionId) {
      const sessionId = await this.deps.remote.reserve(
        attempt,
        signal,
        this.deps.store.saveDispatchCheckpoint && {
          ...(journal.reservationStartedAt !== undefined && {
            startedAt: journal.reservationStartedAt,
          }),
          rememberStart: () => saveJournal({ ...journal, reservationStartedAt: Date.now() }),
        },
      );
      return { ...scope, sessionId, deadline: now + 900_000 };
    }
    if (!turnId) {
      const turn = await this.deps.remote.start({
        attempt,
        sessionId,
        signal,
        staging: journal.staging ?? scope.staging ?? null,
        rememberStaging: (checkpoint) => {
          if (this.deps.store.saveDispatchCheckpoint)
            saveJournal({ ...journal, staging: checkpoint });
          rememberStaging(checkpoint);
        },
        ...(journal.submissionStartedAt !== undefined && {
          submissionStartedAt: journal.submissionStartedAt,
        }),
        ...(this.deps.store.saveDispatchCheckpoint && {
          rememberSubmission: () => saveJournal({ ...journal, submissionStartedAt: Date.now() }),
        }),
      });
      if (turn && turn.sessionId !== sessionId) return this.failed(scope, 'turn-mismatch');
      return turn ? { ...scope, turnId: turn.turnId, deadline: now + 900_000 } : scope;
    }
    const turn = { sessionId, turnId, artifactPath: extractionOutputPath(attempt) };
    const outcome = await this.deps.remote.observe(
      turn,
      signal,
      attempt.projectSessionKey ? attempt : undefined,
    );
    if (outcome.kind === 'waiting') return scope;
    if (outcome.kind === 'failed') {
      if (outcome.reasonCode === 'managed-usage-blocked')
        this.deps.store.blockProvider?.(lease, now + 300_000);
      if (outcome.reasonCode === 'artifact-too-large') {
        const remaining = await this.continueAssignedWork(attempt);
        if (remaining.length > 0)
          return this.turnLimited(scope, attempt, 'output-budget', remaining);
      }
      return this.recoverAttempt(scope, outcome.reasonCode, outcome.retryable, now);
    }
    const candidate = { indexed, attempt, turn, artifact: outcome.artifact };
    if (attempt.mode === 'select') {
      if (!(await this.deps.protocol.acceptSelection(candidate, signal)))
        return this.failed(scope, 'selection-rejected');
      const selection = {
        attempt,
        artifact: outcome.artifact,
        turn,
        ...(scope.staging && { staging: scope.staging }),
      };
      // acceptSelection has checked the exact immutable artifact and its gap fields.
      const selectionArtifact = JSON.parse(
        new TextDecoder().decode(await this.deps.artifacts.read(outcome.artifact)),
      ) as { gaps?: readonly { detail: string }[] };
      const budget = selectionArtifact.gaps?.find(
        ({ detail }) => detail === 'tool-budget' || detail === 'output-budget',
      );
      if (budget) {
        const remaining = await this.continueAssignedWork(attempt);
        return this.turnLimited(scope, attempt, budget.detail, remaining);
      }
      const next = await this.deps.protocol.prepare(
        indexed,
        scope,
        outcome.artifact,
        signal,
        beforeSourceRead,
        this.deps.store.singleSessionWork?.(lease, scope),
      );
      return {
        ...scope,
        phase: AnalysisPhase.Extraction,
        attempt: next,
        sessionId:
          next.projectSessionKey === attempt.projectSessionKey && next.projectSessionKey
            ? sessionId
            : null,
        turnId: null,
        deadline: now + 900_000,
        selectionOutcome: selection,
      };
    }
    const result = await this.deps.protocol.check(candidate, signal);
    if (result.kind === 'rejected')
      return { ...this.failed(scope, result.reasonCode), phase: AnalysisPhase.Verification };
    const coverage: unknown = JSON.parse(
      new TextDecoder().decode(await this.deps.artifacts.read(result.coverage)),
    );
    let progress = scope.singleSessionProgress;
    const resolvedProof = new Set(result.resolvedCandidateKeys);
    const missing = new Map(
      [...(progress?.missingEvidence ?? []), ...(result.missingEvidence ?? [])]
        .filter(({ candidateKey }) => !resolvedProof.has(candidateKey))
        .map((item) => [JSON.stringify(item), item]),
    );
    const unfinished = result.dispositions
      ?.filter(({ kind }) => kind === 'pending')
      .map(({ seedId }) => seedId)
      .toSorted();
    let remaining =
      result.continuationPaths?.length || missing.size > 0
        ? await this.continueAssignedWork(
            attempt,
            result.continuationPaths ?? [],
            [...missing.values()],
            unfinished,
          )
        : [];
    let stalled = false;
    if (attempt.workContext && attempt.proofProfile) {
      const pendingSeeds = new Set(unfinished);
      const seen = new Map(
        (progress?.seedProgress ?? [])
          .filter(({ seedId }) => pendingSeeds.has(seedId))
          .map(({ seedId, claimIds }) => [seedId, new Set(claimIds)]),
      );
      let advanced = false;
      for (const { seedId, claimIds } of result.seedProgress ?? []) {
        if (!pendingSeeds.has(seedId)) continue;
        const claims = seen.get(seedId) ?? new Set<string>();
        advanced ||= claimIds.some((id) => !claims.has(id));
        for (const id of claimIds) claims.add(id);
        seen.set(seedId, claims);
      }
      const frontier = createHash('sha256')
        .update(JSON.stringify([unfinished, [...missing.keys()].toSorted()]))
        .digest('hex') as ArtifactDigest;
      const unchanged = remaining.length > 0 && progress?.frontier === frontier;
      const alreadyCorrected = progress?.correctiveTurnFor === frontier;
      const correct =
        unchanged && !advanced && missing.size > 0 && !alreadyCorrected && now < scope.deadline;
      stalled = unchanged && !advanced && !correct;
      if (stalled) remaining = [];
      else if (correct)
        remaining = remaining.map((work) => ({
          ...work,
          key: createHash('sha256')
            .update(JSON.stringify([work.key, frontier, 'repair-proof']))
            .digest('hex'),
        }));
      progress = {
        proofProfile: attempt.proofProfile,
        lastWorkContext: attempt.workContext,
        frontier,
        ...((correct || alreadyCorrected) && { correctiveTurnFor: frontier }),
        ...(correct && remaining[0] && { correctiveWorkKey: remaining[0].key }),
        ...(seen.size > 0 && {
          seedProgress: [...seen].map(([seedId, ids]) => ({ seedId, claimIds: [...ids].sort() })),
        }),
        ...(missing.size > 0 && { missingEvidence: [...missing.values()] }),
      } satisfies SingleSessionProgress;
    }
    const followUps = [
      ...remaining,
      ...(attempt.projectSessionKey ? [] : (result.bindingInvestigations ?? [])),
    ];
    const pendingPaths = new Set(result.continuationPaths);
    const reason = stalled
      ? 'no-analysis-progress'
      : !attempt.sourceComplete
        ? 'source-bundle-limit'
        : ((scope.reason === 'managed-destination-waiting' ? null : scope.reason) ??
          (coverage === 'checked' ? null : 'incomplete-source-proof'));
    return {
      ...scope,
      phase: AnalysisPhase.Verification,
      status:
        coverage === AnalysisScopeStatus.Unexamined
          ? AnalysisScopeStatus.Unexamined
          : reason === null
            ? AnalysisScopeStatus.Checked
            : AnalysisScopeStatus.Unresolved,
      reason: stalled
        ? 'no-analysis-progress'
        : coverage === AnalysisScopeStatus.Unexamined
          ? 'scope-unexamined'
          : reason,
      records: result.records,
      ...(progress && { singleSessionProgress: progress }),
      ...(result.decisionArtifact && { decisionArtifact: result.decisionArtifact }),
      ...(result.pathCoverage && {
        pathCoverage: stalled
          ? [
              ...result.pathCoverage.filter(
                ({ path, status }) =>
                  status !== AnalysisScopeStatus.Unexamined || !pendingPaths.has(path),
              ),
              ...(result.continuationPaths ?? []).map((path): ExtractionPathCoverage => ({
                path,
                phase: AnalysisPhase.Extraction,
                status: AnalysisScopeStatus.Unexamined,
                reason: 'no-analysis-progress',
              })),
            ]
          : result.pathCoverage,
      }),
      ...(result.resolvedBindings && { resolvedBindings: result.resolvedBindings }),
      ...(result.dispositions && {
        dispositions: result.dispositions.map((entry) =>
          stalled && entry.kind === 'pending'
            ? { ...entry, kind: 'gap', reason: 'no-analysis-progress' }
            : entry,
        ),
      }),
      ...(followUps.length > 0 && { continuedInvestigations: followUps }),
      outcome: { artifact: outcome.artifact, turn },
    };
  }

  private failed(scope: ExtractionScope, reason: string): ExtractionScope {
    return { ...scope, status: AnalysisScopeStatus.Failed, reason };
  }

  private recoverAttempt(
    scope: ExtractionScope,
    reason: string,
    retryable: boolean,
    now: number,
  ): ExtractionScope {
    if (!retryable || (scope.recoveryAttempts ?? 0) !== 0) return this.failed(scope, reason);
    return {
      ...scope,
      attempt: null,
      projectSessionKey: undefined,
      sessionId: null,
      turnId: null,
      staging: null,
      recoveryAttempts: 1,
      deadline: 0,
      retryAt: now + 5_000,
    };
  }

  /** Accounts for a turn that returned no usable result for its assigned seeds. */
  private turnLimited(
    scope: ExtractionScope,
    attempt: TaskAttempt,
    reason: string,
    remaining: NonNullable<ExtractionScope['continuedInvestigations']>,
  ): ExtractionScope {
    const pending = new Set(
      remaining.flatMap(({ seeds, seed }) => seeds?.map(({ path }) => path) ?? [seed]),
    );
    const seeds = attempt.investigation?.seeds;
    return {
      ...this.failed(scope, reason),
      continuedInvestigations: remaining,
      ...(seeds && {
        dispositions: seeds.map(({ id, path }) => ({
          seedId: id,
          kind: pending.has(path) ? 'pending' : 'gap',
          reason,
        })),
      }),
    };
  }

  private continueAssignedWork(
    attempt: TaskAttempt,
    paths?: readonly string[],
    proof?: readonly RequiredClaimEvidence[],
    seedIds?: readonly string[],
  ) {
    const assignment = attempt.investigation;
    const affected =
      paths ??
      assignment?.seeds?.map(({ path }) => path) ??
      (assignment?.followUp ? [assignment.followUp.seed] : assignment?.ownedPaths);
    return affected?.length || proof?.length
      ? (this.deps.protocol.continueInvestigation?.(attempt, affected ?? [], proof, seedIds) ??
          Promise.resolve([]))
      : Promise.resolve([]);
  }

  private finishInvestigation(scope: ExtractionScope, now: number): ExtractionScope {
    const assignment = scope.attempt?.investigation;
    const previous = scope.investigationProgress;
    if (!previous) throw new Error('Investigation has no project cursor.');
    const continued = new Set(
      scope.continuedInvestigations?.flatMap(
        ({ seeds, seed }) => seeds?.map(({ path }) => path) ?? [seed],
      ),
    );
    const bindingWork = new Set(
      scope.continuedInvestigations?.flatMap(({ bindingKeys }) => bindingKeys ?? []),
    );
    const remainingGap = scope.pathCoverage?.find(({ path, binding }) =>
      binding ? !bindingWork.has(binding) : !continued.has(path),
    );
    const firstGap =
      previous.firstGap ??
      assignment?.gaps[0]?.reason ??
      remainingGap?.reason ??
      (continued.size === 0 ? scope.reason : null);
    const expired = scope.expiredPreparation;
    const existing =
      assignment?.followUp || expired?.followUpKey
        ? (previous.followUps?.slice(1) ?? [])
        : (previous.followUps ?? []);
    const followUps = this.mergeFollowUps(existing, [
      ...(assignment?.followUps ?? []),
      ...(scope.continuedInvestigations ?? []),
    ]);
    const nextOffset =
      assignment?.nextSourceOffset ??
      (!expired?.followUpKey && expired?.readOffset === previous.sourceOffset
        ? previous.sourceOffset + 1
        : previous.sourceOffset);
    const nextByteOffset =
      assignment?.nextSourceByteOffset ??
      (expired?.followUpKey && !assignment ? previous.sourceByteOffset : undefined);
    const skipped = previous.skippedReads ?? [];
    const skippedReads = expired && !expired.followUpKey ? [...skipped, expired] : skipped;
    const retained = skippedReads.filter(({ windowEnd }) => nextOffset < windowEnd);
    const exhausted =
      followUps.length === 0 &&
      (assignment?.exhausted ?? (expired !== undefined && nextOffset >= expired.sourceCount));
    const reuseSession = Boolean(!exhausted && scope.projectSessionKey && scope.sessionId);
    return {
      id: scope.id,
      label: scope.label,
      root: scope.root,
      index: scope.index,
      ...(scope.policyChecked && { policyChecked: scope.policyChecked }),
      investigationProgress: {
        ...(previous.version && { version: previous.version }),
        ordinal: previous.ordinal + 1,
        sourceOffset: nextOffset,
        ...(nextByteOffset !== undefined && {
          sourceByteOffset: nextByteOffset,
        }),
        ...(previous.plan && { plan: previous.plan }),
        initialGap: previous.initialGap,
        ...(retained.length && { skippedReads: retained }),
        firstGap,
        ...(followUps?.length && { followUps }),
      },
      status: exhausted
        ? firstGap && scope.status === AnalysisScopeStatus.Checked
          ? AnalysisScopeStatus.Unresolved
          : scope.status
        : AnalysisScopeStatus.Queued,
      phase: exhausted ? AnalysisPhase.Verification : AnalysisPhase.Selection,
      reason: exhausted ? firstGap : null,
      attempt: null,
      sessionId: reuseSession ? scope.sessionId : null,
      ...(reuseSession && { projectSessionKey: scope.projectSessionKey }),
      turnId: null,
      records: null,
      staging: reuseSession ? (scope.staging ?? null) : null,
      ...(scope.singleSessionProgress && { singleSessionProgress: scope.singleSessionProgress }),
      ...(scope.selectionOutcome?.attempt.selectionProfileKey && {
        selectionOutcome: scope.selectionOutcome,
      }),
      recoveryAttempts: 0,
      deadline: 0,
      retryAt: now,
    };
  }

  private mergeFollowUps(
    existing: readonly InvestigationFollowUp[],
    incoming: readonly InvestigationFollowUp[],
  ): readonly InvestigationFollowUp[] {
    const queued = new Map(existing.map((item) => [item.key, item]));
    const bindings = new Set(existing.flatMap(({ bindingKeys }) => bindingKeys ?? []));
    for (const work of incoming) {
      if (queued.has(work.key)) continue;
      if (!work.bindingTarget || !work.bindingKeys || !work.pathBytes) {
        queued.set(work.key, work);
        continue;
      }
      const newBindings = work.bindingKeys.filter((key) => !bindings.has(key));
      if (newBindings.length === 0) continue;
      const prior = [...queued.values()].find((item) => item.bindingTarget === work.bindingTarget);
      const pathBytes = { ...prior?.pathBytes, ...work.pathBytes };
      const paths = Object.keys(pathBytes);
      const bytes = Object.values(pathBytes).reduce((sum, size) => sum + size, 0);
      const seeds =
        work.seeds?.filter(({ id }) => newBindings.includes(id.slice('binding-'.length))) ?? [];
      if (
        prior &&
        paths.length <= RepositoryMappingBudget.paths &&
        bytes <= RepositoryMappingBudget.bytes
      ) {
        queued.set(prior.key, {
          ...prior,
          paths,
          pathBytes,
          bindingKeys: [...(prior.bindingKeys ?? []), ...newBindings],
          seeds: [...(prior.seeds ?? []), ...seeds],
        });
      } else queued.set(work.key, { ...work, bindingKeys: newBindings, seeds });
      for (const key of newBindings) bindings.add(key);
    }
    return [...queued.values()];
  }
}
