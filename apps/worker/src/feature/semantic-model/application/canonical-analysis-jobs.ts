import type { RecordId, Snapshot } from '@narys/semantic-model';
import type { ExtractionRun, ExtractionStatus } from '../domain/extraction-run';
import type { RevisionComparisonInput } from '../domain/revision-comparison';
import type { SirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import type { RetainedSourceEvidence } from '@narys/semantic-model/domain/retained-source-evidence';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import type {
  ManagedSemanticDiagnostic,
  ManagedSemanticOutcome,
} from './managed-semantic-discovery';

/** A fenced claim over work on one immutable revision. */
export interface SirJob {
  readonly workspaceId: string;
  readonly revision: string;
  readonly token: string;
  readonly attemptGeneration?: number;
  readonly createdAt: number;
  readonly submission: string | null;
  readonly submittedAt: number | null;
  readonly receipt: string | null;
  readonly generation: number | null;
  readonly submissionGeneration: number | null;
}

/** A planned source scope has either a checked contribution or a disclosed gap. */
export interface InitialScopeOutcome {
  readonly scope: string;
  readonly result: 'checked' | 'gap';
  readonly reason?: string;
}

/** Evidence and measurements retained independently of the provider receipt. */
export interface CanonicalJobEvidence {
  readonly inventory?: {
    readonly digest: string;
    readonly trackedEntries: number;
  };
  readonly sourceScope?: {
    readonly digest: string;
    readonly includedFiles: number;
    readonly excludedEntries: number;
  };
  readonly plannedScopes: readonly string[];
  readonly scopes: readonly InitialScopeOutcome[];
  /** Private content digest of the paths and proposals checked during reconciliation. */
  readonly coverageDigest?: string;
  readonly architecture: readonly RecordId[];
  readonly findings?: {
    readonly digest: string;
    readonly bindingDigest?: string;
    readonly count: number;
    readonly bound: number;
    readonly withheld: number;
    readonly turnId: string;
    readonly usage: Extract<ManagedSemanticOutcome, { kind: 'completed' }>['usage'];
    readonly consumedCents: number | null;
  };
  readonly provider?: ManagedSemanticDiagnostic;
  readonly structuralMilliseconds?: number;
}

/** Keeps the immutable candidate and its eligibility evidence together at the publication boundary. */
export interface CanonicalJobOutcome {
  readonly extraction: ExtractionStatus;
  readonly evidence: CanonicalJobEvidence;
}

/** Evaluates first-map eligibility from the admitted graph and checked source outcomes. */
export class FirstMapEligibility {
  public static eligible(
    snapshot: Snapshot,
    { extraction, evidence }: CanonicalJobOutcome,
  ): boolean {
    if (
      extraction.candidateId !== snapshot.snapshotId ||
      extraction.artifacts.inventory === undefined ||
      extraction.artifacts.inventory !== evidence.inventory?.digest ||
      evidence.plannedScopes.length === 0
    )
      return false;
    const planned = new Set(evidence.plannedScopes);
    const completed = new Set(evidence.scopes.map(({ scope }) => scope));
    if (
      planned.size !== evidence.plannedScopes.length ||
      completed.size !== evidence.scopes.length ||
      completed.size !== planned.size ||
      evidence.plannedScopes.some((scope) => !completed.has(scope))
    )
      return false;
    const architecture = new Set(evidence.architecture);
    return snapshot.records.some(
      (record) =>
        architecture.has(record.id) &&
        record.evidenceIds.length > 0 &&
        (record.kind === RecordKinds.System ||
          record.kind === RecordKinds.Application ||
          record.kind === RecordKinds.Component ||
          record.kind === RecordKinds.Operation),
    );
  }
}

/** Stores durable work, session receipts and fenced publication results. */
export interface CanonicalAnalysisJobs {
  /** Extends a still-owned lease at a completed stage. A stale worker must stop. */
  renew(job: SirJob, now: number): Promise<boolean>;
  submitting(
    job: SirJob,
    digest: string,
    now: number,
    evidence?: CanonicalJobEvidence,
  ): void | Promise<void>;
  defer(job: SirJob, receipt: string | null, now: number): void | Promise<void>;
  fail(job: SirJob, code: string, now: number, outcome?: CanonicalJobOutcome): void | Promise<void>;
  publish(
    job: SirJob,
    snapshot: SirSnapshot,
    declarations: RevisionComparisonInput,
    now: number,
    extraction: ExtractionRun,
    evidence: CanonicalJobEvidence,
    retained?: RetainedSourceEvidence,
  ): void | Promise<void>;
}
