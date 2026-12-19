'use strict';
// A separate consumer. No access to compiler scratch. Never install a grant.
const { assert, log, hash } = require('../qualification/reference/baseline/env.cjs');
const { Blocks } = require('../qualification/reference/blocks.cjs');
const { readNative } = require('../qualification/reference/receipt.cjs');
const { open } = require('../qualification/reference/reader.cjs');
const { decode } = require('../qualification/reference/binding.cjs');
const { scope } = require('../qualification/reference/identity.cjs');
const { replay } = require('../reuse/audit.cjs');
const { observe, fail } = require('../reuse/observe.cjs');
const { zstdDecompressSync } = require('node:zlib');

// Verify every physical block in the new archive once. This includes edge
// and posting pages that a compatibility export alone would not have read.
function checkBlocks(db) {
  let count = 0;
  for (const { k, v } of db.db.prepare('SELECT k,v FROM blocks').iterate()) {
    const raw = zstdDecompressSync(v, { maxOutputLength: 32 * 1024 * 1024 });
    assert.equal(hash(raw), Buffer.from(k).toString('hex'), 'bad block');
    count++;
  }
  return count;
}
function compare(x, dir, control, i, full) {
  const before = performance.now(),
    view = open(dir, i, { privateView: true, maxMemo: 32768 });
  try {
    const n = readNative(view.db, i);
    assert.deepEqual(view.origin, x.origin);
    assert(!view.db.db.prepare("SELECT 1 FROM sqlite_schema WHERE name='native_grants'").get());
    const grants = new Blocks(control);
    let evidence;
    try {
      const data = grants.db.prepare('SELECT b FROM native_grants WHERE n=?').get(i);
      assert(data, 'missing independent grant');
      // Bind the original signature to the NEW output, not the original store.
      evidence = decode(data.b, n, i);
      assert.equal(evidence.scope, scope(x));
    } finally {
      grants.close();
    }
    const boundMs = performance.now() - before;
    const blocks = i === 0 ? checkBlocks(view.db) : 0;
    const result = {
      index: i,
      revision: x.origin.revision,
      root: n.root,
      indexRoot: n.indexRoot,
      boundMs,
      blocks,
    };
    if (!full) return result;
    const start = performance.now();
    const actual = replay(view, x);
    assert.equal(actual.assembly, evidence.assembly);
    assert.equal(actual.ordered, evidence.ordered);
    return { ...result, ...actual, exportMs: performance.now() - start };
  } finally {
    view.db.close();
  }
}
async function audit() {
  const { PROFILE, OUTPUT, ARCHIVE } = process.env;
  const [dir, arg, mode] = process.argv.slice(2);
  assert(OUTPUT && ['generated', 'history'].includes(PROFILE));
  assert(['export', 'roots'].includes(mode));
  const i = Number(arg);
  let x;
  if (PROFILE === 'generated') x = require('../dependencies/cases.cjs').cases()[i].x;
  else {
    const source = require('../qualification/reference/baseline/source.cjs');
    x = source.input(source.revisions[i]);
  }
  const { value, calls, cpuMs, ms } = await observe(
    () => compare(x, dir, ARCHIVE, i, mode === 'export'),
    true,
  );
  log({ ...value, calls, ms, cpuMs, peakKiB: process.resourceUsage().maxRSS });
}
if (require.main === module) audit().catch(fail);
module.exports = { compare, checkBlocks };
