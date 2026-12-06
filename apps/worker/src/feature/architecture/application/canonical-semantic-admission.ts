import type { AnalysisRun, RecordId, SirRecord, Snapshot } from '@narys/sir';
import type { ArtifactDigest } from '@narys/workspace/architecture/application/repository-analysis-contract';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/workspace/semantic-model/domain/canonical-identity';
import type { SirDraft } from '@narys/workspace/semantic-model/domain/sir-draft';
import {
  SirSnapshot,
  type SirOntologyAdmission,
} from '@narys/workspace/semantic-model/domain/sir-snapshot';
import type { PinnedSourceReader } from '@narys/workspace/semantic-model/domain/source-evidence';
import type { CanonicalJobEvidence } from '../../semantic-model/application/canonical-analysis-jobs';
import type { ManagedSemanticOutcome } from '../../semantic-model/application/managed-semantic-discovery';
import {
  SemanticBindingService,
  type FindingDisposition,
} from '../../semantic-model/application/semantic-binding';
import {
  SEMANTIC_FINDINGS_VERSION,
  SemanticFindingsContract,
  type SemanticFindingsArtifact,
} from '../../semantic-model/contract/semantic-findings-contract';
import type { ExtractionRun, AnalysisLimitation } from '../../semantic-model/domain/extraction-run';
import type { OntologyModule } from '../../semantic-model/domain/ontology-selection';
import { SemanticContributions } from '../../semantic-model/domain/semantic-contributions';
import type { WorkflowEvidencePolicy } from '../../semantic-model/domain/workflow-evidence-policy';
import type { PreparedSemanticInvestigation } from './repository-investigation';

type TerminalDiscovery = Exclude<ManagedSemanticOutcome, { kind: 'waiting' }>;

/** Reconciles and verifies the canonical result before any workspace publication. */
export class CanonicalSemanticAdmission {
  constructor(
    private readonly deps: {
      readonly artifacts: { write(bytes: Uint8Array): Promise<ArtifactDigest> };
      readonly model: string;
      readonly investigable: readonly OntologyModule[];
      readonly workflowEvidence: (
        origin: SourceOrigin,
        source: PinnedSourceReader,
      ) => WorkflowEvidencePolicy;
      readonly validate: (candidate: Snapshot) => void;
      readonly ontology: SirOntologyAdmission;
    },
  ) {}

  async reconcile(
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
    artifact?: SemanticFindingsArtifact;
    dispositions?: readonly FindingDisposition[];
  }> {
    const base = structure.candidate();
    const source = CanonicalSemanticAdmission.reader(attempt.origin, prepared.source);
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
      ...(artifact === undefined ? {} : { artifact }),
      ...(initial === undefined ? {} : { dispositions: initial.dispositions }),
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

  async admit(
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
      {
        primary,
        dependencies: [],
        source: CanonicalSemanticAdmission.reader(primary, prepared.source),
      },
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

  static reader(origin: SourceOrigin, files: ReadonlyMap<string, Uint8Array>): PinnedSourceReader {
    return {
      read: (requested, path) =>
        requested.repository === origin.repository && requested.revision === origin.revision
          ? files.get(path)
          : undefined,
    };
  }
}
