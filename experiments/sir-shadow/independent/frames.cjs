'use strict';
// A separate read-only diagnostic for the JSON byte charges in store.select.
// Verify each historical signature. Retain lengths and digests only.
const assert = require('node:assert/strict');
const { hash } = require('node:crypto');
const { pins } = require('./worker.cjs');
const { config, connect, decode } = require('./database.cjs');
const { key } = require('./publication.cjs');
async function frames(lab) {
  const publicKey = key(lab);
  for (const id of pins.keys()) {
    const space = 'w' + id;
    const db = await connect(config(lab, space));
    try {
      const { rows } = await db.query(
        'select p.* from compact.pin p join compact.head h using(space) where p.space=$1 and p.n<=h.n order by p.n',
        [space],
      );
      assert.equal(rows.length, 10);
      for (const row of rows) {
        const p = decode(publicKey, row);
        assert.equal(p.space, space);
        const { signature, ...body } = row;
        console.log(
          JSON.stringify({
            id,
            n: p.n,
            revision: p.revision,
            frame: hash('sha256', JSON.stringify(body)),
            bytes: Buffer.byteLength(JSON.stringify(row)),
            signatureBytes: signature.byteLength,
            signatureJSON: Buffer.byteLength(JSON.stringify(signature)),
          }),
        );
      }
    } finally {
      await db.end();
    }
  }
}
if (require.main === module)
  frames(process.argv[2]).catch((e) => {
    console.error(e.code ?? e.name);
    process.exitCode = 1;
  });
