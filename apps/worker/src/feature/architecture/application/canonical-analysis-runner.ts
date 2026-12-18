import { z } from 'zod';
import type { Snapshot } from '@narys/semantic-model';
import {
  type AnalysisLimitation,
  type CanonicalAnalysisJobs,
  type CanonicalJobEvidence,
  ExtractionPhase,
  ExtractionRun,
  type ManagedSemanticDiagnostic,
  type ManagedSemanticDiscovery,
  ManagedSemanticFailure,
  type ManagedSemanticInputs,
  type ManagedSemanticOutcome,
  type OntologyModule,
  SEMANTIC_FINDINGS_VERSION,
  type SirJob,
  SirRevisionDeclarations,
  type WorkflowEvidencePolicy,
} from '../../semantic-model/index';

import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';

import type { SirDraft } from '@narys/semantic-model/domain/sir-draft';

import type { SirOntologyAdmission } from '@narys/semantic-model/domain/sir-snapshot';
import type { PinnedSourceReader } from '@narys/semantic-model/domain/source-evidence';
import { RetainedSourceEvidence } from '@narys/semantic-model/domain/retained-source-evidence';

import {
  type AnalysisRunReference,
  type ArtifactDigest,
  type PinnedSourceCodeRepositorySource,
  PinnedSourceTemporarilyUnavailable,
} from '@narys/shared/architecture';

import type { RepositoryInvestigation } from './repository-investigation';
import { CanonicalSemanticAdmission } from './canonical-semantic-admission';

const receiptSchema = z.strictObject({
  version: z.literal(SEMANTIC_FINDINGS_VERSION),
  sessionId: z.string().min(1),
  environmentId: z.string().min(1),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  stageBeforeTurn: z.boolean(),
});

interface CanonicalAnalysisDependencies {
  readonly source: PinnedSourceCodeRepositorySource;
  readonly authorize: (run: AnalysisRunReference, signal: AbortSignal) => Promise<void>;
  readonly investigation: RepositoryInvestigation;
  readonly structure: (
    origin: SourceOrigin,
    source: ReadonlyMap<string, Uint8Array>,
    startedAt: string,
    inventoryPaths: readonly string[],
    workspaceRoots: readonly string[],
  ) => SirDraft;
  readonly workflowEvidence: (
    origin: SourceOrigin,
    source: PinnedSourceReader,
  ) => WorkflowEvidencePolicy;
  readonly sessions: ManagedSemanticDiscovery;
  readonly validate: (candidate: Snapshot, draft?: SirDraft) => void;
  readonly ontology: SirOntologyAdmission;
  readonly investigable: readonly OntologyModule[];
  readonly artifacts: { write(bytes: Uint8Array): Promise<ArtifactDigest> };
  readonly jobs: CanonicalAnalysisJobs;
  readonly model: string;
  readonly accessDenied?: (error: unknown) => boolean;
  readonly persistenceUnavailable?: (error: unknown) => boolean;
}

type TerminalDiscovery = Exclude<ManagedSemanticOutcome, { kind: 'waiting' }>;

/** Coordinates two independent producers and the existing, fenced canonical admission path. */
export class CanonicalAnalysisRunner {
  readonly #admission: CanonicalSemanticAdmission;
  readonly #deps: CanonicalAnalysisDependencies;

  public constructor(deps: CanonicalAnalysisDependencies) {
    this.#deps = deps;

    this.#admission = new CanonicalSemanticAdmission(deps);
  }

  public async advance(job: SirJob, run: AnalysisRunReference, signal: AbortSignal): Promise<void> {
    if (job.workspaceId !== run.workspaceId || job.revision !== run.source.commit)
      throw new Error('Analysis job does not match the authorized revision');
    const origin = { repository: run.source.sourceCodeRepository.id, revision: run.source.commit };
    const extraction = ExtractionRun.start({
      runId: run.runId,
      workspaceId: job.workspaceId,
      origin,
      publicationGeneration: job.submission === null ? job.generation : job.submissionGeneration,
    });
    const authorize = (requestSignal: AbortSignal) => this.#deps.authorize(run, requestSignal);
    let evidence: CanonicalJobEvidence = { plannedScopes: [], scopes: [], architecture: [] };
    try {
      await authorize(signal);
      const receipt =
        job.receipt === null ? undefined : receiptSchema.parse(JSON.parse(job.receipt));
      if (receipt !== undefined && receipt.fingerprint !== job.submission)
        throw new AnalysisFailure('submission-identity-mismatch');
      let terminal: TerminalDiscovery | undefined;
      if (receipt !== undefined && !receipt.stageBeforeTurn) {
        const observed = await this.#observe(receipt, authorize, signal);
        if (observed.kind === 'waiting') {
          await this.#deps.jobs.defer(job, null, Date.now());
          return;
        }
        terminal = observed;
      }

      extraction.beginInventory();
      const inventory = await this.#deps.source.inventory(run, signal);
      const entries = await this.#deps.source.readInventory(run, inventory, signal);
      extraction.completeInventory(inventory);
      evidence = { ...evidence, inventory: { digest: inventory, trackedEntries: entries.length } };
      const prepared = await this.#deps.investigation.prepare({ run, inventory, entries, signal });
      const { scope } = prepared;
      if (scope !== undefined) {
        const digest = await this.#deps.artifacts.write(
          CanonicalIdentity.jsonBytes({
            version: 'narys-investigation-scope/v1',
            runId: run.runId,
            workspaceId: run.workspaceId,
            repositoryId: origin.repository,
            revision: origin.revision,
            inventoryDigest: inventory,
            scope,
          }),
        );
        evidence = {
          ...evidence,
          plannedScopes: scope.planned,
          sourceScope: {
            digest,
            includedFiles: scope.included.length,
            excludedEntries: scope.excluded.length,
          },
        };
      }
      if (prepared.kind === 'unavailable') throw new AnalysisFailure(prepared.reason);
      const input = {
        identity: prepared.identity,
        files: prepared.files,
        authorize,
        ...(job.submission === null ? {} : { recoverSubmission: job.submission }),
        rememberSubmission: (fingerprint: string) =>
          this.#deps.jobs.submitting(job, fingerprint, Date.now(), evidence),
      };
      if (receipt?.stageBeforeTurn) {
        const staged = await this.#discover(() =>
          this.#deps.sessions.stage(receipt, input, signal),
        );
        if (typeof staged === 'string') {
          await this.#deps.jobs.defer(
            job,
            staged === 'submitted' ? JSON.stringify({ ...receipt, stageBeforeTurn: false }) : null,
            Date.now(),
          );
          return;
        }
        terminal = { kind: 'unavailable', diagnostic: staged };
      }

      extraction.beginStructuralAnalysis();
      const startedAt = new Date(job.createdAt).toISOString();
      const structuralStart = performance.now();
      const structure = this.#deps.structure(
        origin,
        prepared.source,
        startedAt,
        entries.map(({ path }) => path),
        prepared.scope.planned,
      );
      evidence = { ...evidence, structuralMilliseconds: performance.now() - structuralStart };
      extraction.completeStructuralAnalysis(
        structure.candidate().snapshotId.slice('urn:narys:sir:snapshot:'.length),
      );
      if (!(await this.#renew(job, signal))) return;
      extraction.beginSemanticEnrichment();
      if (receipt === undefined) {
        const opened = await this.#discover(() => this.#deps.sessions.start(input, signal));
        if ('sessionId' in opened) {
          await this.#deps.jobs.defer(job, JSON.stringify(opened), Date.now());
          return;
        }
        terminal = { kind: 'unavailable', diagnostic: opened };
      }
      if (terminal?.kind === 'completed' && receipt !== undefined) {
        const mismatch = await this.#discover(() =>
          this.#deps.sessions.verifyInputs(receipt, input, signal),
        );
        if (mismatch !== undefined) terminal = { kind: 'unavailable', diagnostic: mismatch };
      }
      if (terminal === undefined) throw new AnalysisFailure('semantic-observation-missing');
      const semantic = await this.#admission.reconcile(terminal, prepared, structure, extraction, {
        origin,
        startedAt,
        fingerprint: receipt?.fingerprint ?? CanonicalIdentity.sha256(run.runId),
        ...(evidence.sourceScope === undefined
          ? {}
          : { sourceScopeDigest: evidence.sourceScope.digest }),
      });
      evidence = { ...evidence, ...semantic.evidence };
      if (!(await this.#renew(job, signal))) return;
      const snapshot = await this.#admission.admit(
        semantic.draft,
        semantic.reproduce,
        prepared,
        extraction,
        origin,
      );
      const retained = RetainedSourceEvidence.capture(snapshot.serialize(), {
        read: (sourceOrigin, path) =>
          sourceOrigin.repository === origin.repository && sourceOrigin.revision === origin.revision
            ? prepared.source.get(path)
            : undefined,
      });
      await authorize(signal);
      if (!(await this.#renew(job, signal))) return;
      await this.#deps.jobs.publish(
        job,
        snapshot,
        SirRevisionDeclarations.collect(snapshot.serialize(), prepared.source, {
          digest: inventory,
          entries,
        }),
        Date.now(),
        extraction,
        evidence,
        retained,
      );
    } catch (error) {
      if (signal.aborted || this.#deps.persistenceUnavailable?.(error)) throw error;
      if (
        error instanceof PinnedSourceTemporarilyUnavailable ||
        (error instanceof ManagedSemanticFailure && error.diagnostic.certainty === 'uncertain')
      ) {
        await this.#deps.jobs.defer(job, null, Date.now());
        return;
      }
      const failure = this.#failure(error, extraction.status().phase);
      extraction.fail(failure);
      await this.#deps.jobs.fail(job, failure.code, Date.now(), {
        extraction: extraction.status(),
        evidence,
      });
    }
  }

  // Renew only after measurable progress. Stalled or crashed workers still expire.
  async #renew(job: SirJob, signal: AbortSignal): Promise<boolean> {
    signal.throwIfAborted();
    const current = await this.#deps.jobs.renew(job, Date.now());
    signal.throwIfAborted();
    return current;
  }

  async #observe(
    receipt: z.infer<typeof receiptSchema>,
    authorize: ManagedSemanticInputs['authorize'],
    signal: AbortSignal,
  ): Promise<ManagedSemanticOutcome> {
    const result = await this.#discover(() =>
      this.#deps.sessions.observe(receipt, authorize, signal),
    );
    return 'kind' in result ? result : { kind: 'unavailable', diagnostic: result };
  }

  async #discover<Value>(action: () => Promise<Value>): Promise<Value | ManagedSemanticDiagnostic> {
    try {
      return await action();
    } catch (error) {
      if (!(error instanceof ManagedSemanticFailure) || error.diagnostic.certainty === 'uncertain')
        throw error;
      return error.diagnostic;
    }
  }

  #failure(error: unknown, phase: ExtractionPhase): AnalysisLimitation {
    if (this.#deps.accessDenied?.(error) === true)
      return {
        code: 'source-access-denied',
        detail: 'Repository access could not be established.',
      };
    if (error instanceof AnalysisFailure)
      return {
        code: error.message,
        detail: 'The analysis could not establish the authorized source scope.',
      };
    return {
      code:
        phase === ExtractionPhase.CandidateReady
          ? 'mandatory-admission-failed'
          : phase === ExtractionPhase.Admitted
            ? 'canonical-publication-failed'
            : 'canonical-analysis-failed',
      detail: 'The analysis could not complete its current phase.',
    };
  }
}

class AnalysisFailure extends Error {}
