import { extractionOutputPath, ManagedServiceUnavailable } from './extraction-ports';
import type {
  ExtractionArtifacts,
  ExtractionLease,
  ExtractionProtocol,
  ExtractionScope,
  ExtractionStore,
  ManagedExtractionPort,
  PreparationCheckpoint,
  TaskAttempt,
} from './extraction-ports';
import {
  AnalysisPhase,
  AnalysisScopeStatus,
  type ProjectIndexCoverage,
  type TrackedRepositoryEntry,
} from '../domain/repository-analysis';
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
  /** Resolves a verified inventory artifact with the accepted run identity. */
  readInventory(
    run: AnalysisRunReference,
    inventory: ArtifactDigest,
    signal: AbortSignal,
  ): Promise<readonly TrackedRepositoryEntry[]>;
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
      if (lease.scopes === null) {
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
        lease.scopes.some((scope) => this.hasLegacyWork(scope))
      ) {
        this.deps.store.save(
          lease,
          lease.scopes.map((scope) =>
            this.hasLegacyWork(scope) ? this.failed(scope, 'legacy-plan-requires-restart') : scope,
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
        } else if (pending.length > 0) {
          this.deps.store.save(
            lease,
            lease.scopes,
            runnable.reduce(
              (earliest, item) => Math.min(earliest, this.dueAt(item, input.now)),
              Infinity,
            ),
          );
        } else {
          const { map, resolvedBindings } = await this.deps.protocol.compose(lease.indexed, [
            ...lease.scopes,
            ...(this.deps.store.investigationOutcomes?.(lease) ?? []),
          ]);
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
          const projection = map?.projectionRoot
            ? this.deps.store.stageProjection({ lease, map, graph, coverage })
            : 'ready';
          if (projection === 'ready')
            this.deps.store.publish(lease, lease.scopes, map, graph, coverage);
          else this.deps.store.save(lease, lease.scopes, input.now);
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

  private runnable(scopes: readonly ExtractionScope[]): readonly ExtractionScope[] {
    const hasCapacity =
      scopes.filter(({ status }) => status === AnalysisScopeStatus.Running).length < 64;
    return scopes.filter(
      ({ status }) =>
        status === AnalysisScopeStatus.Running ||
        (hasCapacity && status === AnalysisScopeStatus.Queued),
    );
  }

  private hasLegacyWork(scope: ExtractionScope): boolean {
    if (scope.reason === 'legacy-plan-requires-restart') return true;
    return (
      (!scope.investigationProgress ||
        (this.deps.protocol.requiresPagedPlan === true &&
          scope.investigationProgress.version !== 2) ||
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
      return {
        ...result,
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
      if (!(error instanceof ManagedServiceUnavailable))
        return { ...scope, staging, retryAt: now + 5_000 };
      const failures = (scope.transportFailures ?? 0) + 1;
      const backoff = Math.min(300_000, 5_000 * 2 ** Math.min(failures - 1, 6));
      return {
        ...scope,
        staging,
        deadline: 0,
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
      };
    }
    if (!sessionId) return { ...scope, sessionId: await this.deps.remote.reserve(attempt, signal) };
    if (!turnId) {
      const turn = await this.deps.remote.start({
        attempt,
        sessionId,
        signal,
        staging: scope.staging ?? null,
        rememberStaging,
      });
      if (turn && turn.sessionId !== sessionId) return this.failed(scope, 'turn-mismatch');
      return turn ? { ...scope, turnId: turn.turnId } : scope;
    }
    const turn = { sessionId, turnId, artifactPath: extractionOutputPath(attempt) };
    const outcome = await this.deps.remote.observe(turn, signal);
    if (outcome.kind === 'waiting') return scope;
    if (outcome.kind === 'failed') {
      if (outcome.reasonCode === 'artifact-too-large') {
        const remaining = await this.continueAssignedWork(attempt);
        if (remaining.length > 0)
          return this.turnLimited(scope, attempt, 'output-budget', remaining);
      }
      if (outcome.retryable && (scope.recoveryAttempts ?? 0) === 0) {
        return {
          ...scope,
          attempt: null,
          sessionId: null,
          turnId: null,
          recoveryAttempts: 1,
          deadline: 0,
          retryAt: now + 5_000,
        };
      }
      return this.failed(scope, outcome.reasonCode);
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
        return {
          ...this.turnLimited(scope, attempt, budget.detail, remaining),
          selectionOutcome: selection,
        };
      }
      const next = await this.deps.protocol.prepare(
        indexed,
        scope,
        outcome.artifact,
        signal,
        beforeSourceRead,
      );
      return {
        ...scope,
        phase: AnalysisPhase.Extraction,
        attempt: next,
        sessionId: null,
        turnId: null,
        selectionOutcome: selection,
      };
    }
    const result = await this.deps.protocol.check(candidate, signal);
    if (result.kind === 'rejected')
      return { ...this.failed(scope, result.reasonCode), phase: AnalysisPhase.Verification };
    const coverage: unknown = JSON.parse(
      new TextDecoder().decode(await this.deps.artifacts.read(result.coverage)),
    );
    const remaining = result.continuationPaths?.length
      ? await this.continueAssignedWork(attempt, result.continuationPaths)
      : [];
    const reason = !attempt.sourceComplete
      ? 'source-bundle-limit'
      : (scope.reason ?? (coverage === 'checked' ? null : 'incomplete-source-proof'));
    return {
      ...scope,
      phase: AnalysisPhase.Verification,
      status:
        coverage === AnalysisScopeStatus.Unexamined
          ? AnalysisScopeStatus.Unexamined
          : reason === null
            ? AnalysisScopeStatus.Checked
            : AnalysisScopeStatus.Unresolved,
      reason: coverage === AnalysisScopeStatus.Unexamined ? 'scope-unexamined' : reason,
      records: result.records,
      ...(result.pathCoverage && { pathCoverage: result.pathCoverage }),
      ...(result.resolvedBindings && { resolvedBindings: result.resolvedBindings }),
      ...(result.dispositions && { dispositions: result.dispositions }),
      ...(remaining.length > 0 && { continuedInvestigations: remaining }),
      outcome: { artifact: outcome.artifact, turn },
    };
  }

  private failed(scope: ExtractionScope, reason: string): ExtractionScope {
    return { ...scope, status: AnalysisScopeStatus.Failed, reason };
  }

  /** Accounts for a turn that returned no usable result for its assigned seeds. */
  private turnLimited(
    scope: ExtractionScope,
    attempt: TaskAttempt,
    reason: string,
    remaining: NonNullable<ExtractionScope['continuedInvestigations']>,
  ): ExtractionScope {
    const pending = new Set(remaining.map(({ seed }) => seed));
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

  private continueAssignedWork(attempt: TaskAttempt, paths?: readonly string[]) {
    const assignment = attempt.investigation;
    const affected =
      paths ??
      assignment?.seeds?.map(({ path }) => path) ??
      (assignment?.followUp ? [assignment.followUp.seed] : assignment?.ownedPaths);
    return affected?.length
      ? (this.deps.protocol.continueInvestigation?.(attempt, affected) ?? Promise.resolve([]))
      : Promise.resolve([]);
  }

  private finishInvestigation(scope: ExtractionScope, now: number): ExtractionScope {
    const assignment = scope.attempt?.investigation;
    const previous = scope.investigationProgress;
    if (!previous) throw new Error('Investigation has no project cursor.');
    const continued = new Set(scope.continuedInvestigations?.map(({ seed }) => seed));
    const remainingGap = scope.pathCoverage?.find(
      ({ path, binding }) => binding || !continued.has(path),
    );
    const firstGap =
      previous.firstGap ??
      assignment?.gaps[0]?.reason ??
      remainingGap?.reason ??
      (continued.size === 0 ? scope.reason : null);
    const expired = scope.expiredPreparation;
    const alreadyPlanned =
      assignment?.followUp || expired?.followUpKey
        ? [...(previous.followUps?.slice(1) ?? []), ...(assignment?.followUps ?? [])]
        : (assignment?.followUps ?? previous.followUps);
    const followUps = [
      ...new Map(
        [...(alreadyPlanned ?? []), ...(scope.continuedInvestigations ?? [])].map((item) => [
          item.key,
          item,
        ]),
      ).values(),
    ];
    const nextOffset =
      assignment?.nextSourceOffset ??
      (expired?.readOffset === previous.sourceOffset
        ? previous.sourceOffset + 1
        : previous.sourceOffset);
    const skipped = previous.skippedReads ?? [];
    const skippedReads = expired && !expired.followUpKey ? [...skipped, expired] : skipped;
    const retained = skippedReads.filter(({ windowEnd }) => nextOffset < windowEnd);
    const exhausted =
      followUps.length === 0 &&
      (assignment?.exhausted ?? (expired !== undefined && nextOffset >= expired.sourceCount));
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
      sessionId: null,
      turnId: null,
      records: null,
      staging: null,
      recoveryAttempts: 0,
      deadline: 0,
      retryAt: now,
    };
  }
}
