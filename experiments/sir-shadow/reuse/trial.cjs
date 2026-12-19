'use strict';
const { assert, log } = require('../qualification/reference/baseline/env.cjs');
const { session, cold, lookup, commit } = require('./study.cjs');
const { observe, fail } = require('./observe.cjs');

async function trial(index) {
  const { x, cache, acquisitionMs, environmentMs } = await session(index);
  let seed;
  const start = performance.now();
  const { value, calls, cpuMs, ms } = await observe(() =>
    cache.run(x, lookup, async (input) => {
      const result = await cold(input, index);
      seed = {
        assembly: result.primary.nativeId,
        snapshotId: result.primary.serialize().snapshotId,
        fullMs: result.ms,
      };
      return result;
    }),
  );
  const { receipt, kind, witness } = value;
  for (const n of Object.values(calls)) assert(kind === 'full' ? n > 0 : n === 0);
  commit(index, value);
  const totalMs = performance.now() - start;
  log({
    index,
    revision: x.origin.revision,
    kind,
    seed,
    acquisitionMs,
    environmentMs,
    ms,
    cpuMs,
    totalMs,
    calls,
    witness,
    receiptBytes: receipt.length,
    peakKiB: process.resourceUsage().maxRSS,
  });
}
trial(Number(process.argv[2])).catch(fail);
