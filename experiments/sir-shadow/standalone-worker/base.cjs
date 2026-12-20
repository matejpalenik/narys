'use strict';
const { DatabaseSync } = require('node:sqlite');
const { assert, fs, hash } = require('../publication/common.cjs');
const { check } = require('../native-worker/base.cjs');
const { decode } = require('../independent/database.cjs');
const { verifyBlock } = require('../independent/publication.cjs');
const { workspace } = require('../integration/control.cjs');
function directories(old) {
  const byDigest = new Map();
  for (const dir of fs.readdirSync(old).filter((x) => /^compat-[a-f0-9-]+$/.test(x))) {
    const db = new DatabaseSync(old + '/' + dir + '/blocks.sqlite', { readOnly: true });
    try {
      const keys = Buffer.concat(
        db
          .prepare('select k from blocks order by k')
          .all()
          .map((row) => row.k),
      );
      byDigest.set(hash(keys), keys);
    } finally {
      db.close();
    }
  }
  return byDigest;
}
async function load(db, old, authority, save, count) {
  const indexes = directories(old);
  const totals = { pins: 0, block: 0, compat: 0 };
  for (let id = 0; id < count; id++) {
    const space = 'w' + id;
    const pins = (
      await db.query(
        'select p.* from compact.pin p join compact.head h using(space) where p.space=$1 and p.n<=h.n order by p.n',
        [space],
      )
    ).rows;
    assert.equal(pins.length, 10);
    let parent = null;
    const seen = { block: new Set(), compat: new Set() };
    for (const [n, row] of pins.entries()) {
      const p = decode(authority, row);
      assert.equal(p.n, n);
      assert.equal(p.parent, parent);
      parent = p.revision;
      const file = 'base-' + id + '-' + n + '.json',
        signed = fs.readFileSync(old + '/' + file, 'utf8');
      const stage = check(authority, JSON.parse(signed));
      assert.deepEqual(stage.pin, p);
      assert.equal(stage.binding, hash(row.body));
      save(file, signed);
      const blocks = fs.readFileSync(old + '/worker/' + id + '/first-build/delta-' + n);
      assert.equal(hash(blocks), p.delta);
      assert.equal(blocks.length, p.blocks * 32);
      const compat = indexes.get(p.cacheDelta);
      assert(compat && compat.length === p.aux * 32);
      for (const [table, keys] of [
        ['block', blocks],
        ['compat', compat],
      ]) {
        const inventory = seen[table];
        const expected = new Set();
        for (let i = 0; i < keys.length; i += 32) {
          const k = keys.subarray(i, i + 32).toString('hex');
          if (!inventory.has(k)) expected.add(k);
        }
        const rows = (
          await db.query('select key,v from compact.' + table + ' where space=$1 and first_n=$2', [
            space,
            n,
          ])
        ).rows;
        for (const b of rows) {
          verifyBlock(b.key, b.v);
          const k = b.key.toString('hex');
          assert(expected.delete(k), 'unexpected compact block');
          inventory.add(k);
          totals[table]++;
        }
        assert.equal(expected.size, 0, 'incomplete signed base');
      }
      if (!n)
        await workspace(db, space, {
          repository: p.origin.repositoryIdentifier,
          revision: p.revision,
        });
      await db.query('insert into native.base(space,snapshot,binding) values ($1,$2,$3)', [
        space,
        p.snapshot,
        stage.binding,
      ]);
      await db.query('insert into native.sir_revision values($1,$2,$3)', [
        space,
        p.revision,
        p.origin.repositoryIdentifier,
      ]);
      const snapshotKey = (await db.query("select nextval('native.snapshot_keys')::text as k"))
        .rows[0].k;
      const seal = {
        workspaceId: space,
        snapshotKey,
        snapshotId: p.snapshot,
        sourceRevisionId: p.origin.id,
        schemaVersion: p.version,
        payloadVersion: '1',
        verifierVersion: 'compact-base/1',
        headerDigest: stage.binding,
      };
      await db.query("insert into native.sir_snapshot values($1,$2,$3,$4,$5,$2,$3,$6,'sealed')", [
        snapshotKey,
        space,
        p.snapshot,
        p.revision,
        p.origin.id,
        seal,
      ]);
      await db.query(
        `insert into native.sir_workspace_head(workspace_id,desired_revision_identifier,target_generation,activated_generation,active_snapshot_pk) values($1,$2,$3,$3,$4)
   on conflict(workspace_id) do update set desired_revision_identifier=excluded.desired_revision_identifier,target_generation=excluded.target_generation,activated_generation=excluded.activated_generation,active_snapshot_pk=excluded.active_snapshot_pk`,
        [space, p.revision, n + 1, snapshotKey],
      );
      totals.pins++;
    }
  }
  return totals;
}
module.exports = { load };
