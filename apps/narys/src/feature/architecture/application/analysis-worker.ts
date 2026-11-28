import type { Observation } from '../domain/observations';
import type { ArchitectureElement, ArchitectureRelationship } from '../domain/observations';
import {
  CandidateStartingMapSchema,
  type Candidate,
  type ProposeCandidates,
} from './candidate-contract';
import type {
  RepositoryReadFile,
  RepositoryDescriptor,
  RepositoryReader,
} from './repository-reader';
import type {
  AnalysisJobs,
  AnalysisReadPort,
  WorkspacePublicationWriter,
  WorkspaceRepository,
} from './workspace-ports';

export interface CandidateModel {
  /** Proposes structured architecture claims from bounded files at one commit. */
  propose(input: ProposeCandidates): Promise<unknown>;
}

export interface CheckSourceCandidate {
  readonly repository: RepositoryDescriptor;
  readonly workspaceId: string;
  readonly revision: string;
  readonly selectedPath: string;
  readonly candidate: Candidate;
  readonly files: readonly RepositoryReadFile[];
}

export interface SourceCheckResult {
  readonly observation: Observation;
  readonly elements: readonly ArchitectureElement[];
  readonly relationships: readonly ArchitectureRelationship[];
}

export interface SourceChecks {
  /** Establishes a claim from bounded syntax checks or keeps it explicitly unconfirmed. */
  check(input: CheckSourceCandidate): Promise<SourceCheckResult>;
}

export interface RunDueAnalysis {
  readonly now: number;
  readonly signal: AbortSignal;
  readonly workspaceId?: string;
}

export const WorkerRunKind = Object.freeze({ idle: 'idle', processed: 'processed' } as const);
export type WorkerRunResult = { readonly kind: (typeof WorkerRunKind)[keyof typeof WorkerRunKind] };

export interface AnalysisWorkerDependencies {
  readonly workspaces: WorkspaceRepository;
  readonly analysisReads: AnalysisReadPort;
  readonly publicationWriter: WorkspacePublicationWriter;
  readonly jobs: AnalysisJobs;
  readonly repository: RepositoryReader;
  readonly model: CandidateModel;
  readonly sourceChecks: SourceChecks;
}

/** Runs due setup work outside user sessions and publishes only source-checked candidates. */
export class AnalysisWorker {
  constructor(private readonly deps: AnalysisWorkerDependencies) {}

  /** Claims one due job, checks candidates against pinned source, and commits map, evidence and job together. */
  async runDueWork(input: RunDueAnalysis): Promise<WorkerRunResult> {
    const lease = this.deps.jobs.leaseDue(input.now, input.workspaceId);
    if (lease === undefined) return { kind: WorkerRunKind.idle };
    try {
      const context = this.deps.analysisReads.loadWorkspace(lease);
      const loaded = this.deps.workspaces.load(lease.workspaceId);
      if (context === undefined || loaded === undefined)
        throw new Error('Workspace is unavailable.');
      const files = await this.deps.repository.readAt({
        repositoryId: lease.repositoryId,
        path: lease.path,
        revision: lease.revision,
        signal: input.signal,
      });
      const raw = await this.deps.model.propose({
        path: lease.path,
        revision: lease.revision,
        files,
        signal: input.signal,
      });
      const candidates = CandidateStartingMapSchema.parse(raw);
      const checked = await Promise.all(
        candidates.observations.map((candidate) =>
          this.deps.sourceChecks.check({
            repository: context.repository,
            workspaceId: lease.workspaceId,
            revision: lease.revision,
            selectedPath: lease.path,
            candidate,
            files,
          }),
        ),
      );
      const observations = checked.map((result) => result.observation);
      const elements = checked.flatMap((result) => result.elements);
      const relationships = checked.flatMap((result) => result.relationships);
      const transition = loaded.aggregate.publishStartingMap({
        revision: lease.revision,
        observations,
        elements,
        relationships,
      });
      if (transition === undefined) throw new Error('The starting map failed domain validation.');
      const result = this.deps.publicationWriter.commitPublication({
        transition,
        expectedVersion: loaded.version,
        lease,
      });
      if (result === 'conflict') {
        this.deps.jobs.recordFailure({
          lease,
          outcome: { message: 'analysis-unavailable', retryAt: input.now + 1_000 },
        });
      }
      return { kind: WorkerRunKind.processed };
    } catch {
      this.deps.jobs.recordFailure({
        lease,
        outcome: { message: 'analysis-unavailable', retryAt: input.now + 30_000 },
      });
      return { kind: WorkerRunKind.processed };
    }
  }
}
