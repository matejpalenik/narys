import type { SnapshotId } from '@narys/sir';
import type { SourceOrigin } from '@narys/workspace/semantic-model/domain/canonical-identity';
import type { SirDraft } from '@narys/workspace/semantic-model/domain/sir-draft';
import type { SirSnapshot } from '@narys/workspace/semantic-model/domain/sir-snapshot';

/** Durable semantic analysis milestones, independent of job lease mechanics. */
export enum ExtractionPhase {
  Requested = 'requested',
  Inventory = 'inventory',
  Inventoried = 'inventoried',
  StructuralAnalysis = 'structural-analysis',
  StructureEstablished = 'structure-established',
  SemanticEnrichment = 'semantic-enrichment',
  SemanticComplete = 'semantic-complete',
  Reconciling = 'reconciling',
  CandidateReady = 'candidate-ready',
  Admitted = 'admitted',
  Published = 'published',
  Retained = 'retained',
  Failed = 'failed',
  Cancelled = 'cancelled',
}

/** One requested, revision-pinned analysis under a workspace publication generation. */
export interface ExtractionTarget {
  readonly runId: string;
  readonly workspaceId: string;
  readonly origin: SourceOrigin;
  readonly publicationGeneration: number | null;
}

/** Evidence that part of the analysis could not establish the requested knowledge. */
export interface AnalysisLimitation {
  readonly code: string;
  readonly detail: string;
}

/** The extraction state together with its content-addressed artifacts and terminal outcome. */
export interface ExtractionStatus {
  readonly target: ExtractionTarget;
  readonly phase: ExtractionPhase;
  readonly candidateId: SnapshotId | undefined;
  readonly artifacts: {
    readonly inventory: string | undefined;
    readonly structure: string | undefined;
    readonly semantic: readonly string[];
  };
  readonly limitations: readonly AnalysisLimitation[];
  readonly failure: AnalysisLimitation | undefined;
}

/** An invalid transition or inadmissible input for the current extraction state. */
export class ExtractionStateError extends Error {
  constructor(
    readonly phase: ExtractionPhase,
    detail: string,
  ) {
    super(detail);
    this.name = 'ExtractionStateError';
  }
}

/** Owns lifecycle transitions and their evidence for a single repository revision. */
export class ExtractionRun {
  #phase = ExtractionPhase.Requested;
  #inventory: string | undefined;
  #structure: string | undefined;
  #candidateId: SnapshotId | undefined;
  #failure: AnalysisLimitation | undefined;
  readonly #semantic = new Set<string>();
  readonly #limitations: AnalysisLimitation[] = [];

  private constructor(private readonly target: ExtractionTarget) {}

  /** Starts exactly one analysis at the workspace's pinned revision and generation. */
  static start(target: ExtractionTarget): ExtractionRun {
    if (
      !target.runId ||
      !target.workspaceId ||
      !target.origin.repository ||
      !target.origin.revision ||
      (target.publicationGeneration !== null &&
        (!Number.isSafeInteger(target.publicationGeneration) || target.publicationGeneration <= 0))
    ) {
      throw new ExtractionStateError(ExtractionPhase.Requested, 'Invalid extraction target');
    }
    return new ExtractionRun(
      Object.freeze({ ...target, origin: Object.freeze({ ...target.origin }) }),
    );
  }

  /** Reserves inventory for the pinned revision. */
  beginInventory(): void {
    this.transition(ExtractionPhase.Requested, ExtractionPhase.Inventory);
  }

  /** Records the immutable source inventory before structural analysis. */
  completeInventory(digest: string): void {
    this.requireDigest(digest);
    this.transition(ExtractionPhase.Inventory, ExtractionPhase.Inventoried);
    this.#inventory = digest;
  }

  /** Begins deterministic analysis over the complete authorized inventory. */
  beginStructuralAnalysis(): void {
    this.transition(ExtractionPhase.Inventoried, ExtractionPhase.StructuralAnalysis);
  }

  /** Records the structural knowledge that semantic proposals may enrich. */
  completeStructuralAnalysis(digest: string): void {
    this.requireDigest(digest);
    this.transition(ExtractionPhase.StructuralAnalysis, ExtractionPhase.StructureEstablished);
    this.#structure = digest;
  }

  /** Opens the single repository-wide semantic enrichment phase. */
  beginSemanticEnrichment(): void {
    this.transition(ExtractionPhase.StructureEstablished, ExtractionPhase.SemanticEnrichment);
  }

  /** Records a retrieved artifact once, including artifacts that later fail validation. */
  recordSemanticArtifact(digest: string): void {
    this.requirePhase(ExtractionPhase.SemanticEnrichment);
    this.requireDigest(digest);
    this.#semantic.add(digest);
  }

  /** Completes enrichment with retrieved artifacts or an explicit source-analysis limitation. */
  completeSemanticEnrichment(limitation?: AnalysisLimitation): void {
    this.requirePhase(ExtractionPhase.SemanticEnrichment);
    if (limitation !== undefined) this.recordLimitation(limitation);
    if (this.#semantic.size === 0 && this.#limitations.length === 0) {
      throw new ExtractionStateError(
        this.#phase,
        'Semantic analysis requires artifacts or a recorded limitation',
      );
    }
    this.#phase = ExtractionPhase.SemanticComplete;
  }

  /** Preserves a scoped limitation without invalidating independently established knowledge. */
  recordLimitation(limitation: AnalysisLimitation): void {
    this.requireOpen();
    this.#limitations.push(Object.freeze({ ...limitation }));
  }

  /** Begins reconciliation over deterministic results and available semantic artifacts. */
  beginReconciliation(): void {
    this.transition(ExtractionPhase.SemanticComplete, ExtractionPhase.Reconciling);
  }

  /** Records the exact candidate produced for this immutable repository revision. */
  registerCandidate(draft: SirDraft): void {
    this.requirePhase(ExtractionPhase.Reconciling);
    const candidate = draft.candidate();
    const primary = candidate.records.find((record) => record.id === candidate.sourceRevisionId);
    if (
      primary?.kind !== 'SourceRevision' ||
      primary.repositoryIdentifier !== this.target.origin.repository ||
      primary.revisionIdentifier !== this.target.origin.revision
    ) {
      throw new ExtractionStateError(
        this.#phase,
        'Candidate revision differs from the extraction target',
      );
    }
    this.#candidateId = candidate.snapshotId;
    this.#phase = ExtractionPhase.CandidateReady;
  }

  /** Accepts a production admission outcome only for the run's candidate. */
  recordAdmission(snapshot: SirSnapshot): void {
    this.requirePhase(ExtractionPhase.CandidateReady);
    if (snapshot.serialize().snapshotId !== this.#candidateId) {
      throw new ExtractionStateError(
        this.#phase,
        'Admission does not identify this run’s candidate',
      );
    }
    this.#phase = ExtractionPhase.Admitted;
  }

  /** Records publication only after the storage transaction has advanced the intended generation. */
  markPublished(snapshotId: SnapshotId, generation: number): void {
    this.requirePhase(ExtractionPhase.Admitted);
    if (snapshotId !== this.#candidateId || generation !== this.target.publicationGeneration) {
      throw new ExtractionStateError(
        this.#phase,
        'Publication is stale or identifies a different candidate',
      );
    }
    this.#phase = ExtractionPhase.Published;
  }

  /** Seals a historical comparison snapshot without moving the active workspace head. */
  markRetained(snapshotId: SnapshotId): void {
    this.requirePhase(ExtractionPhase.Admitted);
    if (snapshotId !== this.#candidateId)
      throw new ExtractionStateError(
        this.#phase,
        'Retention does not identify this run’s candidate',
      );
    this.#phase = ExtractionPhase.Retained;
  }

  /** Stops the run and retains the reason and artifacts. */
  fail(reason: AnalysisLimitation): void {
    this.requireOpen();
    this.#failure = Object.freeze({ ...reason });
    this.#phase = ExtractionPhase.Failed;
  }

  /** Cancels any run whose publication has not completed. */
  cancel(): void {
    this.requireOpen();
    this.#phase = ExtractionPhase.Cancelled;
  }

  /** Returns a copy of the run's observable state. Only transition methods can change the run. */
  status(): ExtractionStatus {
    return {
      target: this.target,
      phase: this.#phase,
      candidateId: this.#candidateId,
      artifacts: {
        inventory: this.#inventory,
        structure: this.#structure,
        semantic: [...this.#semantic],
      },
      limitations: [...this.#limitations],
      failure: this.#failure,
    };
  }

  private requirePhase(expected: ExtractionPhase): void {
    if (this.#phase !== expected) {
      throw new ExtractionStateError(this.#phase, `This transition requires the ${expected} phase`);
    }
  }

  private transition(expected: ExtractionPhase, next: ExtractionPhase): void {
    this.requirePhase(expected);
    this.#phase = next;
  }

  private requireOpen(): void {
    if (
      this.#phase === ExtractionPhase.Failed ||
      this.#phase === ExtractionPhase.Cancelled ||
      this.#phase === ExtractionPhase.Retained ||
      this.#phase === ExtractionPhase.Published
    ) {
      throw new ExtractionStateError(this.#phase, 'This extraction has ended');
    }
  }

  private requireDigest(digest: string): void {
    if (!/^[a-f0-9]{64}$/.test(digest))
      throw new ExtractionStateError(this.#phase, 'Invalid artifact SHA-256');
  }
}
