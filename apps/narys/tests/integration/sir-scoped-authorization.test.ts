import { describe, expect, it } from 'vitest';
import { SirProjection } from '@narys/projection/engine';
import { SirInspector, VerifiedStructureSelection } from '@narys/projection/inspector';
import pins from '@narys/projection/scoped-policy-pins.json';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import { VerifiedStructureFacts } from '@narys/projection/structural-projection-read';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';
import { PostgresStructureReads } from '../../src/feature/semantic-model/infrastructure/persistence/postgres-structure-reads';
import { AuthHandoffFixture } from '../support/auth-handoff-fixture';
import { PostgresTestDatabase } from '../support/postgres-test-database';
import { ScopedStructureFixture } from '../support/scoped-structure-fixture';

describe.skipIf(
  !process.env.NARYS_TEST_DATABASE_URL ||
    !process.env.NARYS_JENA_BIN ||
    !process.env.NARYS_SIR_ONTOLOGY_DIR,
)('restricted authorization handoff projection', () => {
  it('serves both source-defined decisions and verifies the selected gate citation', async () => {
    const { workspaceId } = ScopedStructureFixture;
    const { origin, files, source } = AuthHandoffFixture;
    const admitted = await ScopedStructureFixture.admitted(
      files,
      origin,
      (draft) => AuthHandoffFixture.attach(draft, origin, true).draft,
    );
    const canonical = admitted.serialize();
    const claim = canonical.records.find(
      (row) => row.kind === RecordKinds.AuthBackendBridge.AuthHandoffAssessment,
    );
    const operation =
      claim?.extensions?.[ExtensionFields.AuthBackendBridge.AssessedHttpOperation]?.[0];
    const evidenceId = claim?.extensions?.[ExtensionFields.AuthBackendBridge.AuthPathEvidence]?.[0];
    if (claim === undefined || operation === undefined || evidenceId === undefined)
      throw new Error('Missing admitted authorization premises.');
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
          anchor: { kind: 'record', recordId: operation },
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
        if (scene.kind !== 'graph') throw new Error('Missing mounted operation graph.');
        const edges = scene.edges.filter(
          (candidate) => candidate.kind === 'relation' && candidate.family === 'authorization',
        );
        expect(edges).toHaveLength(2);
        const evidence = new PinnedEvidence(EvidenceRevisions.create(origin, []), source);
        const complete = new SirInspector(canonical, scene, evidence);
        const outcomes: string[] = [];
        for (const edge of edges) {
          const common = {
            schemaVersion: scene.schemaVersion,
            snapshotId: canonical.snapshotId,
            sceneId: scene.sceneId,
            selection: { kind: 'edge', id: edge.id },
          } as const;
          const requests = [
            { ...common, section: 'overview' },
            {
              ...common,
              section: 'source',
              citation: { kind: 'record', recordId: claim.id },
              evidenceId,
            },
          ] as const;
          for (const inspection of requests) {
            const selected = await VerifiedStructureSelection.collect(
              reader,
              proved.value,
              scene,
              inspection,
              budget,
            );
            if (selected.kind !== 'ready') throw new Error(selected.reason);
            const response = SirInspector.forStructure(selected.value, evidence).inspect(
              inspection,
            );
            expect(response).toEqual(complete.inspect(inspection));
            if (response.section === 'overview') {
              const authorization = response.data.authorization ?? [];
              expect(authorization).toHaveLength(1);
              for (const decision of authorization) {
                expect(decision.permission).toBe('configure');
                expect(decision.conditions).toHaveLength(1);
                outcomes.push(decision.outcome);
              }
            } else
              expect(response).toMatchObject({
                data: { status: 'verified', location: { startLine: 7 } },
              });
          }
        }
        return { kind: 'ready', value: outcomes.sort() } as const;
      });
      expect(read).toEqual({ kind: 'ready', value: ['allow', 'deny'] });
    } finally {
      await connection.close();
      await database.close();
    }
  });
});
