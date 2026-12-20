'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { config, connect, decode } = require('./database.cjs');
const { key, verifyBlock } = require('./publication.cjs');
const { channel } = require('./bridge.cjs');
const { open, transport, read } = require('./reader.cjs');
const { directory } = require('./bundle.cjs');
const { Blocks } = require('../qualification/reference/blocks.cjs');
const { execute, budget } = require('../qualification/reference/requests.cjs');
const { digest } = require('./journey.cjs');
const { pins } = require('./worker.cjs');
const lines = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').map(JSON.parse);
async function run(lab) {
  for (const i of pins.keys()) {
    const space = 'w' + i,
      settings = config(lab, space);
    const cold = lines(path.join(lab, 'oracle-' + i + '.jsonl'));
    const labels = lines(path.join(lab, 'ingest-' + i + '.log'));
    const db = await connect(settings);
    const port = channel(settings);
    try {
      const native = (p, k, aux) => {
        assert(!aux, 'compatibility read during rebuild');
        return port.get(p, k, false);
      };
      for (const n of [0, labels.find((row) => row.kind === 'unchanged').n]) {
        const t = performance.now();
        const row = (
          await db.query('select * from compact.pin where n=$1 and space=$2', [n, space])
        ).rows[0];
        const p = decode(key(lab), row);
        const view = open(transport({ get: native }, p), n, { maxMemo: 32768 });
        const dir = fs.mkdtempSync(path.join(lab, 'regenerate-')) + '/pages';
        const result = directory(view, dir, !!p.cache.callers);
        const rebuildMs = performance.now() - t;
        assert.deepEqual(result.root, p.cache);
        const cache = new Blocks(dir);
        try {
          let count = 0,
            bytes = 0;
          const h = createHash('sha256');
          for (const { k, v } of cache.db.prepare('select k,v from blocks order by k').iterate()) {
            verifyBlock(k, v);
            count++;
            bytes += k.byteLength + v.byteLength;
            h.update(k);
          }
          assert.equal(count, p.aux);
          assert.equal(h.digest('hex'), p.cacheDelta);
          const control = budget({});
          const source = {
            get: (pin, k, aux) => (aux ? cache.lookup.get(k) : native(pin, k, false)),
          };
          const handler = read(source, p, control);
          try {
            const query = {
              kind: 'page',
              scope: { kind: 'modules' },
              snapshotId: p.snapshot,
              limit: 9,
            };
            const { res } = await execute(handler.reader, control, query);
            assert.equal(res.kind, 'ready');
            assert.equal(
              digest({ ...res.value, nextCursor: !!res.value.nextCursor }),
              cold[n].entries.find((v) => v.label === 'modules').hash,
            );
            console.log(
              JSON.stringify({
                i,
                n,
                revision: p.revision,
                rebuildMs,
                contentReads: view.db.reads,
                contentBytes: view.db.byteReads,
                cacheBlocks: count,
                cacheBytes: bytes,
                workingBytes: result.scratchBytes,
                sqliteBytes: fs.statSync(path.join(dir, 'blocks.sqlite')).size,
                lookupBlocks: handler.stats().blocks,
                matched: true,
              }),
            );
          } finally {
            handler.close();
          }
        } finally {
          cache.close();
          view.db.close();
        }
      }
    } finally {
      await port.close();
      await db.end();
    }
  }
}
run(process.argv[2]).catch((e) => {
  console.error(
    e.message.slice(0, 200),
    e.stack
      .split('\n')
      .filter((l) => l.trim().startsWith('at '))
      .slice(0, 3),
  );
  process.exitCode = 1;
});
