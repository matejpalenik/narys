'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { pins, digest } = require('./worker.cjs');
const { verify } = require('./repeat.cjs');
const { publish, sizes, key } = require('./publication.cjs');
const { bundle } = require('./bundle.cjs');
const { config, connect, empty, seal, decode } = require('./database.cjs');
const log = (v) => console.log(JSON.stringify(v));
const lsn = async (db) => (await db.query('select pg_current_wal_insert_lsn() as at')).rows[0].at;
const wal = async (db, at) =>
  Number(
    (await db.query('select pg_wal_lsn_diff(pg_current_wal_insert_lsn(),$1) as n', [at])).rows[0].n,
  );

async function negatives(lab, db, job, make) {
  const vk = key(lab),
    apply = (j, hook) => publish(db, vk, j, hook);
  const reader = await connect(config(lab, job.identity.space));
  const stats = {};
  try {
    async function invisible() {
      const q = await reader.query(
        'select n,(select count(*)::int from compact.pin) as pins,(select count(*)::int from compact.block) as blocks,(select count(*)::int from compact.compat) as aux from compact.head',
      );
      assert.deepEqual(q.rows, [{ n: -1, pins: 0, blocks: 0, aux: 0 }]);
    }
    for (const stage of ['manifest', 'content', 'index', 'advance']) {
      await assert.rejects(
        apply(job, async (where) => {
          if (where !== stage) return;
          await invisible();
          throw Error('interrupted at ' + stage);
        }),
        /interrupted at/,
      );
      await invisible();
      stats[stage] = true;
    }
    const next = make(1);
    try {
      await assert.rejects(apply(next), /gap/);
    } finally {
      next.close();
    }
    await assert.rejects(apply({ ...job, generation: 0 }), /stale lease/);
    await db.query("update compact.head set expires=now()-interval '1 second' where space=$1", [
      job.identity.space,
    ]);
    await assert.rejects(apply(job), /stale lease/);
    await db.query("update compact.head set expires=now()+interval '2 hours' where space=$1", [
      job.identity.space,
    ]);
    const damaged = Buffer.from(job.signed.signature);
    damaged[0] ^= 1;
    await assert.rejects(
      apply({ ...job, signed: { ...job.signed, signature: damaged } }),
      /untrusted pin/,
    );
    await assert.rejects(apply({ ...job, blocks: function* () {} }), /unbound block/);
    await assert.rejects(apply({ ...job, compat: function* () {} }), /unbound block/);
    await assert.rejects(
      apply({
        ...job,
        blocks: function* () {
          const x = job.blocks().next().value;
          yield { ...x, k: Buffer.alloc(32) };
        },
      }),
      /damaged block/,
    );
    await invisible();
    return {
      rollbacks: stats,
      outOfOrder: true,
      stale: true,
      expired: true,
      signature: true,
      missing: true,
      badIndex: true,
      corruption: true,
    };
  } finally {
    await reader.end();
  }
}
async function ingest(lab, id) {
  const dir = path.join(lab, 'worker', String(id));
  const report = JSON.parse(fs.readFileSync(path.join(dir, 'qualified.json'), 'utf8'));
  const { record, rows } = await verify(dir, id, pins[id], path.join(lab, 'worker'), digest);
  assert.deepEqual(report, record);
  const db = await connect(config(lab)),
    vk = key(lab);
  const make = (n) => bundle(lab, id, report, rows, n, path.join(lab, 'compat-' + randomUUID()));
  try {
    await empty(db);
    for (const [n, input] of rows.inputs.entries()) {
      const job = make(n);
      try {
        if (id === 0 && n === 0) {
          const before = await lsn(db);
          const failures = await negatives(lab, db, job, make);
          log({ failures, wal: await wal(db, before) });
        }
        const at = await lsn(db),
          start = performance.now();
        const result = await publish(db, vk, job);
        const publishMs = performance.now() - start;
        const advanced = await wal(db, at);
        assert.equal(result.duplicate, undefined);
        const { space, snapshot } = job.identity;
        const stored = (
          await db.query('select * from compact.pin where space=$1 and snapshot=$2', [
            space,
            snapshot,
          ])
        ).rows[0];
        const p = decode(vk, stored);
        assert.deepEqual(p, JSON.parse(job.signed.body));
        assert.deepEqual(await publish(db, vk, job), { duplicate: true });
        if (!n) {
          const conflict = seal(lab, { ...p, ordered: '0'.repeat(64) });
          await assert.rejects(
            publish(db, vk, { ...job, signed: conflict }),
            /conflicting delivery/,
          );
        }
        if (input.kind === 'unchanged') assert.equal(result.written.added, 0);
        log({
          id,
          n,
          kind: input.kind,
          revision: p.revision,
          ...job.metrics,
          publishMs,
          wal: advanced,
          ...result,
          manifest: Buffer.byteLength(job.signed.body) + job.signed.signature.length,
          relations: await sizes(db),
        });
      } finally {
        job.close();
      }
    }
    assert.equal(report.archive, await digest(dir));
  } finally {
    await db.end();
  }
}
module.exports = { ingest };
if (require.main === module)
  ingest(process.argv[2], Number(process.argv[3])).catch((e) => {
    console.error(
      e.message.slice(0, 200),
      e.stack
        .split('\n')
        .filter((l) => l.trim().startsWith('at '))
        .slice(0, 4),
    );
    process.exitCode = 1;
  });
