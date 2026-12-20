'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const assert = require('node:assert/strict');
const { hash, createHash } = require('node:crypto');
const { zstdDecompressSync } = require('node:zlib');
const { transaction, decode } = require('./database.cjs');

// Publication consumes a sealed, contiguous batch. No pointer becomes
// eligible for reads before all of its new content has been read back.
function verifyBlock(k, v) {
  const plain = zstdDecompressSync(v, { maxOutputLength: 32 * 1024 * 1024 });
  assert(hash('sha256', plain, 'buffer').equals(k), 'damaged block');
}
async function stage(db, table, p, entries) {
  assert(['block', 'compat'].includes(table));
  const inventory = createHash('sha256');
  let count = 0,
    bytes = 0,
    inserted = 0,
    added = 0,
    batch = [],
    size = 0;
  async function flush() {
    if (!batch.length) return;
    const keys = batch.map((e) => e.k),
      values = batch.map((e) => e.v);
    const wrote = await db.query(
      'insert into compact.' +
        table +
        '(space,key,v,first_n) select $1,k,v,$2 from unnest($3::bytea[],$4::bytea[]) as b(k,v) on conflict do nothing returning octet_length(v)+32 as size',
      [p.space, p.n, keys, values],
    );
    inserted += wrote.rowCount;
    for (const r of wrote.rows) added += r.size;
    const saved = await db.query(
      'select key,v from compact.' +
        table +
        ' where space=$1 and first_n<=$2 and key=any($3::bytea[])',
      [p.space, p.n, keys],
    );
    const map = new Map(saved.rows.map((r) => [r.key.toString('hex'), r.v]));
    for (const { k, v } of batch)
      assert(Buffer.from(v).equals(map.get(k.toString('hex'))), 'block readback');
    batch = [];
    size = 0;
  }
  for (const { k, v } of entries()) {
    verifyBlock(k, v);
    inventory.update(k);
    batch.push({ k: Buffer.from(k), v: Buffer.from(v) });
    bytes += v.length + 32;
    count++;
    size += v.length;
    if (size > 1024 * 1024 || batch.length >= 128) await flush();
  }
  await flush();
  assert.equal(
    inventory.digest('hex'),
    table === 'block' ? p.delta : p.cacheDelta,
    'unbound block',
  );
  return { count, bytes, inserted, added };
}
async function publish(db, key, job, interrupt = async () => {}) {
  return transaction(db, () => append(db, key, job, interrupt));
}

// Use the worker's existing lease-checked transaction when the base and
// delivery must become visible in the same commit.
async function append(db, key, job, interrupt = async () => {}) {
  const { signed, blocks, compat, generation } = job;
  const p = decode(key, { ...job.identity, ...signed });
  const { space, snapshot, n, revision, parent } = p;
  const head = (
    await db.query(
      'select n from compact.head where space=$1 and generation=$2 and expires>clock_timestamp() for update',
      [space, generation],
    )
  ).rows[0];
  assert(head, 'stale lease');
  if (n <= head.n) {
    const old = (await db.query('select * from compact.pin where space=$1 and n=$2', [space, n]))
      .rows[0];
    assert.deepEqual(decode(key, old), p, 'conflicting delivery');
    return { duplicate: true };
  }
  assert.equal(n, head.n + 1, 'gap');
  const prev = (
    await db.query('select * from compact.pin where space=$1 and n=$2', [space, head.n])
  ).rows[0];
  assert.equal(parent, prev ? decode(key, prev).revision : null, 'wrong parent');
  await db.query(
    'insert into compact.pin(space,n,snapshot,revision,parent,body,signature) values($1,$2,$3,$4,$5,$6,$7)',
    [space, n, snapshot, revision, parent, signed.body, signed.signature],
  );
  await interrupt('manifest');
  const written = await stage(db, 'block', p, blocks);
  assert.equal(written.count, p.blocks);
  assert.equal(written.bytes, p.bytes);
  assert.equal(written.inserted, p.blocks);
  await interrupt('content');
  const aux = await stage(db, 'compat', p, compat);
  assert.equal(aux.count, p.aux);
  await interrupt('index');
  const advanced = await db.query(
    'update compact.head set n=$1 where space=$2 and generation=$3 and n=$4 and expires>clock_timestamp() returning n',
    [n, space, generation, head.n],
  );
  assert.equal(advanced.rowCount, 1, 'expired while publishing');
  await interrupt('advance');
  return { written, aux };
}
async function sizes(db) {
  const { rows } = await db.query(
    "select relname,pg_total_relation_size(oid)::int as bytes,pg_indexes_size(oid)::int as indexes from pg_class where relnamespace='compact'::regnamespace and relkind='r' order by relname",
  );
  return Object.fromEntries(rows.map(({ relname, ...rest }) => [relname, rest]));
}
const key = (dir) => fs.readFileSync(path.join(dir, 'verify.pem'));
module.exports = { stage, publish, append, sizes, key, verifyBlock };
