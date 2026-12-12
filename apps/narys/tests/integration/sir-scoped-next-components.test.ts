import type { SirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import { describe, expect, it } from 'vitest';
import type { RecordId, RecordKind, SirRecord } from '@narys/semantic-model';
import { SirProjection } from '@narys/projection/engine';
import { SirInspector, VerifiedStructureSelection } from '@narys/projection/inspector';
import pins from '@narys/projection/scoped-policy-pins.json';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import { VerifiedStructureFacts } from '@narys/projection/structural-projection-read';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import mapping from '@narys/semantic-model/admission-mapping.json';
import { SourceCoordinates } from '../../../../packages/semantic-model/executable/src/identity';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import {
  AdmissionFields,
  ExtensionFields,
  FacetKinds,
  RecordKinds,
} from '@narys/semantic-model/vocabulary';
import { SemanticContributions } from '../../../worker/src/feature/semantic-model/domain/semantic-contributions';
import { PostgresStructureReads } from '../../src/feature/semantic-model/infrastructure/persistence/postgres-structure-reads';
import { PostgresTestDatabase } from '../support/postgres-test-database';
import { ScopedStructureFixture } from '../support/scoped-structure-fixture';

const page = 'src/app/page.tsx';
const panel = 'src/panel.tsx';
const packageFile = 'package.json';
const files = new Map([
  [packageFile, Buffer.from('{"dependencies":{"next":"16.0.0"}}')],
  [
    page,
    Buffer.from(
      'import { Panel } from "../panel";\nexport default function Page() { return <Panel />; }\n',
    ),
  ],
  [panel, Buffer.from('"use client";\nexport function Panel() { return <div>Sample</div>; }\n')],
]);

class NextComponentFixture {
  private constructor() {}

  public static async admitComponentUse(this: void): Promise<SirSnapshot> {
    const { origin } = ScopedStructureFixture;
    return ScopedStructureFixture.admitted(files, origin, (draft) => {
      const snapshot = draft.candidate();
      const reference = snapshot.records.find(
        (row) =>
          row.kind === RecordKinds.WrittenModuleReference && row.writtenLocalName === 'Panel',
      );
      if (reference?.kind !== RecordKinds.WrittenModuleReference)
        throw new Error('Missing compiled import.');
      const resolution = snapshot.records.find(
        (row) =>
          row.kind === RecordKinds.ModuleReferenceResolution && row.referenceId === reference.id,
      );
      if (
        resolution?.kind !== RecordKinds.ModuleReferenceResolution ||
        resolution.locatedModuleId === undefined
      )
        throw new Error('Missing the compiler resolution for Panel.');
      const writer = new SemanticContributions(snapshot, origin, {
        id: 'checked-component-case',
        producer: 'checked-component-case',
        producerVersion: '1',
        inputSha256: CanonicalIdentity.sha256(page),
        startedAt: '2026-12-05T00:00:00.000Z',
      });
      const span = (path: string, line: number) => {
        const bytes = files.get(path);
        if (bytes === undefined) throw new Error('Missing fixture source.');
        return writer.evidence({
          path,
          startLine: line,
          endLine: line,
          ...SourceCoordinates.range(bytes, line, line),
        });
      };
      const basis = <K extends RecordKind>(
        kind: K,
        evidenceIds: readonly RecordId<typeof RecordKinds.SourceSpan>[],
      ) => {
        const identity = {
          policy: 'contextual-finding',
          key: CanonicalIdentity.tuple([kind, ...evidenceIds]),
        } as const;
        return { kind, id: CanonicalIdentity.recordId<K>(origin, identity), identity, evidenceIds };
      };
      const add = <K extends RecordKind>(
        record: SirRecord & { readonly kind: K; readonly id: RecordId<K> },
      ): RecordId<K> => {
        writer.record(record, { basis: 'source-supported', evidenceIds: record.evidenceIds });
        return record.id;
      };
      const config = span(packageFile, 1);
      const application = add({
        ...basis(RecordKinds.Application, [config]),
        facets: [{ kind: FacetKinds.Backend.HttpBackendApplication, evidenceIds: [config] }],
      });
      const definition = span(panel, 2);
      const entry = add({
        ...basis(RecordKinds.NextjsAppRouter.ClientEntry, [definition]),
        extensions: {
          [ExtensionFields.NextjsAppRouter.EntryModule]: [resolution.locatedModuleId],
          [ExtensionFields.NextjsAppRouter.EntryExportName]: ['Panel'],
          [ExtensionFields.NextjsAppRouter.CheckedApplication]: [application],
          [ExtensionFields.NextjsAppRouter.ClientDirectiveEvidence]: [span(panel, 1)],
        },
      });
      const checkedResolution = add({
        ...resolution,
        ...basis(RecordKinds.ModuleReferenceResolution, [span(page, 1), definition]),
        extensions: { [ExtensionFields.NextjsAppRouter.CheckedApplication]: [application] },
      });
      const render = span(page, 2);
      add({
        ...basis(RecordKinds.NextjsAppRouter.ComponentUse, [render]),
        extensions: {
          [ExtensionFields.NextjsAppRouter.WrittenComponentName]: ['Panel'],
          [ExtensionFields.NextjsAppRouter.ComponentReference]: [reference.id],
          [ExtensionFields.NextjsAppRouter.FirstResolution]: [checkedResolution],
          [ExtensionFields.NextjsAppRouter.ResolvedClientEntry]: [entry],
        },
      });
      const { snapshotId: previous, ...described } = writer
        .finish({
          ...snapshot.ontology,
          modules: [
            ...new Set([
              ...snapshot.ontology.modules,
              'backend',
              'frontend',
              'nextjs_app_router',
            ] as const),
          ].sort(),
        })
        .candidate();
      // The test observes the imported binding in the JSX expression in the pinned page.
      const usePredicate = mapping.fields.find(
        ({ path }) => path === AdmissionFields.ModuleReferenceUsage,
      )?.predicate;
      if (usePredicate === undefined) throw new Error('Missing registered module use predicate.');
      const checked = {
        ...described,
        records: described.records.map((record) =>
          record.id === reference.id ? { ...reference, moduleReferenceUsage: 'value' } : record,
        ),
        provenance: {
          ...described.provenance,
          facts: [
            ...described.provenance.facts,
            {
              subjectId: reference.id,
              predicateIri: usePredicate,
              object: {
                kind: 'literal',
                datatype: 'http://www.w3.org/2001/XMLSchema#string',
                value: 'value',
              },
              supports: [
                {
                  runId: 'checked-component-case',
                  basis: 'source-supported',
                  evidenceIds: [...reference.evidenceIds, render],
                },
              ],
            },
          ],
        },
      };
      const snapshotId = CanonicalIdentity.snapshotId(checked);
      if (snapshotId === previous)
        throw new Error('Value evidence did not change the checked snapshot.');
      return SirDraft.reconstruct(
        new SirSnapshotSchema().payload({
          ...checked,
          snapshotId,
        }),
      );
    });
  }
}

describe.skipIf(
  !process.env.NARYS_TEST_DATABASE_URL ||
    !process.env.NARYS_JENA_BIN ||
    !process.env.NARYS_SIR_ONTOLOGY_DIR,
)('restricted Next.js component use projection', () => {
  it('serves the same source-checked use as the complete snapshot', async () => {
    const { workspaceId, origin } = ScopedStructureFixture;
    const admitted = await NextComponentFixture.admitComponentUse();
    const canonical = admitted.serialize();
    const claim = canonical.records.find(
      (row) => row.kind === RecordKinds.NextjsAppRouter.ComponentUse,
    );
    const reference = canonical.records.find(
      (row) => row.kind === RecordKinds.WrittenModuleReference && row.writtenLocalName === 'Panel',
    );
    const entry = canonical.records.find(
      (row) => row.kind === RecordKinds.NextjsAppRouter.ClientEntry,
    );
    const evidenceId = claim?.evidenceIds[0];
    const targetId =
      entry?.kind === RecordKinds.NextjsAppRouter.ClientEntry
        ? entry.extensions?.[ExtensionFields.NextjsAppRouter.EntryModule]?.[0]
        : undefined;
    if (
      claim === undefined ||
      evidenceId === undefined ||
      targetId === undefined ||
      reference?.kind !== RecordKinds.WrittenModuleReference
    )
      throw new Error('Missing the checked component use.');
    const database = await PostgresTestDatabase.create();
    const connection = PostgresDatabase.open(await database.scopedReaderConnection());
    try {
      await ScopedStructureFixture.publish(database.db, admitted);
      const store = new PostgresStructureReads(connection.db, new SirSnapshotSchema());
      await store.requireReadPrivileges();
      const wire = new ScopedProjectionWire();
      const budget = ScopedStructureFixture.budget();
      const snapshot = await store.resolve(workspaceId, canonical.snapshotId, budget);
      if (snapshot.kind !== 'ready') throw new Error(snapshot.reason);
      const request = wire.request({
        schemaVersion: pins.version,
        scope: {
          snapshotId: canonical.snapshotId,
          anchor: { kind: 'record', recordId: reference.moduleId },
          lens: 'structure',
          perspective: 'architecture',
          context: { kind: 'contextless' },
          route: [],
          policyVersion: pins.version,
          policyDigest: pins.policyDigest,
        },
        detail: 'overview',
        mode: 'architecture',
        budget: { maxPrimary: 12, maxNodes: 24, maxEdges: 48 },
        expandedNodeIds: [],
      });
      const read = await store.read(snapshot.value, budget, async (reader) => {
        const proved = await VerifiedStructureFacts.collect(reader, request, budget);
        if (proved.kind !== 'ready') throw new Error(proved.reason);
        const scene = wire.scene(
          SirProjection.forScopedRequest(proved.value, request, 'admitted').scene(request),
        );
        expect(scene).toEqual(
          wire.scene(SirProjection.forScopedRequest(canonical, request, 'admitted').scene(request)),
        );
        if (scene.kind !== 'graph') throw new Error('Missing page graph.');
        const edge = scene.edges.find(
          (candidate) =>
            candidate.kind === 'relation' && candidate.family === 'framework-reference',
        );
        if (edge === undefined) throw new Error('Missing the checked relationship.');
        expect(edge).toMatchObject({
          contributions: [
            { sourceId: reference.moduleId, targetId, witness: { recordId: claim.id } },
          ],
        });
        const inspection = {
          schemaVersion: scene.schemaVersion,
          snapshotId: canonical.snapshotId,
          sceneId: scene.sceneId,
          selection: { kind: 'edge', id: edge.id },
          section: 'source',
          citation: { kind: 'record', recordId: claim.id },
          evidenceId,
        } as const;
        const selected = await VerifiedStructureSelection.collect(
          reader,
          proved.value,
          scene,
          inspection,
          budget,
        );
        if (selected.kind !== 'ready') throw new Error(selected.reason);
        const evidence = new PinnedEvidence(EvidenceRevisions.create(origin, []), {
          read: (_origin, name) => files.get(name),
        });
        const response = SirInspector.forStructure(selected.value, evidence).inspect(inspection);
        expect(response).toEqual(new SirInspector(canonical, scene, evidence).inspect(inspection));
        expect(response).toMatchObject({
          data: { status: 'verified', location: { path: page, startLine: 2 } },
        });
        return { kind: 'ready', value: true } as const;
      });
      expect(read).toEqual({ kind: 'ready', value: true });
    } finally {
      await connection.close();
      await database.close();
    }
  });
});
