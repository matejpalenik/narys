'use strict';
// Post-restart audit is deliberately exhaustive. Never run this in the
// request path. Include old lookup pages and every historical binding.
const assert = require('node:assert/strict');
const path = require('node:path');
const { connect, config, decode, empty } = require('./database.cjs');
const { key, sizes, verifyBlock } = require('./publication.cjs');
const { pins, digest } = require('./worker.cjs');
const { verify } = require('./repeat.cjs');

async function audit(lab) {
  const db = await connect(config(lab)),
    vk = key(lab);
  try {
    await empty(db);
    const report = { pins: 0, inventory: {}, relations: await sizes(db) };
    for (const table of ['block', 'compat']) {
      const totals = { blocks: 0, bytes: 0 };
      let after = ['', Buffer.alloc(0)];
      for (;;) {
        const { rows } = await db.query(
          'select space,key,v from compact.' +
            table +
            ' where (space,key)>($1,$2) order by space,key limit 128',
          after,
        );
        if (!rows.length) break;
        for (const { space, key, v } of rows) {
          verifyBlock(key, v);
          totals.blocks++;
          totals.bytes += 32 + v.length;
          after = [space, key];
        }
      }
      report.inventory[table] = totals;
    }
    for (const [id, pin] of pins.entries()) {
      const root = path.join(lab, 'worker');
      const { rows: worker } = await verify(path.join(root, String(id)), id, pin, root, digest);
      const { rows } = await db.query(
        'select p.* from compact.pin p join compact.head h using(space) where p.space=$1 and p.n<=h.n order by p.n',
        ['w' + id],
      );
      assert.equal(rows.length, worker.wire.length);
      for (const [n, row] of rows.entries()) {
        const current = decode(vk, row),
          verified = worker.wire[n];
        assert.equal(current.n, n);
        for (const field of ['root', 'revision', 'indexRoot', 'binding'])
          assert.equal(current[field], verified[field]);
        assert.equal(current.snapshot, verified.proof.snapshotId);
        assert.equal(current.assembly, verified.proof.assembly);
        assert.equal(current.ordered, verified.proof.ordered);
        assert.equal(current.evidence, verified.proof.excerpts);
        assert.equal(current.input, verified.inputScope);
        assert.equal(current.parent, n ? rows[n - 1].revision : null);
        report.pins++;
      }
    }
    report.scenes = (await db.query('select count(*)::int as n from compact.scene')).rows[0].n;
    console.log(JSON.stringify(report));
  } finally {
    await db.end();
  }
}
audit(process.argv[2]).catch((e) => {
  console.error(
    e.message.slice(0, 200),
    e.stack
      .split('\n')
      .filter((l) => l.trim().startsWith('at '))
      .slice(0, 3),
  );
  process.exitCode = 1;
});
