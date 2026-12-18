import type { AnalysisRun, RecordId, SirRecord, Snapshot } from '@narys/semantic-model';
import type { ArtifactDigest } from '@narys/shared/architecture';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import type { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { SirSnapshot, type SirOntologyAdmission } from '@narys/semantic-model/domain/sir-snapshot';
import type { PinnedSourceReader } from '@narys/semantic-model/domain/source-evidence';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import {
  type AnalysisLimitation,
  type CanonicalJobEvidence,
  type ExtractionRun,
  type FindingDisposition,
  type ManagedSemanticOutcome,
  type OntologyModule,
  SEMANTIC_FINDINGS_VERSION,
  SemanticBindingService,
  SemanticContributions,
  type SemanticFindingsArtifact,
  SemanticFindingsContract,
  type WorkflowEvidencePolicy,
} from '../../semantic-model/index';

import { InvestigationCoverage } from './investigation-coverage';
import type { PreparedSemanticInvestigation } from './repository-investigation';

type TerminalDiscovery = Exclude<ManagedSemanticOutcome, { kind: 'waiting' }>;

/** Reconciles and verifies the canonical result before any workspace publication. */
export class CanonicalSemanticAdmission {
  readonly #deps: {
    readonly artifacts: { write(bytes: Uint8Array): Promise<ArtifactDigest> };
    readonly model: string;
    readonly investigable: readonly OntologyModule[];
    readonly workflowEvidence: (
      origin: SourceOrigin,
      source: PinnedSourceReader,
    ) => WorkflowEvidencePolicy;
    readonly validate: (candidate: Snapshot, draft?: SirDraft) => void;
    readonly ontology: SirOntologyAdmission;
  };

  public constructor(deps: {
    readonly artifacts: { write(bytes: Uint8Array): Promise<ArtifactDigest> };
    readonly model: string;
    readonly investigable: readonly OntologyModule[];
    readonly workflowEvidence: (
      origin: SourceOrigin,
      source: PinnedSourceReader,
    ) => WorkflowEvidencePolicy;
    readonly validate: (candidate: Snapshot, draft?: SirDraft) => void;
    readonly ontology: SirOntologyAdmission;
  }) {
    this.#deps = deps;
  }

  public async reconcile(
    terminal: TerminalDiscovery,
    prepared: PreparedSemanticInvestigation,
    structure: SirDraft,
    extraction: ExtractionRun,
    attempt: {
      readonly origin: SourceOrigin;
      readonly startedAt: string;
      readonly fingerprint: string;
      readonly sourceScopeDigest?: string;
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
        ? await this.#deps.artifacts.write(terminal.findings)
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
      producerVersion: artifact === undefined ? '1' : this.#deps.model,
      startedAt: attempt.startedAt,
      inputSha256: CanonicalIdentity.sha256(attempt.fingerprint),
    };
    const binder = new SemanticBindingService({
      origin: attempt.origin,
      source,
      structure: base,
      producer,
      investigable: this.#deps.investigable,
      workflowEvidence: this.#deps.workflowEvidence(attempt.origin, source),
    });
    const initial = artifact === undefined ? undefined : binder.bind(artifact);
    const bindingDigest =
      initial === undefined || artifactDigest === undefined
        ? undefined
        : await this.#deps.artifacts.write(
            CanonicalIdentity.jsonBytes({
              version: SEMANTIC_FINDINGS_VERSION,
              findingsDigest: artifactDigest,
              dispositions: initial.dispositions,
            }),
          );
    const candidate =
      initial?.draft ?? this.#partial(structure, attempt.origin, producer, limitation);
    const bound =
      initial?.dispositions.flatMap((finding) =>
        finding.status === 'bound' ? [finding.recordId] : [],
      ) ?? [];
    const snapshot = candidate.candidate();
    const records = new Map<RecordId, SirRecord>(
      snapshot.records.map((record) => [record.id, record]),
    );
    const coverageDigest = await this.#deps.artifacts.write(
      CanonicalIdentity.jsonBytes(
        InvestigationCoverage.review({
          extraction: extraction.status(),
          scope: prepared.scope,
          sourceScopeDigest: attempt.sourceScopeDigest,
          structure: base,
          candidateId: snapshot.snapshotId,
          records,
          binding: initial,
          findingsDigest: artifactDigest,
          bindingDigest,
          limitationCode: limitation?.code,
        }),
      ),
    );
    const architecture = bound.filter((id) => {
      const kind = records.get(id)?.kind;
      return (
        kind === RecordKinds.System ||
        kind === RecordKinds.Application ||
        kind === RecordKinds.Component ||
        kind === RecordKinds.Operation
      );
    });
    return {
      draft: candidate,
      ...(artifact === undefined ? {} : { artifact }),
      ...(initial === undefined ? {} : { dispositions: initial.dispositions }),
      reproduce: () =>
        artifact === undefined
          ? this.#partial(structure, attempt.origin, producer, limitation)
          : binder.bind(artifact).draft,
      evidence: {
        architecture,
        scopes: this.#scopes(prepared, records, bound),
        coverageDigest,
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

  #partial(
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

  #scopes(
    prepared: PreparedSemanticInvestigation,
    records: ReadonlyMap<RecordId, SirRecord>,
    bound: readonly RecordId[],
  ): (
    | { scope: string; result: 'checked'; reason?: never }
    | { scope: string; result: 'gap'; reason: string }
  )[] {
    const paths = new Set<string>();
    for (const id of bound) {
      const record = records.get(id);
      for (const spanId of record?.evidenceIds ?? []) {
        const span = records.get(spanId);
        if (span?.kind === RecordKinds.SourceSpan) paths.add(span.path);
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

  public async admit(
    draft: SirDraft,
    reproduce: () => SirDraft,
    prepared: PreparedSemanticInvestigation,
    extraction: ExtractionRun,
    primary: SourceOrigin,
  ): Promise<SirSnapshot> {
    const root = extraction.registerCandidate(draft, 'native');
    const admitted = await SirSnapshot.admitNative(
      draft,
      root,
      {
        primary,
        dependencies: [],
        source: CanonicalSemanticAdmission.reader(primary, prepared.source),
      },
      this.#deps.ontology,
      {
        validate: (snapshot) => this.#deps.validate(snapshot, draft),
        reproduce: () => {
          const checked = reproduce();
          return { id: checked.assembly.id, snapshotId: checked.candidate().snapshotId };
        },
      },
    );
    extraction.recordAdmission(admitted);
    return admitted;
  }

  public static reader(
    origin: SourceOrigin,
    files: ReadonlyMap<string, Uint8Array>,
  ): PinnedSourceReader {
    return {
      read: (requested, path) =>
        requested.repository === origin.repository && requested.revision === origin.revision
          ? files.get(path)
          : undefined,
    };
  }
}
