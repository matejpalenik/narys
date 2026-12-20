'use strict';
// A test-only foreign key target. Never seed the key from the header that
// references it. A signed compact origin must independently name the revision.
const { assert, hash } = require('../publication/common.cjs');
const { connect, config, decode } = require('../independent/database.cjs');
const { key } = require('../independent/publication.cjs');
const { decode: delivery } = require('../native-worker/receipt.cjs');
async function originKeys(root, client) {
  const authority = key(root + '/shadow'),
    db = await connect(config(root));
  const pins = new Map(),
    origins = new Map();
  const pair = (w, s) => JSON.stringify([w, s]);
  try {
    for (const row of (
      await db.query(
        'select p.* from compact.pin p join compact.head h using(space) where p.n<=h.n',
      )
    ).rows) {
      const pin = decode(authority, row);
      const id = pair(pin.space, pin.snapshot);
      assert(!pins.has(id));
      pins.set(id, { pin, binding: hash(row.body) });
      origins.set(id, pin.origin);
    }
  } finally {
    await db.end();
  }
  for (const row of (await client.query('select * from native.delivery')).rows) {
    const p = delivery(authority, row, row.space, row.workspace, row.snapshot);
    const { pin, binding } = pins.get(pair(p.space, p.base));
    assert.equal(p.root, pin.root);
    assert.equal(p.binding, binding);
    assert.deepEqual(p.origin, pin.origin);
    assert.deepEqual(p.target.origins, [pin.origin]);
    const id = pair(p.workspace, p.snapshot);
    assert(!origins.has(id));
    origins.set(id, pin.origin);
  }
  await client.query(`create table native.origin_key(
    workspace_id text not null, snapshot_pk bigint primary key, snapshot_id text not null,
    revision_identifier text not null, source_revision_id text not null,
    unique(workspace_id,snapshot_pk,snapshot_id,revision_identifier,source_revision_id)
 )`);
  const headers = (
    await client.query(`select s.workspace_id,s.snapshot_pk,s.snapshot_id,r.repository_identifier
   from sir_snapshot s join sir_revision r using(workspace_id,revision_identifier)`)
  ).rows;
  assert.equal(headers.length, origins.size);
  for (const h of headers) {
    const origin = origins.get(pair(h.workspace_id, h.snapshot_id));
    assert.equal(origin.kind, 'SourceRevision');
    assert.equal(origin.repositoryIdentifier, h.repository_identifier);
    await client.query('insert into native.origin_key values ($1,$2,$3,$4,$5)', [
      h.workspace_id,
      h.snapshot_pk,
      h.snapshot_id,
      origin.revisionIdentifier,
      origin.id,
    ]);
  }
  await client.query(`alter table public.sir_snapshot add constraint sir_snapshot_source_record_fk
   foreign key(workspace_id,snapshot_pk,snapshot_id,revision_identifier,source_revision_id)
   references native.origin_key(workspace_id,snapshot_pk,snapshot_id,revision_identifier,source_revision_id)
   deferrable initially deferred`);
  return origins.size;
}
module.exports = { originKeys };
