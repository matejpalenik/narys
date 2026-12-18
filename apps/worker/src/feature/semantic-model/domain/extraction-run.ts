import type { SnapshotId } from '@narys/semantic-model';
import type { AssemblyId, SourceOrigin } from '@narys/semantic-model/domain/canonical-identity';
import type { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { SirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import { RecordKinds } from '@narys/semantic-model/vocabulary';

/** Durable semantic analysis milestones, independent of job lease mechanics. */
export const ExtractionPhase = Object.freeze({
  Requested: 'requested',
  Inventory: 'inventory',
  Inventoried: 'inventoried',
  StructuralAnalysis: 'structural-analysis',
  StructureEstablished: 'structure-established',
  SemanticEnrichment: 'semantic-enrichment',
  SemanticComplete: 'semantic-complete',
  Reconciling: 'reconciling',
  CandidateReady: 'candidate-ready',
  Admitted: 'admitted',
  Published: 'published',
  Retained: 'retained',
  Failed: 'failed',
  Cancelled: 'cancelled',
} as const);
export type ExtractionPhase = (typeof ExtractionPhase)[keyof typeof ExtractionPhase];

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
  public constructor(
    readonly phase: ExtractionPhase,
    detail: string,
  ) {
    super(detail);
    this.name = 'ExtractionStateError';
  }
}

/** Owns lifecycle transitions and their evidence for a single repository revision. */
export class ExtractionRun {
  #phase: ExtractionPhase = ExtractionPhase.Requested;
  #inventory: string | undefined;
  #structure: string | undefined;
  #candidateId: SnapshotId | undefined;
  #nativeId: AssemblyId | undefined;
  #failure: AnalysisLimitation | undefined;
  readonly #semantic: Set<string> = new Set<string>();
  readonly #limitations: AnalysisLimitation[] = [];
  readonly #target: ExtractionTarget;

  private constructor(target: ExtractionTarget) {
    this.#target = target;
  }

  /** Starts exactly one analysis at the workspace's pinned revision and generation. */
  public static start(target: ExtractionTarget): ExtractionRun {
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
  public beginInventory(): void {
    this.#transition(ExtractionPhase.Requested, ExtractionPhase.Inventory);
  }

  /** Records the immutable source inventory before structural analysis. */
  public completeInventory(digest: string): void {
    this.#requireDigest(digest);
    this.#transition(ExtractionPhase.Inventory, ExtractionPhase.Inventoried);
    this.#inventory = digest;
  }

  /** Begins deterministic analysis over the complete authorized inventory. */
  public beginStructuralAnalysis(): void {
    this.#transition(ExtractionPhase.Inventoried, ExtractionPhase.StructuralAnalysis);
  }

  /** Records the structural knowledge that semantic proposals may enrich. */
  public completeStructuralAnalysis(digest: string): void {
    this.#requireDigest(digest);
    this.#transition(ExtractionPhase.StructuralAnalysis, ExtractionPhase.StructureEstablished);
    this.#structure = digest;
  }

  /** Opens the single repository-wide semantic enrichment phase. */
  public beginSemanticEnrichment(): void {
    this.#transition(ExtractionPhase.StructureEstablished, ExtractionPhase.SemanticEnrichment);
  }

  /** Records a retrieved artifact once, including artifacts that later fail validation. */
  public recordSemanticArtifact(digest: string): void {
    this.#requirePhase(ExtractionPhase.SemanticEnrichment);
    this.#requireDigest(digest);
    this.#semantic.add(digest);
  }

  /** Completes enrichment with retrieved artifacts or an explicit source-analysis limitation. */
  public completeSemanticEnrichment(limitation?: AnalysisLimitation): void {
    this.#requirePhase(ExtractionPhase.SemanticEnrichment);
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
  public recordLimitation(limitation: AnalysisLimitation): void {
    this.#requireOpen();
    this.#limitations.push(Object.freeze({ ...limitation }));
  }

  /** Begins reconciliation over deterministic results and available semantic artifacts. */
  public beginReconciliation(): void {
    this.#transition(ExtractionPhase.SemanticComplete, ExtractionPhase.Reconciling);
  }

  /** Records the exact candidate produced for this immutable repository revision. */
  public registerCandidate(draft: SirDraft, mode: 'native' | 'legacy' = 'legacy'): AssemblyId {
    this.#requirePhase(ExtractionPhase.Reconciling);
    const candidate = draft.candidate();
    const primary = candidate.records.find((record) => record.id === candidate.sourceRevisionId);
    if (
      primary?.kind !== RecordKinds.SourceRevision ||
      primary.repositoryIdentifier !== this.#target.origin.repository ||
      primary.revisionIdentifier !== this.#target.origin.revision
    ) {
      throw new ExtractionStateError(
        this.#phase,
        'Candidate revision differs from the extraction target',
      );
    }
    this.#candidateId = candidate.snapshotId;
    if (mode === 'native') this.#nativeId = draft.assembly.id;
    this.#phase = ExtractionPhase.CandidateReady;
    return draft.assembly.id;
  }

  /** Accepts a production admission outcome only for the run's candidate. */
  public recordAdmission(snapshot: SirSnapshot): void {
    this.#requirePhase(ExtractionPhase.CandidateReady);
    if (!this.matchesCandidate(snapshot)) {
      throw new ExtractionStateError(
        this.#phase,
        'Admission does not identify this run’s candidate',
      );
    }
    this.#phase = ExtractionPhase.Admitted;
  }

  /** A native run cannot substitute a legacy-only grant after recording admission. */
  public matchesCandidate(snapshot: SirSnapshot): boolean {
    return (
      SirSnapshot.isAdmitted(snapshot) &&
      snapshot.serialize().snapshotId === this.#candidateId &&
      (this.#nativeId === undefined || snapshot.nativeId === this.#nativeId)
    );
  }

  /** Records publication only after the storage transaction has advanced the intended generation. */
  public markPublished(snapshotId: SnapshotId, generation: number): void {
    this.#requirePhase(ExtractionPhase.Admitted);
    if (snapshotId !== this.#candidateId || generation !== this.#target.publicationGeneration) {
      throw new ExtractionStateError(
        this.#phase,
        'Publication is stale or identifies a different candidate',
      );
    }
    this.#phase = ExtractionPhase.Published;
  }

  /** Seals a historical comparison snapshot without moving the active workspace head. */
  public markRetained(snapshotId: SnapshotId): void {
    this.#requirePhase(ExtractionPhase.Admitted);
    if (snapshotId !== this.#candidateId)
      throw new ExtractionStateError(
        this.#phase,
        'Retention does not identify this run’s candidate',
      );
    this.#phase = ExtractionPhase.Retained;
  }

  /** Stops the run and retains the reason and artifacts. */
  public fail(reason: AnalysisLimitation): void {
    this.#requireOpen();
    this.#failure = Object.freeze({ ...reason });
    this.#phase = ExtractionPhase.Failed;
  }

  /** Cancels any run whose publication has not completed. */
  public cancel(): void {
    this.#requireOpen();
    this.#phase = ExtractionPhase.Cancelled;
  }

  /** Returns a copy of the run's observable state. Only transition methods can change the run. */
  public status(): ExtractionStatus {
    return {
      target: this.#target,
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

  #requirePhase(expected: ExtractionPhase): void {
    if (this.#phase !== expected) {
      throw new ExtractionStateError(this.#phase, `This transition requires the ${expected} phase`);
    }
  }

  #transition(expected: ExtractionPhase, next: ExtractionPhase): void {
    this.#requirePhase(expected);
    this.#phase = next;
  }

  #requireOpen(): void {
    if (
      this.#phase === ExtractionPhase.Failed ||
      this.#phase === ExtractionPhase.Cancelled ||
      this.#phase === ExtractionPhase.Retained ||
      this.#phase === ExtractionPhase.Published
    ) {
      throw new ExtractionStateError(this.#phase, 'This extraction has ended');
    }
  }

  #requireDigest(digest: string): void {
    if (!/^[a-f0-9]{64}$/.test(digest))
      throw new ExtractionStateError(this.#phase, 'Invalid artifact SHA-256');
  }
}
