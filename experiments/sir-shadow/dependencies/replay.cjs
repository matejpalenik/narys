'use strict';
// A separate consumer. No access to expected IDs in this process.
const { assert, log } = require('../qualification/reference/baseline/env.cjs');
const { input, settings, lookup, read } = require('../reuse/study.cjs');
const { replay } = require('../reuse/audit.cjs');
const { reuse } = require('../reuse/reuse.cjs');
const { observe, fail } = require('../reuse/observe.cjs');
const { Session, bind } = require('./session.cjs');

async function audit(index) {
  const x = input(index),
    options = bind(await settings(x));
  const saved = read(index);
  const session = new Session();
  const elapsed = [];
  try {
    const { value, calls, cpuMs, ms } = await observe(async () => {
      for (let i = 0; i < 21; i++) {
        const start = performance.now();
        const { selected, metrics } = await session.run(options, x, {
          index,
          lookup,
          authority: () => assert.fail('unexpected extraction'),
        });
        elapsed.push(performance.now() - start);
        assert.equal(metrics, undefined);
        assert(selected.receipt.equals(saved));
      }
      return reuse(options).read(x, saved, (v) => replay(v, x));
    }, true);
    log({
      index,
      revision: x.origin.revision,
      ...value,
      calls,
      elapsed,
      cpuMs,
      ms,
      peakKiB: process.resourceUsage().maxRSS,
    });
  } finally {
    session.close();
  }
}
audit(Number(process.argv[2])).catch(fail);
