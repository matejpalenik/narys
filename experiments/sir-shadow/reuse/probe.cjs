'use strict';
const { log, assert } = require('../qualification/reference/baseline/env.cjs');
const { session, read, lookup } = require('./study.cjs');
const { observe, fail } = require('./observe.cjs');

async function probe(index) {
  const { cache, x, environmentMs, acquisitionMs } = await session(index);
  const { value, calls, cpuMs, ms } = await observe(async () => {
    const receipt = read(index);
    const times = [];
    let first;
    // Include disk receipt read, authentication, complete input hashing,
    // a new read-only archive connection, witness and sealed output each time.
    for (let i = 0; i < 31; i++) {
      const t = performance.now();
      const current = await cache.run(x, lookup, () => assert.fail('unexpected fallback'));
      times.push(performance.now() - t);
      assert(current.receipt.equals(receipt));
      if (first) assert.deepEqual(current.witness, first.witness);
      else first = current;
    }
    const [firstMs, ...warm] = times;
    warm.sort((a, b) => a - b);
    const quantile = (q) => warm[Math.ceil(warm.length * q) - 1];
    return {
      kind: first.kind,
      firstMs,
      warm,
      p50: quantile(0.5),
      p95: quantile(0.95),
      p99: quantile(0.99),
      witness: first.witness,
    };
  }, true);
  log({
    index,
    revision: x.origin.revision,
    ...value,
    calls,
    ms,
    cpuMs,
    environmentMs,
    acquisitionMs,
    peakKiB: process.resourceUsage().maxRSS,
  });
}
probe(Number(process.argv[2])).catch(fail);
