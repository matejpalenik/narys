import type { RecordId } from '@narys/semantic-model';
import type {
  CanonicalJobEvidence,
  SirJob,
} from '../../../worker/src/feature/semantic-model/application/canonical-analysis-jobs';
import { SemanticBindingService } from '../../../worker/src/feature/semantic-model/application/semantic-binding';
import { SEMANTIC_FINDINGS_VERSION } from '../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import { ExtractionRun } from '../../../worker/src/feature/semantic-model/domain/extraction-run';
import { SemanticContributions } from '../../../worker/src/feature/semantic-model/domain/semantic-contributions';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import type { SirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';
import { HttpBrowserSourceFixture } from './http-browser-source-fixture';

/** Provides one checked architecture finding for tests of the real first-map gate. */
export class CanonicalPublicationFixture {
  public static withArchitecture(
    draft: SirDraft,
    origin: SourceOrigin,
    path: string,
    bytes: Uint8Array,
    systemName = 'Repository',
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
          name: systemName,
          purpose: 'Provide the source-defined repository behavior.',
          basis: 'inferred',
          evidence: [span],
        },
      ],
    }).draft;
  }

  /** Gives the real registered methods one displayed backend responsibility in the browser fixture. */
  public static withItemsApi(
    draft: SirDraft,
    origin: SourceOrigin,
  ): {
    readonly draft: SirDraft;
    readonly requestApplicationId: RecordId<typeof RecordKinds.Application>;
  } {
    const snapshot = draft.candidate();
    const { workspaceRoot, route, sources } = HttpBrowserSourceFixture;
    const records = new Map(snapshot.records.map((record) => [record.id, record]));
    const operations = snapshot.records.flatMap((record) =>
      record.kind === RecordKinds.Operation &&
      record.evidenceIds.some((id) => {
        const span = records.get(id);
        return span?.kind === RecordKinds.SourceSpan && span.path === workspaceRoot + route;
      })
        ? [record]
        : [],
    );
    const registrations = new Set(
      snapshot.associations.flatMap((association) =>
        association.kind === AssociationKinds.Backend.ExposesHttpOperation &&
        operations.some(({ id }) => id === association.targetId)
          ? [association.sourceId]
          : [],
      ),
    );
    const applications = new Set(
      snapshot.associations.flatMap((association) =>
        association.kind === AssociationKinds.Backend.HasRouteRegistration &&
        registrations.has(association.targetId)
          ? [association.sourceId]
          : [],
      ),
    );
    const [applicationId] = applications;
    if (applicationId === undefined || applications.size !== 1 || operations.length !== 2)
      throw new Error('Expected the checked application and both registered methods.');

    const identity = {
      policy: 'contextual-finding',
      key: CanonicalIdentity.tuple([applicationId, 'items-api']),
    } as const;
    const backendId = CanonicalIdentity.recordId<typeof RecordKinds.Component>(origin, identity);
    const writer = new SemanticContributions(snapshot, origin, {
      id: 'checked-items-api',
      producer: 'checked-items-api',
      producerVersion: '1',
      inputSha256: CanonicalIdentity.sha256(CanonicalIdentity.serialize(sources)),
      startedAt: '2026-12-05T00:00:00Z',
    });
    const support = {
      basis: 'source-supported',
      evidenceIds: operations.flatMap(({ evidenceIds }) => evidenceIds),
    } as const;
    writer.record(
      {
        id: backendId,
        identity,
        kind: RecordKinds.Component,
        descriptiveName: 'Items API',
        evidenceIds: support.evidenceIds,
      },
      support,
    );
    writer.associate(
      {
        id: CanonicalIdentity.associationId('StructuralPart', applicationId, backendId),
        kind: AssociationKinds.StructuralPart,
        sourceId: applicationId,
        targetId: backendId,
      },
      support,
    );
    for (const operation of operations) {
      writer.associate(
        {
          id: CanonicalIdentity.associationId('ExposesOperation', backendId, operation.id),
          kind: AssociationKinds.ExposesOperation,
          sourceId: backendId,
          targetId: operation.id,
        },
        { ...support, evidenceIds: operation.evidenceIds },
      );
    }
    return { draft: writer.finish(snapshot.ontology), requestApplicationId: applicationId };
  }

  public static admitted(
    job: SirJob,
    snapshot: SirSnapshot,
    inventory: string,
    trackedEntries = 1,
  ): { readonly extraction: ExtractionRun; readonly evidence: CanonicalJobEvidence } {
    const data = snapshot.serialize();
    const revision = snapshot.record(data.sourceRevisionId);
    if (revision?.kind !== RecordKinds.SourceRevision) throw new Error('Missing fixture revision');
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
      architecture: data.records.flatMap((record) =>
        record.kind === RecordKinds.System ? [record.id] : [],
      ),
    } satisfies CanonicalJobEvidence;
    return { extraction, evidence };
  }
}
