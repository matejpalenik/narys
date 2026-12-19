'use strict';
const {
  fs,
  assert,
  I,
  SirDraft,
  worker,
  log,
} = require('../qualification/reference/baseline/env.cjs');
const { release } = require('../reuse/scope.cjs');
const { Builder } = require('./build.cjs');
const { fail } = require('../reuse/observe.cjs');
const { PROFILE, OUTPUT } = process.env;

function denyFullBuild() {
  const stop = () => assert.fail('full candidate on compact path');
  for (const name of ['deterministic', 'assemble', 'decode', 'reconstruct', 'structuralBody'])
    SirDraft[name] = stop;
  I.snapshotId = stop;
  worker('@narys/semantic-model/domain/sir-snapshot').SirSnapshot.admitNative = stop;
  worker('@narys/semantic-model/domain/sir-provenance').SirProvenance.deterministic = stop;
  for (const name of ['reader', 'reduce', 'structural', 'gate', 'audit-native', 'publish'])
    assert(
      !require.cache[require.resolve('../qualification/reference/' + name + '.cjs')] ||
        name === 'reader',
    );
}
function inputs() {
  if (PROFILE === 'generated')
    return require('../dependencies/cases.cjs')
      .cases()
      .map(
        ({ x }) =>
          () =>
            x,
      );
  assert.equal(PROFILE, 'history');
  const { input, revisions } = require('../qualification/reference/baseline/source.cjs');
  return revisions.map((id) => () => input(id));
}
async function run() {
  denyFullBuild();
  const acquire = inputs();
  const start = performance.now();
  const environment = await release();
  const setupMs = performance.now() - start;
  let builder;
  try {
    for (const load of acquire) {
      const read = performance.now();
      const x = load(),
        acquisitionMs = performance.now() - read;
      builder ??= new Builder(OUTPUT, {
        environment,
        workspace: 'local',
        generation: '1',
        authorize: (o) => o.repository === x.origin.repository,
      });
      const t = performance.now();
      global.gc?.();
      const row = builder.add(x);
      log({
        ...row,
        setupMs: row.index ? 0 : setupMs,
        acquisitionMs,
        totalMs: performance.now() - t,
      });
    }
  } finally {
    builder?.close();
  }
}
run().catch(fail);
