'use strict';
const { assert, fs, log } = require('../qualification/reference/baseline/env.cjs');
const { input, settings, lookup, commit } = require('../reuse/study.cjs');
const { observe, fail } = require('../reuse/observe.cjs');
const { Session, bind } = require('./session.cjs');
const { PROFILE, E } = process.env;

function expected(index, revision) {
  if (PROFILE === 'check') {
    const row = read(__dirname + '/../reuse/results/check-full.jsonl', index);
    assert.equal(row.revision, revision);
    return { id: row.assembly, snapshotId: row.snapshotId };
  }
  const row = read(E + '/previous-full.jsonl', index);
  assert.equal(row.revision, revision);
  return { id: row.assembly.id, snapshotId: row.snapshotId };
}
function read(file, index) {
  return JSON.parse(fs.readFileSync(file, 'utf8').trim().split('\n')[index]);
}
async function run() {
  const session = new Session();
  let options;
  try {
    for (const index of PROFILE === 'check' ? [0, 1, 2] : [0, 1, 2, 3]) {
      const start = performance.now();
      const x = input(index);
      const acquired = performance.now();
      options ??= bind(await settings(x));
      const ready = performance.now();
      const { value, calls, cpuMs, ms } = await observe(async () => {
        global.gc?.();
        const result = await session.run(options, x, {
          index,
          lookup,
          authority: () => expected(index, x.origin.revision),
        });
        commit(index, result.selected);
        return result;
      });
      const { selected, metrics } = value;
      const { kind, receipt, witness } = selected;
      if (metrics) {
        assert.equal(metrics.body.built, calls.bodies);
        assert.equal(calls.admissions, 1);
        assert.equal(calls.jena, 1);
      } else {
        for (const count of Object.values(calls)) assert.equal(count, 0);
      }
      log({
        index,
        revision: x.origin.revision,
        kind,
        metrics,
        acquisitionMs: acquired - start,
        environmentMs: ready - acquired,
        calls,
        cpuMs,
        ms,
        receiptBytes: receipt.length,
        witness,
        peakKiB: process.resourceUsage().maxRSS,
      });
    }
  } finally {
    session.close();
  }
}
run().catch(fail);
