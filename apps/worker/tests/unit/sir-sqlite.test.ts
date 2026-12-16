import { describe, expect, it } from 'vitest';
import { TypeScriptSirAnalysis } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

const schema = `import { DatabaseSync as Connection } from 'node:sqlite';
export const live = new Connection(':memory:');
export const archive = new Connection(':memory:');
live.exec('CREATE TABLE parcels (id INTEGER PRIMARY KEY, label TEXT)');
archive.exec('CREATE TABLE parcels (id INTEGER PRIMARY KEY, label TEXT)');`;
function extract(queries: string) {
  const files = new Map([
    ['data.ts', Buffer.from(schema)],
    [
      'ops.ts',
      Buffer.from(
        `import { live as store, archive } from './data';
` + queries,
      ),
    ],
  ]);
  const origin = { repository: 'shipping/ledger', revision: '8'.repeat(40) };
  const draft = new TypeScriptSirAnalysis().extract({
    files: [...files].map(([path, bytes]) => ({ path, bytes })),
    origin,
    startedAt: '2026-12-05T00:00:00Z',
  });
  draft.verifyEvidence({ read: (_, path) => files.get(path) }, origin, []);
  const snapshot = draft.candidate();
  const excerpt = (id: string) => {
    const span = snapshot.records.find((row) => row.id === id);
    if (span?.kind !== 'SourceSpan') throw Error('Missing evidence');
    return files.get(span.path)?.subarray(span.startByte, span.endByteExclusive).toString();
  };
  const tables = snapshot.records.filter((row) => row.kind === 'sql_database.Table');
  const effects = snapshot.records.filter((row) => row.kind === 'sql_database.StatementEffect');
  const statements = snapshot.records.filter(
    (row) => row.kind === 'sql_database.SqlStatementDefinition',
  );
  return { snapshot, excerpt, tables, effects, statements };
}

describe('literal SQLite statement effects', () => {
  it.each([
    ['store.exec = () => {};', ['read']],
    ['store.prepare = () => ({ run() {} });', ['read']],
    ["const alias = store; alias['exec'] = () => {};", ['read']],
    ['Object.assign(store, { exec() {} });', ['read']],
    [
      'class Client {constructor(private readonly conn:any){} replace(){this.conn.exec = () => {};}} new Client(store).replace();',
      ['read'],
    ],
    ["import { DatabaseSync as Driver } from 'node:sqlite'; Driver.prototype.exec = () => {};", []],
    [
      "import * as sqlite from 'node:sqlite'; sqlite.DatabaseSync.prototype.prepare = () => {};",
      [],
    ],
  ] as const)('does not trust SQLite dispatch after %s', (replacement, expected) => {
    const { snapshot, effects } = extract(`
      ${replacement}
      export function apply(){
        store.exec('DELETE FROM parcels');
        store.prepare('DELETE FROM parcels').run();
        archive.prepare('SELECT * FROM parcels').all();
      }
    `);
    const actions = effects.flatMap((e) => e.extensions?.['sql_database.actionKind']);
    expect(actions).toEqual(expected);
    const calls = snapshot.associations.filter(
      (a) => a.kind === 'sql_database.HasStatementInvocation',
    );
    expect(calls).toHaveLength(expected.length);
    expect(
      snapshot.coverage.some(
        (c) => c.analysis === 'sql_database' && c.status === 'partial' && c.gapIds.length > 0,
      ),
    ).toBe(true);
  });
  it('withholds the injected binding if a readonly field is replaced through an alias', () => {
    const { snapshot, effects } = extract(`
      class Repo { constructor(public readonly conn:any){} erase(){this.conn.exec('DELETE FROM parcels');} }
      const live = new Repo(store);
      const alias = live;
      Object.assign(alias, {conn:archive});
      export function entry(){live.erase();}
    `);
    expect(effects).toHaveLength(0);
    expect(
      snapshot.associations.some((a) => a.kind === 'sql_database.HasStatementInvocation'),
    ).toBe(false);
    expect(
      snapshot.coverage.some((c) => c.analysis === 'sql_database' && c.status === 'partial'),
    ).toBe(true);
  });
  it('links the exact issuing call, including a stored statement, and excludes preparation', () => {
    const { snapshot, excerpt } = extract(`
      function dispatch(n:number){
        const q=store.prepare('UPDATE parcels SET label = ? WHERE id = ?');
        store.prepare('DELETE FROM parcels');
        if(n)q.run('x',n);
        { const q = other(); q.run('wrong',0); }
        store.exec('INSERT INTO parcels VALUES (8, NULL)');
        return store.prepare('SELECT * FROM parcels').all();
      }
      function entry(){return dispatch(2);}
    `);
    const rows = new Map(snapshot.records.map((record) => [record.id, record]));
    const pairs = snapshot.associations
      .filter((a) => a.kind === 'sql_database.HasStatementInvocation')
      .map((a) => [
        excerpt(rows.get(a.sourceId)?.evidenceIds[0] ?? ''),
        excerpt(rows.get(a.targetId)?.evidenceIds[0] ?? ''),
      ]);
    expect(pairs).toEqual([
      ['UPDATE parcels SET label = ? WHERE id = ?', "q.run('x',n)"],
      [
        'INSERT INTO parcels VALUES (8, NULL)',
        "store.exec('INSERT INTO parcels VALUES (8, NULL)')",
      ],
      ['SELECT * FROM parcels', "store.prepare('SELECT * FROM parcels').all()"],
    ]);
    const entry = snapshot.records.find(
      (r) => r.kind === 'CallSite' && excerpt(r.evidenceIds[0] ?? '') === 'dispatch(2)',
    );
    if (entry?.kind !== 'CallSite') throw Error('Missing call.');
    expect(entry.applicableBindingIds.map((id) => rows.get(id))).toMatchObject([
      { bindingLevel: 'declared' },
      { bindingLevel: 'implementation' },
    ]);
  });
  it('keeps implementation evidence for distinct services that reuse an unchanged readonly store', () => {
    const { snapshot } = extract(`
      interface Port{ load():unknown; put():unknown }
      class Depot implements Port{
        load(){return store.prepare('SELECT * FROM parcels').all();}
        put(){return store.prepare('DELETE FROM parcels').run();}
      }
      class Dispatch {
        constructor(private readonly port:Port){}
        first(){return this.port.load();}
        second(){return this.port.put();}
      }
      const depot=new Depot();
      const a=new Dispatch(depot);
      const b=new Dispatch(depot);
      function choose(){a.first();a.second();b.first();}
    `);
    const implementations = snapshot.records.filter(
      (row) =>
        row.kind === 'TargetBinding' && row.bindingLevel === 'implementation' && row.contextId,
    );
    expect(implementations).toHaveLength(3);
    expect(snapshot.contexts).toHaveLength(2);
  });
  it('rejects a method replaced through another consumer of the same dependency', () => {
    const { snapshot } = extract(`
      interface Port{ put():unknown }
      class Depot implements Port{put(){store.exec('DELETE FROM parcels')}}
      class Dispatch{constructor(public readonly port:Port){} send(){return this.port.put()}}
      const depot=new Depot();
      const b=new Dispatch(depot);
      b.port.put=()=>0;
      const a=new Dispatch(depot);
      export function entry(){a.send()}
    `);
    expect(
      snapshot.records.filter(
        (row) =>
          row.kind === 'TargetBinding' && row.bindingLevel === 'implementation' && row.contextId,
      ),
    ).toEqual([]);
  });
  it('distinguishes locally held module statements from exported handles', () => {
    const { snapshot, excerpt } = extract(`
      const local=store.prepare('SELECT * FROM parcels');
      export const exposed=store.prepare('DELETE FROM parcels');
      export function inspect(){exposed.run();return local.all();}
    `);
    const issues = snapshot.associations.filter(
      (a) => a.kind === 'sql_database.HasStatementInvocation',
    );
    expect(
      issues.map((a) =>
        excerpt(snapshot.records.find((r) => r.id === a.targetId)?.evidenceIds[0] ?? ''),
      ),
    ).toEqual(['local.all()']);
  });
  it('withholds execution links for replaced or escaped prepared statements', () => {
    const { snapshot } = extract(`
      function dispatch(){
        const q=store.prepare('DELETE FROM parcels');
        q.run=()=>{};
        q.run();
        const second=store.prepare('DELETE FROM parcels');
        replace(second);
        second.run();
      }
    `);
    expect(
      snapshot.associations.filter((a) => a.kind === 'sql_database.HasStatementInvocation'),
    ).toEqual([]);
  });
  it.each(['depot.put=()=>0;', 'replace(depot);', 'Object.assign(depot, replacement);'])(
    'does not reuse mutable dependencies after %s',
    (mutation) => {
      const { snapshot } = extract(`
      interface Port{ put():unknown }
      class Depot implements Port{put(){return store.prepare('DELETE FROM parcels').run();}}
      class Dispatch {
        constructor(private readonly port:Port){}
        send(){return this.port.put();}
      }
      const depot=new Depot();
      const a=new Dispatch(depot);
      const b=new Dispatch(depot);
      ${mutation}
      function choose(){a.send();b.send();}
    `);
      expect(
        snapshot.records.filter(
          (row) =>
            row.kind === 'TargetBinding' && row.bindingLevel === 'implementation' && row.contextId,
        ),
      ).toEqual([]);
    },
  );
  it('resolves aliases and constructor receivers by allocation and retains exact SQL spans', () => {
    const result = extract(`class Shipping {
      constructor(private readonly conn: import("node:sqlite").DatabaseSync) {}
      save(){return this.conn.prepare("UPDATE parcels SET label = ? WHERE id = ?").run('box',1);}
    }
    const s=new Shipping(store);
    const title='🚢';store.prepare('SELECT label FROM PARCELS WHERE id = ?').get(1);
    store.prepare('INSERT INTO parcels (id, label) VALUES (?, ?)').run(1,title);
    archive.prepare('DELETE FROM parcels WHERE id = ?').run(1);`);
    expect(result.tables).toHaveLength(2);
    expect(
      result.effects.map((e) => e.extensions?.['sql_database.actionKind']?.[0]).sort(),
    ).toEqual(['delete', 'insert', 'read', 'update']);
    expect(result.statements.map((s) => result.excerpt(s.evidenceIds[0] ?? '')).sort()).toEqual([
      'DELETE FROM parcels WHERE id = ?',
      'INSERT INTO parcels (id, label) VALUES (?, ?)',
      'SELECT label FROM PARCELS WHERE id = ?',
      'UPDATE parcels SET label = ? WHERE id = ?',
    ]);
    const refs = result.snapshot.records.filter((r) => r.kind === 'sql_database.TargetReference');
    expect(new Set(refs.map((r) => r.extensions?.['sql_database.resolvesTo']?.[0])).size).toBe(2);
    expect(result.snapshot.ontology.modules).toContain('sql_database');
  });
  it('withholds ambiguous injection, dynamic SQL, compound statements, joins, shadowing and missing targets', () => {
    const { effects, snapshot } = extract(`
      class Repo {constructor(private readonly conn: any){} get(){this.conn.prepare('SELECT id FROM parcels')}}
      new Repo(store);new Repo(archive);
      function other(store:any){store.prepare('DELETE FROM parcels')}
      store.prepare('SELECT id FROM parcels JOIN other ON parcels.id = other.id');
      store.prepare('SELECT id FROM parcels; DELETE FROM parcels');
      store.prepare('SELECT id FROM ' + name);
      store.prepare('SELECT * FROM unknown_table');
      store.prepare('DELETE FROM parcels WHERE id IN (SELECT id FROM other)');
      store.prepare('SELECT * FROM parcels');
    `);
    expect(effects).toHaveLength(1);
    expect(effects[0]?.extensions?.['sql_database.actionKind']).toEqual(['read']);
    expect(
      snapshot.coverage.some(
        (c) => c.analysis === 'sql_database' && c.status === 'partial' && c.gapIds.length > 0,
      ),
    ).toBe(true);
  });
  it('does not accept a broken SQL prefix or a constructor that changes its database', () => {
    const { effects, snapshot } = extract(`
      class Repo {constructor(private readonly conn:any){this.conn=archive;} read(){this.conn.prepare('SELECT * FROM parcels');}}
      new Repo(store);
      store.prepare('CREATE SELECT * FROM parcels');
      store.prepare('INSERT UPDATE parcels SET label = ?');
      store.prepare('SELECT id FROM parcels WHERE label = ? UNION SELECT * FROM parcels');
    `);
    expect(effects).toHaveLength(0);
    expect(
      snapshot.coverage.some((c) => c.analysis === 'sql_database' && c.status === 'partial'),
    ).toBe(true);
  });
  it('ignores a lookalike driver and an unallocated parameter', () => {
    const { effects } = extract(`class DatabaseSync {prepare(s:string){}}
    const other=new DatabaseSync();
    other.prepare('SELECT * FROM parcels');
    function remove(db:any){db.prepare('DELETE FROM parcels');}`);
    expect(effects).toHaveLength(0);
  });
});
