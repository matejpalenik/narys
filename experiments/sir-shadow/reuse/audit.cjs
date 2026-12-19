'use strict';
// Deliberately separate, expensive public-compatibility check. No full control
// results enter the reader. Compare the output in verify.cjs after both exit.
const { assert, fs, hash, log } = require('../qualification/reference/baseline/env.cjs');
const { series, stamp, scope } = require('../qualification/reference/identity.cjs');
const { reduce } = require('../qualification/reference/reduce.cjs');
const { lanes } = require('../qualification/reference/lanes.cjs');
const { session, read } = require('./study.cjs');
const { observe, fail } = require('./observe.cjs');

function replay(view, x) {
  const dir = fs.mkdtempSync(process.env.OUTPUT + '/compat-');
  try {
    const { stats, assembly, retained, sortBytes } = reduce(x, dir, view);
    const { records, associations, contexts, coverage, runs, links, facts } = stats;
    const fingerprints = { records, associations, contexts, coverage, runs, links, facts };
    const reader = lanes(view, x);
    const { run, ...header } = reader.meta;
    const spans = series(),
      kept = series();
    const files = new Map(x.files.map((f) => [f.path, f.bytes]));
    for (const [r, stored] of reader.members(true)) {
      if (r.kind !== 'SourceSpan') continue;
      const bytes = files.get(r.path).subarray(r.startByte, r.endByteExclusive);
      const item = [r.id, r.revisionId, hash(bytes)];
      spans.add(item);
      if (stored !== null) {
        assert(stored.equals(bytes));
        kept.add(item);
      }
    }
    const all = spans.finish(),
      excerpts = kept.finish();
    assert.equal(stats.verified, all.n);
    assert.equal(retained.n, excerpts.n);
    return {
      snapshotId: stats.snapshotId,
      assembly: assembly.id,
      ordered: stamp(header, fingerprints),
      inputScope: scope(x),
      lanes: fingerprints,
      spans: all,
      kept: excerpts,
      sortBytes,
      blockReads: view.db.reads,
    };
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
}

async function audit(index) {
  const { x, cache, acquisitionMs, environmentMs } = await session(index);
  const { value, calls, cpuMs, ms } = await observe(
    () => cache.read(x, read(index), (view) => replay(view, x)),
    true,
  );
  log({
    index,
    revision: x.origin.revision,
    ...value,
    calls,
    cpuMs,
    ms,
    acquisitionMs,
    environmentMs,
    peakKiB: process.resourceUsage().maxRSS,
  });
}
if (require.main === module) audit(Number(process.argv[2])).catch(fail);
module.exports = { replay };
