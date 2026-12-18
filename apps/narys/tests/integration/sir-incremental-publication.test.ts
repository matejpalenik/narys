import { sql } from 'drizzle-orm';
import { it, expect, describe } from 'vitest';
import mapping from '@narys/semantic-model/admission-mapping.json';
import { SirRdfStatements } from '@narys/semantic-model/domain/sir-rdf-statements';
import type { Snapshot } from '@narys/semantic-model';
import { SirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import { RetainedSourceEvidence } from '@narys/semantic-model/domain/retained-source-evidence';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirDraftSchema } from '@narys/semantic-model/infrastructure/serialization/sir-draft-schema';
import { PostgresSirRows } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-rows';
import { PostgresSirSealVerification } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-seal-verification';
import { PostgresSirStore } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-store';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { PostgresTestDatabase } from '../support/postgres-test-database';
import { ScopedStructureFixture } from '../support/scoped-structure-fixture';
import { PostgresStructureReads } from '../../src/feature/semantic-model/infrastructure/persistence/postgres-structure-reads';

const schema = new SirDraftSchema();
const workspace = ScopedStructureFixture.workspaceId;
async function candidate(revision: string, extra = '') {
  const origin = { repository: 'delta/warehouse', revision: revision.repeat(40) };
  const files = [
    {
      path: 'bin.ts',
      bytes: Buffer.from(
        'export function reserve(items: number) { if(items > 0) return items - 1; return 0; }' +
          'export function release(held: boolean) { try { if (held) return 1; throw 2; } finally { if (held) {} } }',
      ),
    },
    {
      path: 'order.ts',
      bytes: Buffer.from(
        "import {reserve} from './bin'; export function pick(n:number){return reserve(n)}" + extra,
      ),
    },
  ];
  const draft = new TypeScriptSirAnalysis().extract({
    origin,
    files,
    startedAt: '2026-12-05T00:00:00Z',
  });
  const source = { read: (_: unknown, path: string) => files.find((f) => f.path === path)?.bytes };
  const admitted = await SirSnapshot.admitNative(
    draft,
    draft.assembly.id,
    { primary: origin, dependencies: [], source },
    { verify: () => Promise.resolve() },
    {
      validate: () => {
        schema.validateDraft(draft);
      },
      reproduce: () => ({ id: draft.assembly.id, snapshotId: draft.candidate().snapshotId }),
    },
  );
  const retained = RetainedSourceEvidence.capture(admitted.serialize(), source);
  return { origin, admitted, retained, snapshot: admitted.serialize() };
}
async function compareIndexes(fixture: PostgresTestDatabase, snapshot: Snapshot, key: string) {
  const asserted = SirRdfStatements.assertedBy(snapshot);
  const known = new Set<string>(snapshot.records.map((r) => r.id));
  const types = SirRdfStatements.closure(asserted.filter((a) => a.predicate === mapping.rdfType));
  const classes = types.flatMap(({ subject, object }) =>
    object.kind === 'iri' ? [{ record_id: subject, class_iri: object.value }] : [],
  );
  const refs = asserted.flatMap(({ subject, predicate, object }) =>
    object.kind === 'iri' && known.has(object.value)
      ? [{ source_id: subject, predicate_iri: predicate, target_id: object.value }]
      : [],
  );
  const posted = await fixture.db.execute(
    sql`SELECT record_id,class_iri FROM sir_published_class WHERE snapshot_pk=${key}`,
  );
  const linked = await fixture.db.execute(
    sql`SELECT source_id,predicate_iri,target_id FROM sir_published_reference WHERE snapshot_pk=${key}`,
  );
  expect(CanonicalIdentity.serialize(posted.rows)).toBe(CanonicalIdentity.serialize(classes));
  expect(CanonicalIdentity.serialize(linked.rows)).toBe(CanonicalIdentity.serialize(refs));
}
describe('incremental PostgreSQL publication', () => {
  it('binds reused content to fresh ids, keeps historical reads exact and charges the scoped reader', async () => {
    const db = await PostgresTestDatabase.create();
    try {
      const first = await candidate('a');
      const again = await candidate('b');
      const changed = await candidate(
        'c',
        ' export function adjust(n:number){ return n ? pick(n) : 0; }' +
          ' export function text(){ return "urn:narys:sir:record:' +
          'f'.repeat(64) +
          ' ' +
          'a'.repeat(40) +
          '"; }',
      );
      const store = await ScopedStructureFixture.publish(db.db, first.admitted, first.retained);
      const counts = async () =>
        (
          await db.db.execute(sql`SELECT
      (SELECT count(*)::int FROM sir_directory_page) AS directories,
      (SELECT count(*)::int FROM sir_record_block) AS templates,
      (SELECT count(*)::int FROM sir_traversal_page) AS pages,
      (SELECT count(*)::int FROM sir_excerpt_block) AS blocks,
      (SELECT count(*)::int FROM sir_traversal_binding) AS bindings`)
        ).rows[0];
      const cold = await counts();
      expect(
        first.snapshot.records.some(
          (record) => record.kind === 'ControlFlowTransition' && record.cleanup?.token,
        ),
      ).toBe(true);
      expect(Number(cold?.bindings)).toBeGreaterThan(0);
      expect(Number(cold?.directories)).toBeGreaterThan(0);
      expect(Number(cold?.templates)).toBeGreaterThan(0);
      expect(Number(cold?.pages)).toBeGreaterThan(0);
      expect(Number(cold?.blocks)).toBeGreaterThan(0);
      const writer = PostgresDatabase.open(await db.scopedWriterConnection());
      const web = PostgresDatabase.open(await db.scopedReaderConnection());
      try {
        const updated = new PostgresSirStore(writer.db, schema);
        const target = await updated.request(workspace, again.origin);
        await updated.publish(target, again.admitted, undefined, again.retained);
        await updated.publish(target, again.admitted, undefined, again.retained);
        expect(await counts()).toEqual({ ...cold, bindings: Number(cold?.bindings) * 2 });
        await updated.publish(
          await updated.request(workspace, changed.origin),
          changed.admitted,
          undefined,
          changed.retained,
        );
        const reader = new PostgresStructureReads(web.db, schema);
        await reader.requireReadPrivileges();
        await expect(web.db.execute(sql`DELETE FROM sir_excerpt_block`)).rejects.toHaveProperty(
          'cause.code',
          '42501',
        );
        await expect(web.db.execute(sql`DELETE FROM sir_traversal_binding`)).rejects.toHaveProperty(
          'cause.code',
          '42501',
        );
        await expect(web.db.execute(sql`DELETE FROM sir_record_block`)).rejects.toHaveProperty(
          'cause.code',
          '42501',
        );
        await expect(
          writer.db.execute(sql`UPDATE sir_record_block SET body='replacement'`),
        ).rejects.toHaveProperty('cause.message', 'published content blocks are immutable');
        await expect(writer.db.execute(sql`DELETE FROM sir_traversal_page`)).rejects.toHaveProperty(
          'cause.message',
          'published content blocks are immutable',
        );
        for (const { snapshot, retained } of [first, again, changed]) {
          const restored = await store.find(workspace, snapshot.snapshotId);
          expect(CanonicalIdentity.serialize(restored)).toEqual(
            CanonicalIdentity.serialize(snapshot),
          );
          const resolved = await reader.resolve(
            workspace,
            snapshot.snapshotId,
            ScopedStructureFixture.budget(),
          );
          if (resolved.kind !== 'ready') throw Error('Missing published revision');
          const target = resolved.value;
          expect(target.seal.verifierVersion).toBe(5);
          const stored = await web.db.$client.query<{ id: string; body: string }>(
            'SELECT record_id AS id,record_json AS body FROM sir_resolved_record WHERE snapshot_pk=$1 AND block_digest IS NOT NULL',
            [target.seal.snapshotKey],
          );
          expect(new Map(stored.rows.map(({ id, body }) => [id, body]))).toEqual(
            new Map(
              snapshot.records.map((record) => [record.id, CanonicalIdentity.serialize(record)]),
            ),
          );
          await compareIndexes(db, snapshot, target.seal.snapshotKey);
          const excerpt = retained.entries()[0];
          if (!excerpt) throw Error('Missing excerpt');
          const span = snapshot.records.find((record) => record.id === excerpt.spanId);
          if (span?.kind !== 'SourceSpan') throw Error('Missing source span');
          const resultBytes = await reader.retainedExcerpt(
            target,
            {
              ...span,
              origin: 'primary',
              repositoryIdentifier: excerpt.origin.repository,
              revisionIdentifier: excerpt.origin.revision,
            },
            ScopedStructureFixture.budget(),
          );
          if (resultBytes.kind !== 'ready') throw Error('Missing historical excerpt');
          expect(resultBytes.value?.origin).toEqual(excerpt.origin);
          expect(resultBytes.value?.bytes).toEqual(Buffer.from(excerpt.bytes));
          expect(await store.record(workspace, snapshot.snapshotId, span.id)).toEqual(span);
          const sites = snapshot.records.filter((record) => record.kind === 'CallSite');
          expect(sites.length).toBeGreaterThan(0);
          const callerIds = [
            ...new Set(
              sites.map((site) => {
                if (!site.callerId) throw Error('Expected a caller in the published sample');
                return site.callerId;
              }),
            ),
          ];
          const calls = await reader.read(
            target,
            ScopedStructureFixture.budget(),
            async (view) => ({
              kind: 'ready',
              value: await view.callSites(callerIds),
            }),
          );
          if (calls.kind !== 'ready') throw Error('Missing scoped calls');
          expect(CanonicalIdentity.serialize(calls.value)).toEqual(
            CanonicalIdentity.serialize(sites),
          );
          const subjectIds = snapshot.records.map((r) => r.id);
          const directory = await reader.read(
            target,
            ScopedStructureFixture.budget(),
            async (view) => ({
              kind: 'ready',
              value: {
                children: await view.executableChildren([...subjectIds, ...subjectIds]),
                transitions: await view.transitions(subjectIds),
                roots: await view.callableRoots(subjectIds),
                guards: await view.guardOwners(subjectIds),
              },
            }),
          );
          if (directory.kind !== 'ready') throw Error('Missing indexed records');
          const rows = snapshot.records;
          const ids = (list: typeof rows) => list.map((r) => r.id).sort();
          expect(ids(directory.value.children)).toEqual(
            ids([
              ...rows.filter((r) => 'placement' in r && r.placement && 'parentId' in r.placement),
              ...rows.filter(
                (r) =>
                  (r.kind === 'ControlPoint' || r.kind === 'BehaviorGroup') &&
                  'regionId' in r &&
                  r.regionId,
              ),
            ]),
          );
          expect(ids(directory.value.transitions)).toEqual(
            ids(rows.filter((r) => r.kind === 'ControlFlowTransition')),
          );
          expect(ids(directory.value.roots)).toEqual(
            ids(
              rows.filter(
                (r) =>
                  'ownerId' in r && r.ownerId && 'placement' in r && r.placement?.kind === 'root',
              ),
            ),
          );
          expect(ids(directory.value.guards)).toEqual(
            ids(rows.filter((r) => 'ownerId' in r && r.ownerId && 'guardId' in r && r.guardId)),
          );
          expect(directory.value.transitions.length).toBeGreaterThan(0);
          expect(
            await reader.read(target, ScopedStructureFixture.budget(1), async (view) => ({
              kind: 'ready',
              value: await view.transitions(subjectIds),
            })),
          ).toEqual({ kind: 'failed', reason: 'reader-limit' });
          const load = async (rows: number, subjects = subjectIds) =>
            reader.read(target, ScopedStructureFixture.budget(rows), async (view) => ({
              kind: 'ready',
              value: (
                await view.provenance({
                  subjectIds: subjects,
                  associationIds: [],
                })
              ).facts,
            }));
          const result = await load(24000);
          if (result.kind !== 'ready') throw Error('Expected provenance');
          expect(CanonicalIdentity.serialize(result.value)).toEqual(
            CanonicalIdentity.serialize(snapshot.provenance.facts),
          );
          // A second marked subject on the same page must not enter this result.
          const page = await web.db.$client.query<{ source_id: string }>(
            `SELECT min(source_id) AS source_id FROM sir_page_reference
              WHERE snapshot_pk=$1 AND local_fact
              GROUP BY sources HAVING count(DISTINCT source_id)>1 LIMIT 1`,
            [target.seal.snapshotKey],
          );
          const subject = subjectIds.find((id) => id === page.rows[0]?.source_id);
          if (!subject) throw Error('Missing shared page');
          const partial = await load(24000, [subject, subject]);
          if (partial.kind !== 'ready') throw Error('Expected scoped facts');
          expect(CanonicalIdentity.serialize(partial.value)).toEqual(
            CanonicalIdentity.serialize(
              snapshot.provenance.facts.filter((fact) => fact.subjectId === subject),
            ),
          );
          expect(await load(snapshot.provenance.facts.length)).toEqual({
            kind: 'failed',
            reason: 'reader-limit',
          });
        }
        // Earlier stamps cannot authorize a directory, even with its header hash.
        await db.db.execute(sql`UPDATE sir_snapshot_verification SET verifier_version=4
          WHERE snapshot_id=${first.snapshot.snapshotId}`);
        expect(
          (
            await reader.resolve(
              workspace,
              first.snapshot.snapshotId,
              ScopedStructureFixture.budget(),
            )
          ).kind,
        ).toBe('failed');
        await db.db.execute(sql`UPDATE sir_snapshot_verification SET verifier_version=3
          WHERE snapshot_id=${first.snapshot.snapshotId}`);
        expect(
          (
            await reader.resolve(
              workspace,
              first.snapshot.snapshotId,
              ScopedStructureFixture.budget(),
            )
          ).kind,
        ).toBe('failed');
      } finally {
        await web.close();
        await writer.close();
      }
    } finally {
      await db.close();
    }
  }, 30000);

  it('pages a large caller fan-out without mixing anchors or accepting a repaired directory', async () => {
    const db = await PostgresTestDatabase.create();
    try {
      const fixture = await candidate(
        '9',
        ' export function dispatch(){' + 'reserve(1);'.repeat(260) + '}',
      );
      const store = await ScopedStructureFixture.publish(db.db, fixture.admitted, fixture.retained);
      const reader = new PostgresStructureReads(db.db, schema);
      const result = await reader.resolve(
        workspace,
        fixture.snapshot.snapshotId,
        ScopedStructureFixture.budget(),
      );
      if (result.kind !== 'ready') throw Error('Missing overflow snapshot');
      const calls = fixture.snapshot.records.filter((r) => r.kind === 'CallSite');
      const caller = calls.at(-1)?.callerId;
      if (!caller) throw Error('Expected dispatch caller');
      const expected = calls.filter((r) => r.callerId === caller);
      expect(expected).toHaveLength(260);
      const key = result.value.seal.snapshotKey;
      expect(
        (
          await db.db.execute(
            sql`SELECT 1 FROM sir_directory_binding WHERE snapshot_pk=${key} AND member>=0 AND relation='caller'`,
          )
        ).rows,
      ).toHaveLength(1);
      const get = (limit: number) =>
        reader.read(result.value, ScopedStructureFixture.budget(limit), async (view) => ({
          kind: 'ready',
          value: await view.callSites([caller, caller]),
        }));
      const read = await get(1000);
      if (read.kind !== 'ready') throw Error('Missing calls');
      expect(CanonicalIdentity.serialize(read.value)).toEqual(
        CanonicalIdentity.serialize(expected),
      );
      expect(await get(256)).toEqual({ kind: 'failed', reason: 'reader-limit' });
      await db.db.transaction(async (tx) => {
        await tx.execute(
          sql`ALTER TABLE sir_directory_binding DISABLE TRIGGER sir_directory_sealed_payload`,
        );
        await tx.execute(
          sql`DELETE FROM sir_directory_binding WHERE snapshot_pk=${key} AND relation='caller'`,
        );
        await tx.execute(
          sql`ALTER TABLE sir_directory_binding ENABLE TRIGGER sir_directory_sealed_payload`,
        );
      });
      expect(
        (
          await reader.resolve(
            workspace,
            fixture.snapshot.snapshotId,
            ScopedStructureFixture.budget(),
          )
        ).kind,
      ).toBe('failed');
      await expect(
        store.activate(await store.request(workspace, fixture.origin), fixture.snapshot.snapshotId),
      ).rejects.toThrow();
    } finally {
      await db.close();
    }
  }, 60000);

  it('cannot certify an incomplete unstamped directory after a restore at payload epoch zero', async () => {
    const db = await PostgresTestDatabase.create();
    try {
      const fixture = await candidate('7');
      const store = await ScopedStructureFixture.publish(db.db, fixture.admitted, fixture.retained);
      const { snapshotId } = fixture.snapshot;
      const proof = await PostgresSirSealVerification.current(db.db, workspace, snapshotId);
      if (!proof) throw Error('Missing initial proof');
      const { snapshotKey } = proof;
      // Model an incomplete backup where the epoch has never advanced.
      await db.db.transaction(async (tx) => {
        await tx.execute(
          sql`DELETE FROM sir_snapshot_verification WHERE snapshot_pk=${snapshotKey}`,
        );
        await tx.execute(sql`ALTER TABLE sir_directory_binding DISABLE TRIGGER USER`);
        const removed = await tx.execute(
          sql`DELETE FROM sir_directory_binding WHERE snapshot_pk=${snapshotKey} AND page_number=0`,
        );
        expect(removed.rowCount).toBeGreaterThan(0);
        await tx.execute(sql`ALTER TABLE sir_directory_binding ENABLE TRIGGER USER`);
      });
      const verifier = new PostgresSirSealVerification(new PostgresSirRows(schema));
      await expect(
        db.db.transaction((tx) =>
          verifier.verifyAndStamp(tx, {
            workspaceId: workspace,
            snapshotKey,
            snapshotId,
            authority: {
              kind: 'trusted-history',
              expectedReceipt: PostgresSirSealVerification.receipt(fixture.snapshot),
            },
          }),
        ),
      ).rejects.toThrow(/directory proof/);
      const target = await store.request(workspace, fixture.origin);
      await expect(
        store.publish(target, fixture.admitted, undefined, fixture.retained),
      ).rejects.toThrow(/directory proof/);
      expect(
        await PostgresSirSealVerification.current(db.db, workspace, snapshotId),
      ).toBeUndefined();
    } finally {
      await db.close();
    }
  }, 30000);

  it('refuses altered directories, missing retained evidence and a failed head change before retrying', async () => {
    const db = await PostgresTestDatabase.create();
    try {
      const a = await candidate('a');
      const b = await candidate(
        'b',
        ' export function update(count:number){ return pick(count)+5; }',
      );
      const store = await ScopedStructureFixture.publish(db.db, a.admitted, a.retained);
      const target = await store.request(workspace, b.origin);
      const publish = () => store.publish(target, b.admitted, undefined, b.retained);
      const sizes = async () =>
        (
          await db.db.execute(sql`
        SELECT (SELECT count(*) FROM sir_directory_page) AS directories,
        (SELECT count(*) FROM sir_directory_binding) AS directory_bindings,
        (SELECT count(*) FROM sir_record_block) AS templates,
        (SELECT count(*) FROM sir_traversal_page) AS pages,
        (SELECT count(*) FROM sir_traversal_binding) AS bindings,
        (SELECT count(*) FROM sir_snapshot_verification) AS proofs,
        (SELECT count(*) FROM sir_excerpt_block) AS blocks`)
        ).rows[0];
      const before = await sizes();
      const unchanged = async () => {
        expect(await sizes()).toEqual(before);
        expect((await store.active(workspace))?.snapshotId).toBe(a.snapshot.snapshotId);
        expect(await store.find(workspace, b.snapshot.snapshotId)).toBeUndefined();
      };
      await db.db
        .execute(sql`CREATE FUNCTION substitute_directory() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RETURN NULL; END; $$`);
      await db.db.execute(sql`CREATE TRIGGER lose_directory BEFORE INSERT ON sir_directory_binding
        FOR EACH ROW EXECUTE FUNCTION substitute_directory()`);
      await expect(publish()).rejects.toHaveProperty(
        'cause.message',
        'incorrect directory binding format',
      );
      await unchanged();
      await db.db.execute(sql`DROP TRIGGER lose_directory ON sir_directory_binding`);
      // A valid page for another anchor must not replace the checked page.
      await db.db
        .execute(sql`CREATE FUNCTION substitute_page() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN NEW.digest:=coalesce((SELECT digest FROM sir_directory_page
          WHERE digest<>NEW.digest AND workspace_id=NEW.workspace_id LIMIT 1), NEW.digest); RETURN NEW; END; $$`);
      await db.db.execute(sql`CREATE TRIGGER wrong_directory BEFORE INSERT ON sir_directory_binding
        FOR EACH ROW EXECUTE FUNCTION substitute_page()`);
      await expect(publish()).rejects.toThrow(/directory binding mismatch/i);
      await unchanged();
      await db.db.execute(sql`DROP TRIGGER wrong_directory ON sir_directory_binding`);
      await db.db.execute(sql`CREATE FUNCTION move_member() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN NEW.directory_position:=NEW.directory_position + 128; RETURN NEW; END; $$`);
      await db.db.execute(sql`CREATE TRIGGER move_member BEFORE INSERT ON sir_record
        FOR EACH ROW EXECUTE FUNCTION move_member()`);
      await expect(publish()).rejects.toThrow(/directory position mismatch/i);
      await unchanged();
      await db.db.execute(sql`DROP TRIGGER move_member ON sir_record`);
      // A lookup edit alone must not survive the canonical readback.
      await db.db
        .execute(sql`CREATE FUNCTION substitute_lookup() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF NEW.kind='CallSite' THEN NEW.payload:='{}'; END IF; RETURN NEW; END; $$`);
      await db.db.execute(sql`CREATE TRIGGER zz_lookup BEFORE INSERT ON sir_record
        FOR EACH ROW EXECUTE FUNCTION substitute_lookup()`);
      await expect(publish()).rejects.toHaveProperty('cause.message', 'record lookup mismatch');
      await unchanged();
      await db.db.execute(sql`DROP TRIGGER zz_lookup ON sir_record`);
      // A valid record shape with a different evidence binding is still the wrong snapshot.
      await db.db
        .execute(sql`CREATE FUNCTION substitute_arg() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF get_byte(NEW.record_args,0)=32 AND EXISTS (
            SELECT FROM sir_record_block WHERE workspace_id=NEW.block_workspace_id AND digest=NEW.block_digest
              AND body LIKE '{"evidenceIds":[%' AND body LIKE '%"kind":"ControlFlowTransition"%') THEN
          NEW.record_args:=set_byte(NEW.record_args,1,255-get_byte(NEW.record_args,1));
        END IF; RETURN NEW; END; $$`);
      await db.db.execute(sql`CREATE TRIGGER alter_args BEFORE INSERT ON sir_record
        FOR EACH ROW EXECUTE FUNCTION substitute_arg()`);
      await expect(publish()).rejects.toThrow(/digest does not match/i);
      await unchanged();
      await db.db.execute(sql`DROP TRIGGER alter_args ON sir_record`);
      // The new address exists in this snapshot. Checking FKs and counts alone would pass.
      await db.db
        .execute(sql`CREATE FUNCTION substitute_endpoint() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF cardinality(NEW.sources)>1 THEN NEW.sources[1]:=NEW.sources[2]; END IF; RETURN NEW; END; $$`);
      await db.db.execute(sql`CREATE TRIGGER substitute BEFORE INSERT ON sir_traversal_binding
        FOR EACH ROW EXECUTE FUNCTION substitute_endpoint()`);
      await expect(publish()).rejects.toThrow(/traversal binding mismatch/);
      await unchanged();
      await db.db.execute(sql`DROP TRIGGER substitute ON sir_traversal_binding`);
      await db.db
        .execute(sql`CREATE FUNCTION suppress_excerpt() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RETURN NULL; END; $$`);
      await db.db.execute(sql`CREATE TRIGGER suppress BEFORE INSERT ON sir_retained_excerpt
        FOR EACH ROW EXECUTE FUNCTION suppress_excerpt()`);
      await expect(publish()).rejects.toThrow(/incomplete stored excerpts/i);
      await unchanged();
      await db.db.execute(sql`DROP TRIGGER suppress ON sir_retained_excerpt`);
      await db.db
        .execute(sql`CREATE FUNCTION reject_activation() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'rollback after proof'; END; $$`);
      await db.db
        .execute(sql`CREATE TRIGGER reject_activation BEFORE UPDATE OF active_snapshot_pk ON sir_workspace_head
        FOR EACH ROW EXECUTE FUNCTION reject_activation()`);
      await expect(publish()).rejects.toHaveProperty('cause.message', 'rollback after proof');
      await unchanged();
      await db.db.execute(sql`DROP TRIGGER reject_activation ON sir_workspace_head`);
      await publish();
      expect((await store.active(workspace))?.snapshotId).toEqual(b.snapshot.snapshotId);
      await expect(store.publish(target, a.admitted)).rejects.toThrow();
    } finally {
      await db.close();
    }
  }, 30000);

  it('isolates identical content by workspace and prevents reactivation after a binding repair', async () => {
    const db = await PostgresTestDatabase.create();
    try {
      const first = await candidate('d');
      const other = await candidate('e');
      const store = await ScopedStructureFixture.publish(db.db, first.admitted, first.retained);
      await db.db.execute(sql`INSERT INTO architecture_workspace
        (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
         tracked_branch, initial_revision, configured_by, created_at)
        SELECT 'other',repository_id,repository_owner,repository_name,repository_url,selected_path,
         'another',initial_revision,configured_by,created_at FROM architecture_workspace WHERE id=${workspace}`);
      await store.retain('other', first.admitted, undefined, first.retained);
      const groups = await db.db.execute(sql`
        SELECT workspace_id,count(*) AS pages FROM sir_traversal_page GROUP BY workspace_id ORDER BY workspace_id`);
      expect(groups.rows).toHaveLength(2);
      expect(groups.rows[0]?.pages).toEqual(groups.rows[1]?.pages);
      const retained = first.retained.entries();
      const span = retained[0];
      const substitute = retained.find((x) => x.excerptSha256 !== span?.excerptSha256);
      if (!span || !substitute) throw Error('Missing excerpt alternatives');
      const current = await store.request(workspace, other.origin);
      // The same bytes in another workspace are not an eligible block.
      await db.db
        .execute(sql`CREATE FUNCTION substitute_workspace() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN NEW.block_workspace_id:='other'; RETURN NEW; END; $$`);
      await db.db.execute(sql`CREATE TRIGGER zz_scope BEFORE INSERT ON sir_record
        FOR EACH ROW EXECUTE FUNCTION substitute_workspace()`);
      await expect(
        store.publish(current, other.admitted, undefined, other.retained),
      ).rejects.toHaveProperty('cause.code', '23503');
      await db.db.execute(sql`DROP TRIGGER zz_scope ON sir_record`);
      // Even a maintenance edit cannot move an in-use block to a different address.
      await expect(
        db.db.transaction(async (tx) => {
          await tx.execute(
            sql`ALTER TABLE sir_record_block DISABLE TRIGGER sir_record_block_immutable`,
          );
          await tx.execute(
            sql`UPDATE sir_record_block SET body=body||' ',digest=narys_sha256_text('narys:record-text:v1:'||body||' ') WHERE workspace_id=${workspace}`,
          );
        }),
      ).rejects.toHaveProperty('cause.code', '23503');
      await store.publish(current, other.admitted, undefined, other.retained);
      const retry = await store.request(workspace, first.origin);
      await store.activate(retry, first.snapshot.snapshotId);
      await store.publish(
        await store.request(workspace, other.origin),
        other.admitted,
        undefined,
        other.retained,
      );
      await db.db.transaction(async (tx) => {
        await tx.execute(
          sql`ALTER TABLE sir_retained_excerpt DISABLE TRIGGER sir_retained_excerpt_sealed_payload`,
        );
        await tx.execute(sql`UPDATE sir_retained_excerpt SET excerpt_sha256=${substitute.excerptSha256}
          WHERE block_workspace_id=${workspace} AND span_id=${span.spanId}`);
        await tx.execute(
          sql`ALTER TABLE sir_retained_excerpt ENABLE TRIGGER sir_retained_excerpt_sealed_payload`,
        );
      });
      const reads = new PostgresStructureReads(db.db, schema);
      const resolve = (w: string) =>
        reads.resolve(w, first.snapshot.snapshotId, ScopedStructureFixture.budget());
      expect((await resolve('other')).kind).toBe('ready');
      expect((await resolve(workspace)).kind).toBe('failed');
      const stale = await store.request(workspace, first.origin);
      await expect(store.activate(stale, first.snapshot.snapshotId)).rejects.toThrow();
      await expect(store.publish(stale, first.admitted, undefined, first.retained)).rejects.toThrow(
        /unavailable for verification/,
      );
      expect((await store.active(workspace))?.snapshotId).toBe(other.snapshot.snapshotId);
    } finally {
      await db.close();
    }
  }, 30000);
});
