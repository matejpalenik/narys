import type { SirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import { describe, expect, it } from 'vitest';
import type { Association, RecordId, RecordKind, SirRecord } from '@narys/semantic-model';
import { SirProjection } from '@narys/projection/engine';
import { SirInspector, VerifiedStructureSelection } from '@narys/projection/inspector';
import pins from '@narys/projection/scoped-policy-pins.json';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import { VerifiedStructureFacts } from '@narys/projection/structural-projection-read';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import {
  AssociationKinds,
  ExtensionFields,
  FacetKinds,
  RecordKinds,
} from '@narys/semantic-model/vocabulary';
import { SourceCoordinates } from '../../../../packages/semantic-model/executable/src/identity';
import { SemanticContributions } from '../../../worker/src/feature/semantic-model/domain/semantic-contributions';
import { PostgresStructureReads } from '../../src/feature/semantic-model/infrastructure/persistence/postgres-structure-reads';
import { PostgresTestDatabase } from '../support/postgres-test-database';
import { ScopedStructureFixture } from '../support/scoped-structure-fixture';

const path = 'src/app/api/files/route.ts';
const sqlText = 'INSERT INTO files (name) VALUES (?)';
const bytes = Buffer.from(
  [
    'import { DatabaseSync } from "node:sqlite";',
    'const database = new DatabaseSync(":memory:");',
    'database.exec("CREATE TABLE files (name text)");',
    'function insertFile(name: string) {',
    `  return database.prepare("${sqlText}").run(name);`,
    '}',
    'export function POST() { return Response.json(insertFile("sample")); }',
  ].join('\n'),
);
const files = new Map([
  ['package.json', Buffer.from('{"dependencies":{"next":"16.0.0"}}')],
  [path, bytes],
]);
type AssociationEndpoints<A = Association> = A extends Association ? Omit<A, 'id'> : never;

class BackendSqlFixture {
  private constructor() {}

  /** Supplies checked assertions for the independent source used by the PostgreSQL test. */
  public static async admitWrite(this: void): Promise<SirSnapshot> {
    const { origin } = ScopedStructureFixture;
    return ScopedStructureFixture.admitted(files, origin, (draft) => {
      const snapshot = draft.candidate();
      const records = new Map(snapshot.records.map((record) => [record.id, record]));
      const writer = new SemanticContributions(snapshot, origin, {
        id: 'checked-write-case',
        producer: 'checked-write-case',
        producerVersion: '1',
        inputSha256: CanonicalIdentity.sha256(bytes),
        startedAt: '2026-12-05T00:00:00.000Z',
      });
      const span = (line: number) =>
        writer.evidence({
          path,
          startLine: line,
          endLine: line,
          ...SourceCoordinates.range(bytes, line, line),
        });
      const allocation = span(2);
      const definition = span(3);
      const statement = span(5);
      const dispatch = span(7);
      const allEvidence = [allocation, definition, statement, dispatch];
      const operation = snapshot.records.find(({ kind }) => kind === RecordKinds.Operation);
      const target = snapshot.records.find(
        (row) => row.kind === RecordKinds.Callable && row.callableName === 'insertFile',
      );
      const handler = snapshot.records.find(
        (row) => row.kind === RecordKinds.Callable && row.callableName === 'POST',
      );
      if (
        operation?.kind !== RecordKinds.Operation ||
        target?.kind !== RecordKinds.Callable ||
        handler?.kind !== RecordKinds.Callable
      )
        throw new Error('Missing compiled operation or callables.');
      const call = snapshot.records.find(
        (row) =>
          row.kind === RecordKinds.CallSite &&
          row.callerId === handler.id &&
          row.applicableBindingIds.some((id) => {
            const binding = records.get(id);
            return binding?.kind === RecordKinds.TargetBinding && binding.callableId === target.id;
          }),
      );
      if (call?.kind !== RecordKinds.CallSite)
        throw new Error('Missing the source call to insertFile.');
      const based = <K extends RecordKind>(
        kind: K,
        descriptiveName: string,
        evidenceIds = allEvidence,
      ) => {
        const identity = {
          policy: 'contextual-finding',
          key: CanonicalIdentity.tuple([kind, descriptiveName, ...evidenceIds]),
        } as const;
        return {
          id: CanonicalIdentity.recordId<K>(origin, identity),
          kind,
          identity,
          descriptiveName,
          evidenceIds,
        };
      };
      const add = <K extends RecordKind>(
        record: SirRecord & { readonly kind: K; readonly id: RecordId<K> },
      ): RecordId<K> => {
        writer.record(record, { basis: 'source-supported', evidenceIds: record.evidenceIds });
        return record.id;
      };
      const relate = (link: AssociationEndpoints) =>
        writer.associate(
          { ...link, id: CanonicalIdentity.associationId(link.kind, link.sourceId, link.targetId) },
          { basis: 'source-supported', evidenceIds: allEvidence },
        );
      const binding = add({
        ...based(RecordKinds.TargetBinding, 'Local insertFile implementation'),
        referenceId: call.targetReferenceId,
        callableId: target.id,
        bindingLevel: 'implementation',
      });
      const selected = add({
        ...based(RecordKinds.BehaviorPath, 'Insert the requested file'),
        callableId: handler.id,
        requiredTrueGuardIds: [],
        requiredFalseGuardIds: [],
        leadingCallSiteId: call.id,
        selectedBindingIds: [binding],
      });
      const handoff = add({
        ...based(RecordKinds.Backend.DataAccessHandoff, 'Insert the file in SQLite'),
        extensions: { [ExtensionFields.Backend.HandoffUsesBinding]: [binding] },
      });
      relate({
        kind: AssociationKinds.Backend.HasBehaviorPath,
        sourceId: operation.id,
        targetId: selected,
      });
      relate({
        kind: AssociationKinds.Backend.HasDataAccessHandoff,
        sourceId: selected,
        targetId: handoff,
      });
      const table = add({
        ...based(RecordKinds.SqlDatabase.Table, 'files', [definition]),
        extensions: { [ExtensionFields.SqlDatabase.DeclaredName]: ['files'] },
      });
      const database = add({
        ...based(RecordKinds.DataResource, 'SQLite file records', [allocation]),
        facets: [{ kind: FacetKinds.SqlDatabase.SqlDatabase, evidenceIds: [allocation] }],
      });
      const namespace = add({
        ...based(RecordKinds.SqlDatabase.SchemaNamespace, 'main', [definition]),
        extensions: { [ExtensionFields.SqlDatabase.DeclaredName]: ['main'] },
      });
      const schema = add(
        based(RecordKinds.SqlDatabase.SchemaDefinition, 'Create files', [definition]),
      );
      relate({
        kind: AssociationKinds.SqlDatabase.ContainsSchemaNamespace,
        sourceId: database,
        targetId: namespace,
      });
      relate({
        kind: AssociationKinds.SqlDatabase.ContainsSchemaObject,
        sourceId: namespace,
        targetId: table,
      });
      relate({
        kind: AssociationKinds.SqlDatabase.DefinesSchemaObject,
        sourceId: schema,
        targetId: table,
      });
      const reference = add({
        ...based(RecordKinds.SqlDatabase.TargetReference, 'files target', [statement, definition]),
        extensions: {
          [ExtensionFields.SqlDatabase.WrittenTargetExpression]: ['files'],
          [ExtensionFields.SqlDatabase.ResolvesTo]: [table],
        },
      });
      const sql = add(based(RecordKinds.SqlDatabase.SqlStatementDefinition, sqlText, [statement]));
      const effect = add({
        ...based(RecordKinds.SqlDatabase.StatementEffect, 'Insert a file', [statement]),
        extensions: {
          [ExtensionFields.SqlDatabase.ActionKind]: ['insert'],
          [ExtensionFields.SqlDatabase.ActionTargetReference]: [reference],
        },
      });
      relate({
        kind: AssociationKinds.SqlDatabase.SpecifiesStatementEffect,
        sourceId: sql,
        targetId: effect,
      });
      add({
        ...based(RecordKinds.BackendSqlBridge.WriteClaim, 'POST can insert a file'),
        extensions: {
          [ExtensionFields.BackendSqlBridge.BackendHandoff]: [handoff],
          [ExtensionFields.BackendSqlBridge.SqlWriteEffect]: [effect],
          [ExtensionFields.BackendSqlBridge.WritePathEvidence]: [dispatch],
          [ExtensionFields.BackendSqlBridge.SqlEffectEvidence]: [statement],
          [ExtensionFields.BackendSqlBridge.TableBindingEvidence]: [allocation, definition],
        },
      });
      return writer.finish({
        ...snapshot.ontology,
        modules: [
          ...new Set([...snapshot.ontology.modules, 'sql_database', 'backend_sql_bridge'] as const),
        ].sort(),
      });
    });
  }
}

describe.skipIf(
  !process.env.NARYS_TEST_DATABASE_URL ||
    !process.env.NARYS_JENA_BIN ||
    !process.env.NARYS_SIR_ONTOLOGY_DIR,
)('restricted SQL write projection', () => {
  it('serves the same source-checked claim from its operation and table', async () => {
    const { workspaceId, origin } = ScopedStructureFixture;
    const admitted = await BackendSqlFixture.admitWrite();
    const canonical = admitted.serialize();
    const operation = canonical.records.find(({ kind }) => kind === RecordKinds.Operation);
    const table = canonical.records.find(({ kind }) => kind === RecordKinds.SqlDatabase.Table);
    const claim = canonical.records.find(
      ({ kind }) => kind === RecordKinds.BackendSqlBridge.WriteClaim,
    );
    if (!operation || !table || claim?.kind !== RecordKinds.BackendSqlBridge.WriteClaim)
      throw new Error('Missing admitted write premises.');
    const [evidenceId] =
      claim.extensions?.[ExtensionFields.BackendSqlBridge.SqlEffectEvidence] ?? [];
    if (evidenceId === undefined) throw new Error('Missing statement source.');
    const database = await PostgresTestDatabase.create();
    const connection = PostgresDatabase.open(await database.scopedReaderConnection());
    try {
      await ScopedStructureFixture.publish(database.db, admitted);
      const store = new PostgresStructureReads(connection.db, new SirSnapshotSchema());
      await store.requireReadPrivileges();
      const wire = new ScopedProjectionWire();
      const target = await store.resolve(
        workspaceId,
        canonical.snapshotId,
        ScopedStructureFixture.budget(),
      );
      if (target.kind !== 'ready') throw new Error(target.reason);
      const check = async (recordId: RecordId, direction: 'incoming' | 'outgoing') => {
        const budget = ScopedStructureFixture.budget();
        const request = wire.request({
          schemaVersion: pins.version,
          scope: {
            snapshotId: canonical.snapshotId,
            anchor: { kind: 'record', recordId },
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
        const result = await store.read(target.value, budget, async (reader) => {
          const facts = await VerifiedStructureFacts.collect(reader, request, budget);
          if (facts.kind !== 'ready') throw new Error(facts.reason);
          const scene = wire.scene(
            SirProjection.forScopedRequest(facts.value, request, 'admitted').scene(request),
          );
          expect(scene).toEqual(
            wire.scene(
              SirProjection.forScopedRequest(canonical, request, 'admitted').scene(request),
            ),
          );
          if (scene.kind !== 'graph') throw new Error('Expected the checked write graph.');
          const edge = scene.edges.find(
            (candidate) => candidate.kind === 'relation' && candidate.family === 'effect',
          );
          if (!edge) throw new Error('Missing write relationship.');
          expect(edge).toMatchObject({
            contributions: [
              {
                sourceId: operation.id,
                targetId: table.id,
                scopeRelation: direction,
                modality: 'potential-effect',
                witness: { recordId: claim.id },
              },
            ],
          });
          const selection = {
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
            facts.value,
            scene,
            selection,
            budget,
          );
          if (selected.kind !== 'ready') throw new Error(selected.reason);
          const evidence = new PinnedEvidence(EvidenceRevisions.create(origin, []), {
            read: (_origin, name) => files.get(name),
          });
          const inspection = SirInspector.forStructure(selected.value, evidence).inspect(selection);
          if (inspection.section !== 'source' || inspection.data.status !== 'verified')
            throw new Error('Missing pinned PostgreSQL inspection source.');
          expect(inspection.data.excerpt).toContain(sqlText);
          return { kind: 'ready', value: true } as const;
        });
        expect(result.kind).toBe('ready');
      };
      await check(operation.id, 'outgoing');
      await check(table.id, 'incoming');
    } finally {
      await connection.close();
      await database.close();
    }
  }, 60_000);
});
