'use strict';
// A retained-source commitment for a sealed compact base. The primary
// publication, its semantic tables and the full independent oracle are absent.
const { assert, dir, hash, fs, fail } = require('../publication/common.cjs');
const { open } = require('../qualification/reference/reader.cjs');
const { connect, config, decode, seal } = require('../independent/database.cjs');
const { key } = require('../independent/publication.cjs');
const { verify } = require('node:crypto');
const { retainedProof } = require('./delta.cjs');

function* excerpts(view) {
  for (const k of view.kept()) {
    const span = view.decode.record(k),
      bytes = view.excerpt(k);
    yield {
      spanId: span.id,
      revisionId: span.revisionId,
      origin: view.origin,
      span,
      bytes,
      excerptSha256: hash(bytes),
    };
  }
}
function check(key, row) {
  assert(
    verify(null, Buffer.from(row.body), key, Buffer.from(row.signature, 'base64')),
    'bad compact preparation signature',
  );
  const value = JSON.parse(row.body);
  assert.equal(value.version, 'prepared-base/1');
  return value;
}
function prepared(index, n, workspace) {
  const item = JSON.parse(fs.readFileSync(dir + '/base-' + index + '-' + n + '.json', 'utf8'));
  const result = check(key(dir), item);
  assert.equal(result.pin.space, workspace);
  assert.equal(result.pin.n, n);
  return result;
}
async function stage(id) {
  const space = 'w' + id;
  const db = await connect(config(dir, space));
  try {
    const pins = (
      await db.query(
        'select pin.* from compact.pin join compact.head h using(space) where space=$1 and pin.n<=h.n order by pin.n',
        [space],
      )
    ).rows;
    assert(pins.length);
    for (const [n, row] of pins.entries()) {
      const start = performance.now();
      const pin = decode(key(dir), row);
      assert.equal(pin.n, n);
      const v = open(dir + '/worker/' + id + '/second-build/archive', n, {
        privateView: true,
        maxMemo: 32768,
      });
      try {
        assert.equal(pin.root, v.root);
        assert.deepEqual(pin.run, v.run);
        assert.equal(pin.revision, v.origin.revision);
        assert.equal(pin.origin.repositoryIdentifier, v.origin.repository);
        const retained = retainedProof(excerpts(v));
        const { body, signature } = seal(dir, {
          version: 'prepared-base/1',
          pin,
          binding: hash(row.body),
          retained,
        });
        fs.writeFileSync(
          dir + '/base-' + id + '-' + n + '.json',
          JSON.stringify({ body, signature: signature.toString('base64') }),
          { flag: 'wx', mode: 0o600 },
        );
        console.log(JSON.stringify({ n, retained, ms: Math.round(performance.now() - start) }));
      } finally {
        v.db.close();
      }
    }
  } finally {
    await db.end();
  }
}
if (require.main === module) stage(process.argv[2]).catch(fail);
module.exports = { prepared, check, excerpts };
