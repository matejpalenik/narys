import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { SQLInputValue } from 'node:sqlite';
import { test } from 'node:test';
import { CanonicalJson, IdentityAllocator } from '../executable/src/identity.ts';
import { federation, RDF_TYPE } from '../executable/src/compiler.ts';
import { SirRdfCodec } from '../executable/src/rdf.ts';
import type { Association, AssertionSupport, Coverage, FactObject, FactProvenance, Snapshot, SirRecord } from '../executable/generated/model.ts';

type Row = Record<string, unknown>;

/** An isolated storage specification test; NOT a production admission or persistence adapter. */
class FixtureDatabase {
  readonly db = new DatabaseSync(':memory:');
  readonly #stmts = new Map<string, ReturnType<DatabaseSync['prepare']>>();
  constructor() {
    this.db.exec('CREATE TABLE architecture_workspace(id TEXT PRIMARY KEY) STRICT;');
    this.db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  }
  #stmt(sql: string) {
    let stmt = this.#stmts.get(sql);
    if (!stmt) { stmt = this.db.prepare(sql); this.#stmts.set(sql, stmt); }
    return stmt;
  }
  run(sql: string, ...args: SQLInputValue[]) { return this.#stmt(sql).run(...args); }
  all(sql: string, ...args: SQLInputValue[]): Row[] { return this.#stmt(sql).all(...args); }
  one(sql: string, ...args: SQLInputValue[]): Row { const row = this.#stmt(sql).get(...args); assert(row, sql); return row; }
  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = work(); this.db.exec('COMMIT'); return result; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  static parse<T>(value: unknown): T { assert.equal(typeof value, 'string'); return JSON.parse(value as string) as T; }
  static group<T>(items: readonly T[], key: (value: T) => string): Map<string, T[]> {
    const grouped = new Map<string, T[]>();
    for (const item of items) { const k = key(item); const values = grouped.get(k) ?? []; values.push(item); grouped.set(k, values); }
    return grouped;
  }
  static reidentify(snapshot: Snapshot): Snapshot {
    const {snapshotId: _, ...body} = snapshot;
    return {...body, snapshotId: IdentityAllocator.snapshot(body)};
  }
  prepareWorkspace(workspace: string, snapshot: Snapshot): void {
    const root = snapshot.records.find(r => r.id === snapshot.sourceRevisionId);
    assert(root?.kind === 'SourceRevision');
    this.run('INSERT OR IGNORE INTO architecture_workspace(id) VALUES (?)', workspace);
    this.run('INSERT OR IGNORE INTO sir_revision VALUES (?,?,?)', workspace, root.revisionIdentifier, root.repositoryIdentifier);
    const row = this.one('SELECT repository_identifier FROM sir_revision WHERE workspace_id=? AND revision_identifier=?', workspace, root.revisionIdentifier);
    assert.equal(row.repository_identifier, root.repositoryIdentifier);
  }
  write(workspace: string, snapshot: Snapshot, seal = true, admissionMode: 'fixture' | 'production' = 'fixture'): number {
    // In production, the caller MUST hold the result of actual SirSnapshot.admit, plus the trusted receipt.
    // The production-shaped header branch below is only used to verify SQL rejection of fixture content.
    const root = snapshot.records.find(r => r.id === snapshot.sourceRevisionId);
    assert(root?.kind === 'SourceRevision');
    const {snapshotId, ...body} = snapshot;
    assert.equal(IdentityAllocator.snapshot(body), snapshotId);
    return this.transaction(() => {
      this.prepareWorkspace(workspace, snapshot);
      const p = Number(this.run(`INSERT INTO sir_snapshot(workspace_id,snapshot_id,revision_identifier,source_revision_id,schema_version,analysis_mode,ontology_json,admission_mode,admission_receipt_digest,build_fence,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,1,0)`,workspace,snapshotId,root.revisionIdentifier,snapshot.sourceRevisionId,snapshot.schemaVersion,snapshot.analysisMode,CanonicalJson.encode(snapshot.ontology),admissionMode,admissionMode==='production'?'test-only-not-an-admission-receipt':null).lastInsertRowid);
      for(const row of snapshot.records) this.run('INSERT INTO sir_record(snapshot_pk,record_id,payload) VALUES (?,?,?)',p,row.id,CanonicalJson.encode(row));
      for(const row of snapshot.associations) this.run('INSERT INTO sir_association VALUES (?,?,?,?,?)',p,row.id,row.kind,row.sourceId,row.targetId);
      for(const row of snapshot.contexts) this.run('INSERT INTO sir_context VALUES (?,?,?)',p,row.id,CanonicalJson.encode(row));
      for(const row of snapshot.provenance.runs) this.run('INSERT INTO sir_producer_run VALUES (?,?,?)',p,row.id,CanonicalJson.encode(row));
      for(const row of snapshot.coverage) {
        this.run('INSERT INTO sir_coverage VALUES (?,?,?,?)',p,row.subjectId,row.analysis,row.status);
        for(const gap of row.gapIds) this.run('INSERT INTO sir_coverage_gap VALUES (?,?,?,?)',p,row.subjectId,row.analysis,gap);
      }
      for(const row of snapshot.provenance.facts) {
        const {supports,...fact}=row;
        const key='fact:'+CanonicalJson.sha(CanonicalJson.encode(fact));
        this.run('INSERT INTO sir_assertion VALUES (?,?,?,?,?,?,?)',p,key,'fact',fact.subjectId,fact.predicateIri,CanonicalJson.encode(fact.object),null);
        this.supports(p,key,supports);
      }
      for(const row of snapshot.provenance.associations) {
        this.run('INSERT INTO sir_assertion VALUES (?,?,?,?,?,?,?)',p,row.associationId,'association',null,null,null,row.associationId);
        this.supports(p,row.associationId,row.supports);
      }
      this.index(p,snapshot);
      if(seal) {
        assert.equal(CanonicalJson.encode(this.read(workspace,snapshot.snapshotId,true)),CanonicalJson.encode(snapshot));
        this.run("UPDATE sir_snapshot SET state='sealed', sealed_at=1 WHERE snapshot_pk=? AND state='building' AND build_fence=1 AND write_epoch=0",p);
      }
      return p;
    });
  }
  supports(p: number, key: string, supports: readonly AssertionSupport[]): void {
    for(const s of supports) {
      const id=CanonicalJson.sha(CanonicalJson.tuple([s.runId,s.contextId??null,s.basis]));
      this.run('INSERT INTO sir_assertion_support VALUES (?,?,?,?,?,?)',p,key,id,s.runId,s.contextId??null,s.basis);
      for(const e of s.evidenceIds) this.run('INSERT INTO sir_support_evidence VALUES (?,?,?,?)',p,key,id,e);
    }
  }
  index(p: number, snapshot: Snapshot): void {
    this.run("INSERT INTO sir_index_state VALUES (?,?,'building') ON CONFLICT(snapshot_pk) DO UPDATE SET index_version=excluded.index_version,status='building'",p,'1');
    this.run('DELETE FROM sir_reference_index WHERE snapshot_pk=?',p);
    this.run('DELETE FROM sir_class_index WHERE snapshot_pk=?',p);
    const ids=new Set<string>(snapshot.records.map(r=>r.id));
    for(const t of SirRdfCodec.export(snapshot).triples) {
      if(t.object.kind!=='iri'||!ids.has(t.subject)) continue;
      if(t.predicate===RDF_TYPE) {
        for(const iri of new Set([t.object.value,...federation.ancestors(t.object.value)]))
          this.run('INSERT OR IGNORE INTO sir_class_index VALUES (?,?,?)',p,iri,t.subject);
      } else if(ids.has(t.object.value)) {
        this.run('INSERT OR IGNORE INTO sir_reference_index VALUES (?,?,?,?)',p,t.subject,t.predicate,t.object.value);
      }
    }
    this.run("UPDATE sir_index_state SET status='ready' WHERE snapshot_pk=?",p);
  }
  read(workspace: string, id: string, internalBuilding = false): Snapshot {
    const h=this.one("SELECT * FROM sir_snapshot WHERE workspace_id=? AND snapshot_id=? AND (state='sealed' OR ?=1)",workspace,id,internalBuilding?1:0);
    const p=Number(h.snapshot_pk);
    const rows=(table: string)=>this.all(`SELECT * FROM ${table} WHERE snapshot_pk=?`,p); // table names are constants in this test
    const payloads=<T>(table: string): T[]=>rows(table).map(r=>FixtureDatabase.parse<T>(r.payload));
    const gaps=FixtureDatabase.group(rows('sir_coverage_gap'),r=>CanonicalJson.tuple([String(r.subject_id),String(r.analysis)]));
    const evidence=FixtureDatabase.group(rows('sir_support_evidence'),r=>CanonicalJson.tuple([String(r.assertion_key),String(r.support_key)]));
    const support=FixtureDatabase.group(rows('sir_assertion_support'),r=>String(r.assertion_key));
    const supports=(key:string): AssertionSupport[] => (support.get(key)??[]).map(r=>({runId:r.run_id,...(r.context_id===null?{}:{contextId:r.context_id}),basis:r.basis,evidenceIds:(evidence.get(CanonicalJson.tuple([key,String(r.support_key)]))??[]).map(e=>e.evidence_id)} as AssertionSupport));
    const assertions=rows('sir_assertion');
    const value: Snapshot={
      schemaVersion:h.schema_version as Snapshot['schemaVersion'], snapshotId:h.snapshot_id as Snapshot['snapshotId'],sourceRevisionId:h.source_revision_id as Snapshot['sourceRevisionId'],
      analysisMode:h.analysis_mode as Snapshot['analysisMode'],ontology:FixtureDatabase.parse<Snapshot['ontology']>(h.ontology_json),
      records:payloads<SirRecord>('sir_record'),
      associations:rows('sir_association').map(r=>({id:r.association_id,kind:r.kind,sourceId:r.source_id,targetId:r.target_id} as Association)),
      contexts:payloads<Snapshot['contexts'][number]>('sir_context'),
      coverage:rows('sir_coverage').map(r=>({subjectId:r.subject_id,analysis:r.analysis,status:r.status,gapIds:(gaps.get(CanonicalJson.tuple([String(r.subject_id),String(r.analysis)]))??[]).map(g=>g.gap_id)} as Coverage)),
      provenance:{runs:payloads<Snapshot['provenance']['runs'][number]>('sir_producer_run'),
        facts:assertions.filter(r=>r.kind==='fact').map(r=>({subjectId:r.subject_id,predicateIri:r.predicate_iri,object:FixtureDatabase.parse<FactObject>(r.object_json),supports:supports(String(r.assertion_key))} as FactProvenance)),
        associations:assertions.filter(r=>r.kind==='association').map(r=>({associationId:r.association_id,supports:supports(String(r.assertion_key))} as Snapshot['provenance']['associations'][number]))}
    };
    const {snapshotId,...body}=value;
    assert.equal(IdentityAllocator.snapshot(body),snapshotId);
    return value;
  }
}

class PersistenceVerification {
  static readonly snapshot=JSON.parse(readFileSync(new URL('../executable/generated/bank-account.sir.json',import.meta.url),'utf8')) as Snapshot;
  static run(): void {
    const fixture=this.snapshot;
    test('canonical bank-account snapshot round trip preserves complete normalized wire and digest',()=>{
      const s=new FixtureDatabase(); const p=s.write('a',fixture);
      assert.equal(CanonicalJson.encode(s.read('a',fixture.snapshotId)),CanonicalJson.encode(fixture));
      assert.equal(s.one('SELECT count(*) n FROM sir_record WHERE snapshot_pk=?',p).n,320);
      assert.equal(s.one('SELECT count(*) n FROM sir_association WHERE snapshot_pk=?',p).n,14);
      assert.equal(s.one('SELECT count(*) n FROM sir_assertion WHERE snapshot_pk=?',p).n,1974);
      assert.equal(s.one('SELECT count(*) n FROM sir_record WHERE snapshot_pk=? AND kind=?',p,'SourceSpan').n,88);
      assert.deepEqual(s.all('PRAGMA foreign_key_check'),[]);
      console.log('fixture: records=320 associations=14 assertion-provenance=1974 evidence-spans=88; reference-index='+s.one('SELECT count(*) n FROM sir_reference_index WHERE snapshot_pk=?',p).n+' class-index='+s.one('SELECT count(*) n FROM sir_class_index WHERE snapshot_pk=?',p).n);
      s.db.close();
    });
    test('same revision can have distinct snapshots; same digest in another workspace is isolated',()=>{
      const s=new FixtureDatabase(); const p=s.write('a',fixture); const q=s.write('b',fixture);
      const changed=structuredClone(fixture) as Snapshot;
      const variant=FixtureDatabase.reidentify({...changed,provenance:{...changed.provenance,runs:changed.provenance.runs.map(r=>({...r,producerVersion:'storage-test-variant'}))}});
      const r=s.write('a',variant);
      assert.notEqual(p,q);assert.notEqual(p,r);assert.notEqual(variant.snapshotId,fixture.snapshotId);
      assert.throws(()=>s.read('b',variant.snapshotId));
      assert.equal(s.read('a',fixture.snapshotId).snapshotId,fixture.snapshotId);
      assert.equal(s.read('a',variant.snapshotId).snapshotId,variant.snapshotId);
      s.db.close();
    });
    test('context-qualified supports do not duplicate association identity',()=>{
      const s=new FixtureDatabase();const first=fixture.provenance.associations[0]!;const support=first.supports[0]!;
      const variant=FixtureDatabase.reidentify({...fixture,contexts:[...fixture.contexts,{id:'ctx1',kind:'domain-context',evidenceIds:support.evidenceIds},{id:'ctx2',kind:'domain-context',evidenceIds:support.evidenceIds}],provenance:{...fixture.provenance,associations:fixture.provenance.associations.map(a=>a.associationId===first.associationId?{...a,supports:[...a.supports,{...support,contextId:'ctx1'},{...support,contextId:'ctx2'}]}:a)}});
      const p=s.write('a',variant);assert.equal(s.one('SELECT count(*) n FROM sir_association WHERE snapshot_pk=? AND association_id=?',p,first.associationId).n,1);
      assert.equal(s.one('SELECT count(*) n FROM sir_assertion_support WHERE snapshot_pk=? AND assertion_key=?',p,first.associationId).n,first.supports.length+2);
      assert.equal(CanonicalJson.encode(s.read('a',variant.snapshotId)),CanonicalJson.encode(variant));s.db.close();
    });
    test('published canonical payload rejects inserts, updates and deletes; indexes can be rebuilt',()=>{
      const s=new FixtureDatabase(); const p=s.write('a',fixture);const row=fixture.records[0]!;
      assert.throws(()=>s.run('INSERT INTO sir_record(snapshot_pk,record_id,payload) VALUES (?,?,?)',p,'new',CanonicalJson.encode(row)),/immutable/);
      assert.throws(()=>s.run('UPDATE sir_record SET payload=payload WHERE snapshot_pk=? AND record_id=?',p,row.id),/immutable/);
      assert.throws(()=>s.run('DELETE FROM sir_record WHERE snapshot_pk=? AND record_id=?',p,row.id),/immutable/);
      assert.throws(()=>s.run("UPDATE sir_snapshot SET state='building' WHERE snapshot_pk=?",p),/immutable/);
      assert.throws(()=>s.run("INSERT OR REPLACE INTO sir_snapshot SELECT snapshot_pk,workspace_id,snapshot_id,revision_identifier,source_revision_id,schema_version,analysis_mode,ontology_json,admission_mode,admission_receipt_digest,'building',build_fence,write_epoch,created_at,NULL FROM sir_snapshot WHERE snapshot_pk=?",p),/sealed snapshot/);
      assert.throws(()=>s.run("UPDATE sir_revision SET repository_identifier='other' WHERE workspace_id=?",'a'),/immutable/);
      const refs=s.one('SELECT count(*) n FROM sir_reference_index WHERE snapshot_pk=?',p).n;
      s.transaction(()=>s.index(p,fixture));assert.equal(s.one('SELECT count(*) n FROM sir_reference_index WHERE snapshot_pk=?',p).n,refs);
      assert.equal(s.read('a',fixture.snapshotId).snapshotId,fixture.snapshotId);s.db.close();
    });
    test('building payload is private; fixture cannot become active; production-mode fixture sealing rolls back',()=>{
      const s=new FixtureDatabase();const p=s.write('a',fixture,false);const root=fixture.records.find(r=>r.id===fixture.sourceRevisionId);assert(root?.kind==='SourceRevision');
      assert.throws(()=>s.read('a',fixture.snapshotId));
      s.run('INSERT INTO sir_workspace_head(workspace_id,desired_revision_identifier,target_generation) VALUES (?,?,1)','a',root.revisionIdentifier);
      assert.throws(()=>s.run('UPDATE sir_workspace_head SET active_snapshot_pk=?,activated_generation=1 WHERE workspace_id=?',p,'a'),/eligible/);
      s.run("UPDATE sir_snapshot SET state='sealed',sealed_at=1 WHERE snapshot_pk=?",p);
      assert.throws(()=>s.run('UPDATE sir_workspace_head SET active_snapshot_pk=?,activated_generation=1 WHERE workspace_id=?',p,'a'),/eligible/);
      assert.throws(()=>s.write('b',fixture,true,'production'),/fixture content/);
      assert.equal(s.one("SELECT count(*) n FROM sir_snapshot WHERE workspace_id='b'").n,0);
      s.db.close();
    });
    test('missing support, incorrect coverage, duplicate association and dangling endpoints are rejected',()=>{
      const s=new FixtureDatabase();const p=s.write('a',fixture,false);const a=fixture.associations[0]!;
      assert.throws(()=>s.run('INSERT INTO sir_association VALUES (?,?,?,?,?)',p,'fake',a.kind,a.sourceId,a.targetId),/UNIQUE/);
      assert.throws(()=>s.run('INSERT INTO sir_association VALUES (?,?,?,?,?)',p,'fake',a.kind,a.sourceId,'missing'),/FOREIGN KEY/);
      const ap=fixture.provenance.associations[0]!;
      s.run('DELETE FROM sir_support_evidence WHERE snapshot_pk=? AND assertion_key=?',p,ap.associationId);
      s.run('DELETE FROM sir_assertion_support WHERE snapshot_pk=? AND assertion_key=?',p,ap.associationId);
      assert.throws(()=>s.run("UPDATE sir_snapshot SET state='sealed',sealed_at=1 WHERE snapshot_pk=?",p),/without support/);
      s.supports(p,ap.associationId,ap.supports);
      const cov=fixture.coverage.find(c=>c.status==='partial')!;
      s.run('DELETE FROM sir_coverage_gap WHERE snapshot_pk=? AND subject_id=? AND analysis=?',p,cov.subjectId,cov.analysis);
      assert.throws(()=>s.run("UPDATE sir_snapshot SET state='sealed',sealed_at=1 WHERE snapshot_pk=?",p),/coverage/);
      s.db.close();
    });
    test('foreign keys reject records owned by a different snapshot',()=>{
      const s=new FixtureDatabase(); const p=s.write('a',fixture,false); const other=fixture.records.find(r=>r.kind==='Callable')!;
      const root=fixture.records.find(r=>r.id===fixture.sourceRevisionId)!;
      // A deliberately incomplete private candidate contains only the revision, not the callable.
      const minimal=FixtureDatabase.reidentify({...fixture,records:[root],associations:[],contexts:[],coverage:[],provenance:{runs:[],facts:[],associations:[]}});
      const q=s.write('a',minimal,false);
      assert.throws(()=>s.run('INSERT INTO sir_association VALUES (?,?,?,?,?)',q,'other','DependsOn',root.id,other.id),/FOREIGN KEY/);
      assert.notEqual(p,q);s.db.close();
    });
    test('stale materialization epoch and fence cannot seal a private candidate',()=>{
      const s=new FixtureDatabase();const p=s.write('a',fixture,false);
      s.run('UPDATE sir_snapshot SET build_fence=2,write_epoch=1 WHERE snapshot_pk=?',p);
      const stale=s.run("UPDATE sir_snapshot SET state='sealed',sealed_at=1 WHERE snapshot_pk=? AND state='building' AND build_fence=1 AND write_epoch=0",p);
      assert.equal(Number(stale.changes),0);assert.throws(()=>s.read('a',fixture.snapshotId));
      assert.throws(()=>s.run('UPDATE sir_snapshot SET write_epoch=0 WHERE snapshot_pk=?',p),/monotonic/);
      const fresh=s.run("UPDATE sir_snapshot SET state='sealed',sealed_at=1 WHERE snapshot_pk=? AND state='building' AND build_fence=2 AND write_epoch=1",p);
      assert.equal(Number(fresh.changes),1);assert.equal(s.read('a',fixture.snapshotId).snapshotId,fixture.snapshotId);s.db.close();
    });
    test('containment, flow, evidence and reference lookups use intended SQLite indexes',()=>{
      const s=new FixtureDatabase();const p=s.write('a',fixture);
      const loop=fixture.records.find(r=>r.kind==='Loop')!;
      const transition=fixture.records.find(r=>r.kind==='ControlFlowTransition');assert(transition?.kind==='ControlFlowTransition');
      const span=fixture.records.find(r=>r.kind==='SourceSpan');assert(span?.kind==='SourceSpan');
      s.db.exec("ANALYZE");
      const queries:[string,SQLInputValue[],string][]=[
        ['SELECT record_id FROM sir_record WHERE snapshot_pk=? AND parent_id=? ORDER BY source_order,record_id',[p,loop.id],'sir_record_parent_idx'],
        ['SELECT record_id FROM sir_record WHERE snapshot_pk=? AND flow_source_id=?',[p,transition.sourceId],'sir_record_flow_source_idx'],
        ['SELECT record_id FROM sir_record WHERE snapshot_pk=? AND evidence_origin_id=? AND evidence_path=? ORDER BY evidence_start_byte',[p,span.revisionId,span.path],'sir_record_span_idx'],
        ['SELECT source_id FROM sir_reference_index WHERE snapshot_pk=? AND target_id=? AND predicate_iri=?',[p,loop.id,'example'],'sir_reference_in_idx'],
        ['SELECT target_id FROM sir_association WHERE snapshot_pk=? AND source_id=? AND kind=?',[p,loop.id,'StructuralPart'],'sir_association_out_idx']
      ];
      for(const [query,args,index] of queries) {const plan=s.all('EXPLAIN QUERY PLAN '+query,...args).map(r=>String(r.detail)).join('; ');assert(plan.includes(index),plan);console.log(index+': '+plan);}
      s.db.close();
    });
  }
}
PersistenceVerification.run();
