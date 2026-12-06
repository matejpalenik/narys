import { z } from 'zod';
import type { AnalysisRun, RecordId, SirRecord, Snapshot } from '@narys/sir';
import type {
  CanonicalAnalysisJobs,
  CanonicalJobEvidence,
  SirJob,
} from '../../semantic-model/application/canonical-analysis-jobs';
import {
  type ManagedSemanticDiagnostic,
  type ManagedSemanticDiscovery,
  ManagedSemanticFailure,
  type ManagedSemanticInputs,
  type ManagedSemanticOutcome,
} from '../../semantic-model/application/managed-semantic-discovery';
import { SemanticBindingService } from '../../semantic-model/application/semantic-binding';
import {
  SEMANTIC_FINDINGS_VERSION,
  SemanticFindingsContract,
  type SemanticFindingsArtifact,
} from '../../semantic-model/contract/semantic-findings-contract';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/workspace/semantic-model/domain/canonical-identity';
import {
  ExtractionPhase,
  ExtractionRun,
  type AnalysisLimitation,
} from '../../semantic-model/domain/extraction-run';
import type { OntologyModule } from '../../semantic-model/domain/ontology-selection';
import { SemanticContributions } from '../../semantic-model/domain/semantic-contributions';
import type { SirDraft } from '@narys/workspace/semantic-model/domain/sir-draft';
import { SirRevisionDeclarations } from '../../semantic-model/domain/sir-revision-declarations';
import {
  SirSnapshot,
  type SirOntologyAdmission,
} from '@narys/workspace/semantic-model/domain/sir-snapshot';
import type { PinnedSourceReader } from '@narys/workspace/semantic-model/domain/source-evidence';
import type { WorkflowEvidencePolicy } from '../../semantic-model/domain/workflow-evidence-policy';
import {
  PinnedSourceTemporarilyUnavailable,
  type PinnedSourceCodeRepositorySource,
} from '@narys/workspace/architecture/application/pinned-repository-source';
import type {
  AnalysisRunReference,
  ArtifactDigest,
} from '@narys/workspace/architecture/application/repository-analysis-contract';
import type {
  PreparedSemanticInvestigation,
  RepositoryInvestigation,
} from './repository-investigation';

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
  ) => SirDraft;
  readonly workflowEvidence: (
    origin: SourceOrigin,
    source: PinnedSourceReader,
  ) => WorkflowEvidencePolicy;
  readonly sessions: ManagedSemanticDiscovery;
  readonly validate: (candidate: Snapshot) => void;
  readonly ontology: SirOntologyAdmission;
  readonly investigable: readonly OntologyModule[];
  readonly artifacts: { write(bytes: Uint8Array): Promise<ArtifactDigest> };
  readonly jobs: CanonicalAnalysisJobs;
  readonly model: string;
  readonly accessDenied?: (error: unknown) => boolean;
}

type TerminalDiscovery = Exclude<ManagedSemanticOutcome, { kind: 'waiting' }>;

/** Coordinates two independent producers and the existing, fenced canonical admission path. */
export class CanonicalAnalysisRunner {
  constructor(private readonly deps: CanonicalAnalysisDependencies) {}

  async advance(job: SirJob, run: AnalysisRunReference, signal: AbortSignal): Promise<void> {
    if (job.workspaceId !== run.workspaceId || job.revision !== run.source.commit)
      throw new Error('Analysis job does not match the authorized revision');
    const origin = { repository: run.source.sourceCodeRepository.id, revision: run.source.commit };
    const extraction = ExtractionRun.start({
      runId: run.runId,
      workspaceId: job.workspaceId,
      origin,
      publicationGeneration: job.submission === null ? job.generation : job.submissionGeneration,
    });
    const authorize = (requestSignal: AbortSignal) => this.deps.authorize(run, requestSignal);
    let evidence: CanonicalJobEvidence = { plannedScopes: [], scopes: [], architecture: [] };
    try {
      await authorize(signal);
      const receipt =
        job.receipt === null ? undefined : receiptSchema.parse(JSON.parse(job.receipt));
      if (receipt !== undefined && receipt.fingerprint !== job.submission)
        throw new AnalysisFailure('submission-identity-mismatch');
      let terminal: TerminalDiscovery | undefined;
      if (receipt !== undefined && !receipt.stageBeforeTurn) {
        const observed = await this.observe(receipt, authorize, signal);
        if (observed.kind === 'waiting') {
          this.deps.jobs.defer(job, null, Date.now());
          return;
        }
        terminal = observed;
      }

      extraction.beginInventory();
      const inventory = await this.deps.source.inventory(run, signal);
      const entries = await this.deps.source.readInventory(run, inventory, signal);
      extraction.completeInventory(inventory);
      evidence = { ...evidence, inventory: { digest: inventory, trackedEntries: entries.length } };
      const prepared = await this.deps.investigation.prepare({ run, inventory, entries, signal });
      const { scope } = prepared;
      if (scope !== undefined) {
        const digest = await this.deps.artifacts.write(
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
          this.deps.jobs.submitting(job, fingerprint, Date.now(), evidence),
      };
      if (receipt?.stageBeforeTurn) {
        const staged = await this.discover(() => this.deps.sessions.stage(receipt, input, signal));
        if (typeof staged === 'string') {
          this.deps.jobs.defer(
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
      const structure = this.deps.structure(
        origin,
        prepared.source,
        startedAt,
        entries.map(({ path }) => path),
      );
      evidence = { ...evidence, structuralMilliseconds: performance.now() - structuralStart };
      extraction.completeStructuralAnalysis(
        structure.candidate().snapshotId.slice('urn:narys:sir:snapshot:'.length),
      );
      extraction.beginSemanticEnrichment();
      if (receipt === undefined) {
        const opened = await this.discover(() => this.deps.sessions.start(input, signal));
        if ('sessionId' in opened) {
          this.deps.jobs.defer(job, JSON.stringify(opened), Date.now());
          return;
        }
        terminal = { kind: 'unavailable', diagnostic: opened };
      }
      if (terminal?.kind === 'completed' && receipt !== undefined) {
        const mismatch = await this.discover(() =>
          this.deps.sessions.verifyInputs(receipt, input, signal),
        );
        if (mismatch !== undefined) terminal = { kind: 'unavailable', diagnostic: mismatch };
      }
      if (terminal === undefined) throw new AnalysisFailure('semantic-observation-missing');
      const semantic = await this.reconcile(terminal, prepared, structure, extraction, {
        origin,
        startedAt,
        fingerprint: receipt?.fingerprint ?? CanonicalIdentity.sha256(run.runId),
      });
      evidence = { ...evidence, ...semantic.evidence };
      const snapshot = await this.admit(
        semantic.draft,
        semantic.reproduce,
        prepared,
        extraction,
        origin,
      );
      await authorize(signal);
      signal.throwIfAborted();
      this.deps.jobs.publish(
        job,
        snapshot,
        SirRevisionDeclarations.collect(snapshot.serialize(), prepared.source),
        Date.now(),
        extraction,
        evidence,
      );
    } catch (error) {
      if (signal.aborted) throw error;
      if (
        error instanceof PinnedSourceTemporarilyUnavailable ||
        (error instanceof ManagedSemanticFailure && error.diagnostic.certainty === 'uncertain')
      ) {
        this.deps.jobs.defer(job, null, Date.now());
        return;
      }
      const failure = this.failure(error, extraction.status().phase);
      extraction.fail(failure);
      this.deps.jobs.fail(job, failure.code, Date.now(), {
        extraction: extraction.status(),
        evidence,
      });
    }
  }

  private async observe(
    receipt: z.infer<typeof receiptSchema>,
    authorize: ManagedSemanticInputs['authorize'],
    signal: AbortSignal,
  ): Promise<ManagedSemanticOutcome> {
    const result = await this.discover(() =>
      this.deps.sessions.observe(receipt, authorize, signal),
    );
    return 'kind' in result ? result : { kind: 'unavailable', diagnostic: result };
  }

  private async discover<Value>(
    action: () => Promise<Value>,
  ): Promise<Value | ManagedSemanticDiagnostic> {
    try {
      return await action();
    } catch (error) {
      if (!(error instanceof ManagedSemanticFailure) || error.diagnostic.certainty === 'uncertain')
        throw error;
      return error.diagnostic;
    }
  }

  private async reconcile(
    terminal: TerminalDiscovery,
    prepared: PreparedSemanticInvestigation,
    structure: SirDraft,
    extraction: ExtractionRun,
    attempt: {
      readonly origin: SourceOrigin;
      readonly startedAt: string;
      readonly fingerprint: string;
    },
  ): Promise<{
    draft: SirDraft;
    reproduce: () => SirDraft;
    evidence: Partial<CanonicalJobEvidence>;
  }> {
    const base = structure.candidate();
    const source = this.reader(attempt.origin, prepared.source);
    const artifactDigest =
      terminal.kind === 'completed'
        ? await this.deps.artifacts.write(terminal.findings)
        : undefined;
    if (artifactDigest !== undefined) extraction.recordSemanticArtifact(artifactDigest);
    let artifact: SemanticFindingsArtifact | undefined;
    if (terminal.kind === 'completed') {
      try {
        artifact = SemanticFindingsContract.decode(terminal.findings, prepared.identity);
      } catch {
        artifact = undefined;
      }
    }
    const limitation: AnalysisLimitation | undefined =
      terminal.kind === 'unavailable'
        ? {
            code: terminal.diagnostic.code,
            detail: 'The managed semantic analysis ended before producing an admissible result.',
          }
        : artifact === undefined
          ? {
              code: 'semantic-artifact-invalid',
              detail: 'Semantic artifact validation rejected the provider output.',
            }
          : undefined;
    extraction.completeSemanticEnrichment(limitation);
    extraction.beginReconciliation();
    const runKey = Buffer.from(attempt.fingerprint, 'hex').toString('base64url');
    const producer: AnalysisRun = {
      id: `${artifact === undefined ? 'narys' : 'codex'}-${runKey}`,
      producer: artifact === undefined ? 'narys-extraction' : 'codex',
      producerVersion: artifact === undefined ? '1' : this.deps.model,
      startedAt: attempt.startedAt,
      inputSha256: CanonicalIdentity.sha256(attempt.fingerprint),
    };
    const binder = new SemanticBindingService({
      origin: attempt.origin,
      source,
      structure: base,
      producer,
      investigable: this.deps.investigable,
      workflowEvidence: this.deps.workflowEvidence(attempt.origin, source),
    });
    const initial = artifact === undefined ? undefined : binder.bind(artifact);
    const bindingDigest =
      initial === undefined || artifactDigest === undefined
        ? undefined
        : await this.deps.artifacts.write(
            CanonicalIdentity.jsonBytes({
              version: SEMANTIC_FINDINGS_VERSION,
              findingsDigest: artifactDigest,
              dispositions: initial.dispositions,
            }),
          );
    const candidate =
      initial?.draft ?? this.partial(structure, attempt.origin, producer, limitation);
    const bound =
      initial?.dispositions.flatMap((finding) =>
        finding.status === 'bound' ? [finding.recordId] : [],
      ) ?? [];
    const records = new Map<RecordId, SirRecord>(
      candidate.candidate().records.map((record) => [record.id, record]),
    );
    const architecture = bound.filter((id) => {
      const kind = records.get(id)?.kind;
      return (
        kind === 'System' || kind === 'Application' || kind === 'Component' || kind === 'Operation'
      );
    });
    return {
      draft: candidate,
      reproduce: () =>
        artifact === undefined
          ? this.partial(structure, attempt.origin, producer, limitation)
          : binder.bind(artifact).draft,
      evidence: {
        architecture,
        scopes: this.scopes(prepared, candidate, bound),
        ...(terminal.kind === 'unavailable' ? { provider: terminal.diagnostic } : {}),
        ...(terminal.kind === 'completed' && artifactDigest !== undefined
          ? {
              findings: {
                digest: artifactDigest,
                ...(bindingDigest === undefined ? {} : { bindingDigest }),
                count: artifact?.findings.length ?? 0,
                bound: initial?.dispositions.filter(({ status }) => status === 'bound').length ?? 0,
                withheld:
                  initial?.dispositions.filter(({ status }) => status === 'withheld').length ?? 0,
                turnId: terminal.turnId,
                usage: terminal.usage,
                consumedCents: terminal.consumedCents,
              },
            }
          : {}),
      },
    };
  }

  private partial(
    structure: SirDraft,
    origin: SourceOrigin,
    producer: AnalysisRun,
    limitation?: AnalysisLimitation,
  ): SirDraft {
    const base = structure.candidate();
    const writer = new SemanticContributions(base, origin, producer);
    writer.gap(limitation?.detail ?? 'Semantic discovery did not provide bindings.', []);
    return writer.finish(base.ontology);
  }

  private scopes(
    prepared: PreparedSemanticInvestigation,
    draft: SirDraft,
    bound: readonly RecordId[],
  ) {
    const records = new Map<RecordId, SirRecord>(
      draft.candidate().records.map((record) => [record.id, record]),
    );
    const paths = new Set<string>();
    for (const id of bound) {
      const record = records.get(id);
      for (const spanId of record?.evidenceIds ?? []) {
        const span = records.get(spanId);
        if (span?.kind === 'SourceSpan') paths.add(span.path);
      }
    }
    return prepared.scope.planned.map((scope) => {
      const inScope = (path: string) => scope === '.' || path.startsWith(`${scope}/`);
      return [...paths].some(inScope)
        ? { scope, result: 'checked' as const }
        : {
            scope,
            result: 'gap' as const,
            reason: prepared.scope.included.some(({ path }) => inScope(path))
              ? 'no-bound-semantic-knowledge'
              : 'no-authorized-source-in-scope',
          };
    });
  }

  private async admit(
    draft: SirDraft,
    reproduce: () => SirDraft,
    prepared: PreparedSemanticInvestigation,
    extraction: ExtractionRun,
    primary: SourceOrigin,
  ): Promise<SirSnapshot> {
    this.deps.validate(draft.candidate());
    extraction.registerCandidate(draft);
    const admitted = await SirSnapshot.admit(
      draft,
      { primary, dependencies: [], source: this.reader(primary, prepared.source) },
      this.deps.ontology,
      {
        verify: (snapshot) =>
          snapshot.snapshotId === reproduce().candidate().snapshotId
            ? Promise.resolve()
            : Promise.reject(new Error('Candidate differs from the authorized derivation')),
      },
    );
    extraction.recordAdmission(admitted);
    return admitted;
  }

  private reader(origin: SourceOrigin, files: ReadonlyMap<string, Uint8Array>): PinnedSourceReader {
    return {
      read: (requested, path) =>
        requested.repository === origin.repository && requested.revision === origin.revision
          ? files.get(path)
          : undefined,
    };
  }

  private failure(error: unknown, phase: ExtractionPhase): AnalysisLimitation {
    if (this.deps.accessDenied?.(error) === true)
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
