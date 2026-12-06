import type {
  CanonicalJobEvidence,
  SirJob,
} from '../../../worker/src/feature/semantic-model/application/canonical-analysis-jobs';
import { SemanticBindingService } from '../../../worker/src/feature/semantic-model/application/semantic-binding';
import { SEMANTIC_FINDINGS_VERSION } from '../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/workspace/semantic-model/domain/canonical-identity';
import { ExtractionRun } from '../../../worker/src/feature/semantic-model/domain/extraction-run';
import { SirDraft } from '@narys/workspace/semantic-model/domain/sir-draft';
import type { SirSnapshot } from '@narys/workspace/semantic-model/domain/sir-snapshot';

/** Provides one checked architecture finding for tests of the real first-map gate. */
export class CanonicalPublicationFixture {
  static withArchitecture(
    draft: SirDraft,
    origin: SourceOrigin,
    path: string,
    bytes: Uint8Array,
  ): SirDraft {
    const structure = draft.candidate();
    const span = { path, range: { kind: 'lines' as const, startLine: 1, endLine: 1 } };
    return new SemanticBindingService({
      origin,
      structure,
      source: { read: (_origin, name) => (name === path ? bytes : undefined) },
      producer: {
        id: 'checked-publication-fixture',
        producer: 'checked-publication-fixture',
        producerVersion: '1',
        inputSha256: CanonicalIdentity.sha256(bytes),
        startedAt: '2026-12-05T00:00:00Z',
      },
    }).bind({
      runId: 'checked-publication-fixture',
      version: SEMANTIC_FINDINGS_VERSION,
      federationSha256: structure.ontology.federationSha256,
      ontologySelection: [{ module: 'software', applicability: 'applicable', evidence: [span] }],
      findings: [
        {
          id: 'system',
          kind: 'system-purpose',
          name: 'Repository',
          purpose: 'Provide the source-defined repository behavior.',
          basis: 'inferred',
          evidence: [span],
        },
      ],
    }).draft;
  }

  static admitted(job: SirJob, snapshot: SirSnapshot, inventory: string, trackedEntries = 1) {
    const data = snapshot.serialize();
    const revision = snapshot.record(data.sourceRevisionId);
    if (revision?.kind !== 'SourceRevision') throw new Error('Missing fixture revision');
    const extraction = ExtractionRun.start({
      runId: `${job.workspaceId}/${job.revision}`,
      workspaceId: job.workspaceId,
      publicationGeneration: job.generation,
      origin: { repository: revision.repositoryIdentifier, revision: revision.revisionIdentifier },
    });
    extraction.beginInventory();
    extraction.completeInventory(inventory);
    extraction.beginStructuralAnalysis();
    extraction.completeStructuralAnalysis(CanonicalIdentity.sha256('fixture-structure'));
    extraction.beginSemanticEnrichment();
    extraction.recordSemanticArtifact(CanonicalIdentity.sha256('fixture-findings'));
    extraction.completeSemanticEnrichment();
    extraction.beginReconciliation();
    extraction.registerCandidate(SirDraft.reconstruct(data));
    extraction.recordAdmission(snapshot);
    const evidence = {
      inventory: { digest: inventory, trackedEntries },
      plannedScopes: ['.'],
      scopes: [{ scope: '.', result: 'checked' }],
      architecture: data.records.flatMap((record) => (record.kind === 'System' ? [record.id] : [])),
    } satisfies CanonicalJobEvidence;
    return { extraction, evidence };
  }
}
