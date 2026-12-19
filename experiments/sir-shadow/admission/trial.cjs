'use strict';
const { fs, assert, log } = require('../qualification/reference/baseline/env.cjs');
const { observe, fail } = require('../reuse/observe.cjs');
const { Session } = require('./session.cjs');
function cases(profile) {
  if (profile === 'generated')
    return require('../dependencies/cases.cjs')
      .cases()
      .map(
        ({ x }) =>
          () =>
            x,
      );
  assert.equal(profile, 'history');
  const { input, revisions } = require('../qualification/reference/baseline/source.cjs');
  return revisions.map((id) => () => input(id));
}
async function run() {
  const { OUTPUT, PROFILE } = process.env;
  const [dir, mode] = process.argv.slice(2);
  assert(OUTPUT && ['cold', 'incremental'].includes(mode));
  assert(!process.env.ARCHIVE && !process.env.NATIVE_CONTROL);
  const acquire = cases(PROFILE);
  fs.mkdirSync(OUTPUT, { mode: 0o700 });
  const session = new Session({
    dir,
    scratch: OUTPUT,
    cold: mode === 'cold',
    workspace: 'local',
    generation: '1',
    authorize: (origin) => origin.repository === repository,
  });
  let repository;
  try {
    for (const [index, load] of acquire.entries()) {
      const start = performance.now(),
        x = load(),
        acquisitionMs = performance.now() - start;
      repository ??= x.origin.repository;
      const { value, calls, cpuMs, ms } = await observe(async () => {
        global.gc?.();
        return session.validate(index, x);
      });
      assert.equal(calls.drafts, 0);
      assert.equal(calls.admissions, 0);
      assert.equal(calls.jena, value.kind === 'checked' ? 1 : 0);
      log({
        ...value,
        mode,
        acquisitionMs,
        calls,
        cpuMs,
        ms,
        peakKiB: process.resourceUsage().maxRSS,
      });
    }
  } finally {
    session.close();
  }
}
run().catch(fail);
