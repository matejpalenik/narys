'use strict';
const { fs, assert, path, hash, log } = require('../qualification/reference/baseline/env.cjs');
const { revisions, input } = require('../qualification/reference/git-input.cjs');
const { Session } = require('../replay-cost/session.cjs');
const { observe, fail } = require('../reuse/observe.cjs');
const { scope, series } = require('../qualification/reference/identity.cjs');
const { open } = require('../qualification/reference/reader.cjs');
const { lanes } = require('../qualification/reference/lanes.cjs');
const { readNative } = require('../qualification/reference/receipt.cjs');
const { inventoryOf } = require('./inputs.cjs');
const { comparePrefix } = require('./wire.cjs');

// Verification-only side pass on the closed application of all edits.
// No full SIR reconstruction, source excerpts or raw rows in the result.
function audit(dir, row, x, file) {
  const view = open(dir, row.index, { privateView: true, maxMemo: 32768 });
  try {
    const { root, indexRoot } = readNative(view.db, row.index);
    assert.equal(root, row.root);
    assert.equal(indexRoot, row.indexRoot);
    const { meta, members } = lanes(view, x);
    const { run, ...header } = meta;
    assert.equal(run.startedAt, x.startedAt);
    const files = new Map(x.files.map((f) => [f.path, f.bytes]));
    const kept = series();
    for (const [record, bytes] of members(true)) {
      if (bytes === null) continue;
      assert.equal(record.kind, 'SourceSpan');
      const expected = files.get(record.path).subarray(record.startByte, record.endByteExclusive);
      assert(expected.equals(bytes), 'wrong retained excerpt');
      kept.add([record.id, record.revisionId, hash(bytes)]);
    }
    const result = comparePrefix(file, header);
    assert.equal(result.original, row.digest);
    assert.equal(row.readback, row.digest);
    return { ...result, evidence: kept.finish() };
  } finally {
    view.db.close();
  }
}
async function run() {
  const [dir, destination] = process.argv.slice(2);
  const scratch = process.env.OUTPUT;
  assert(dir && scratch && !process.env.ARCHIVE && !process.env.NATIVE_CONTROL);
  fs.mkdirSync(scratch, { mode: 0o700 });
  const { repository } = JSON.parse(fs.readFileSync(process.env.STUDY_TARGET));
  const session = new Session({
    dir,
    scratch,
    workspace: 'local',
    generation: '1',
    authorize: (o) => o.repository === repository && revisions.includes(o.revision),
  });
  const tickets = [];
  try {
    for (const [index, revision] of revisions.entries()) {
      const start = performance.now(),
        x = input(revision),
        acquisitionMs = performance.now() - start;
      const { value, ...cost } = await observe(async () => {
        global.gc();
        return session.validate(index, x);
      });
      assert.equal(value.inputScope, scope(x));
      assert.equal(cost.calls.admissions + cost.calls.drafts, 0);
      assert.equal(cost.calls.jena, value.kind === 'checked' ? 1 : 0);
      assert(!value.proof || !('snapshotId' in value.proof));
      log({
        ...value,
        problem: inventoryOf(x).problem,
        acquisitionMs,
        ...cost,
        peakKiB: process.resourceUsage().maxRSS,
      });
      if (destination) tickets.push(value);
    }
    assert(!require.cache[require.resolve('../qualification/reference/reduce.cjs')]);
    const sealStart = performance.now();
    session.seal();
    const sealMs = performance.now() - sealStart;
    if (!destination) return;
    const fd = fs.openSync(destination, 'wx', 0o600);
    try {
      for (const [index, ticket] of tickets.entries()) {
        const start = performance.now(),
          x = input(revisions[index]),
          acquisitionMs = performance.now() - start;
        const { value, ...cost } = await observe(async () => {
          global.gc();
          return session.export(ticket, x);
        }, true);
        const { file, ...row } = value;
        try {
          const auditStart = performance.now();
          const extra = audit(dir, row, x, file);
          fs.writeFileSync(
            fd,
            JSON.stringify({
              ...row,
              ...cost,
              ...extra,
              auditMs: performance.now() - auditStart,
              acquisitionMs,
              sealMs: index ? 0 : sealMs,
              peakKiB: process.resourceUsage().maxRSS,
            }) + '\n',
          );
        } finally {
          fs.unlinkSync(file);
          fs.rmdirSync(path.dirname(file));
        }
      }
    } finally {
      fs.closeSync(fd);
    }
  } finally {
    session.close();
  }
}
run().catch(fail);
