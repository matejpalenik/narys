'use strict';
// Postflight only. Compare the complete block inventories, including postings
// not visited by an export. Never pass a reference database to the writer.
const { DatabaseSync } = require('node:sqlite');
const { createHash } = require('node:crypto');
const { join } = require('node:path');
const assert = require('node:assert/strict');

function inventory(dir) {
  const db = new DatabaseSync(join(dir, 'blocks.sqlite'), { readOnly: true });
  const keys = createHash('sha256');
  const stored = createHash('sha256');
  let count = 0;
  try {
    for (const { k, v } of db.prepare('SELECT k,v FROM blocks ORDER BY k').iterate()) {
      assert.equal(k.length, 32);
      const n = Buffer.alloc(4);
      n.writeUInt32BE(v.length);
      keys.update(k);
      stored.update(k).update(n).update(v);
      count++;
    }
    assert(count > 0);
    return { count, keys: keys.digest('hex'), stored: stored.digest('hex') };
  } finally {
    db.close();
  }
}
const [source, candidate = source] = process.argv.slice(2);
const reference = inventory(join(source, 'stream'));
for (const name of ['stream', 'serial', 'one', 'two', 'matched']) {
  const path =
    name === 'stream' || name === 'serial' ? join(source, name) : join(candidate, name, 'archive');
  const result = name === 'stream' ? reference : inventory(path);
  assert.deepEqual(result, reference, name + ' block inventory');
  console.log(JSON.stringify({ name, ...result }));
}
