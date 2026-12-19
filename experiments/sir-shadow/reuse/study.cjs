'use strict';
// Private workload adapter. Only the cold callback is allowed to read
// independent derivation controls. No benchmark names in the reuse policy.
const { assert, fs } = require('../qualification/reference/baseline/env.cjs');
const { sample } = require('../replica/input.cjs');
const { release } = require('./scope.cjs');
const { reuse } = require('./reuse.cjs');
const { OUTPUT, PROFILE, ARCHIVE, E } = process.env;
const generated = PROFILE === 'check';
const policy = Object.freeze({
  workspace: 'isolated',
  generation: '1',
  resolution: 'pinned-inputs-only/1',
  producer: 'deterministic-typescript/1',
  validation: 'native-all-checks/1',
});
function input(index) {
  if (generated) return sample(index);
  assert.equal(PROFILE, 'history');
  const source = require('../qualification/reference/baseline/source.cjs');
  return source.input(source.revisions[index]);
}
async function settings(x) {
  const repository = x.origin.repository;
  return {
    archive: ARCHIVE,
    policy,
    key: fs.readFileSync(OUTPUT + '/secret'),
    environment: await release(),
    authorize: (origin, p) =>
      origin.repository === repository &&
      p.generation === policy.generation &&
      p.workspace === policy.workspace,
  };
}
async function session(index) {
  const start = performance.now();
  const x = input(index);
  const acquisitionMs = performance.now() - start,
    t = performance.now();
  const cache = reuse(await settings(x));
  return { x, cache, acquisitionMs, environmentMs: performance.now() - t };
}
async function cold(x, index) {
  let expected;
  if (!generated) {
    const row = JSON.parse(
      fs
        .readFileSync(E + '/previous-full.jsonl', 'utf8')
        .trim()
        .split('\n')[index],
    );
    assert.equal(x.origin.revision, row.revision);
    expected = { id: row.assembly.id, snapshotId: row.snapshotId };
  }
  const { primary, ms } = await require('../replica/oracle.cjs').full(x, expected);
  return { primary, index, ms };
}
const file = (index) => OUTPUT + '/' + index + '.receipt';
const read = (index) => fs.readFileSync(file(index));
function entry(key) {
  assert.match(key, /^[a-f0-9]{64}$/);
  return OUTPUT + '/input-' + key;
}
function lookup(request, problem) {
  for (const key of [request, problem]) {
    try {
      return fs.readFileSync(entry(key));
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }
  return null;
}
function commit(index, { receipt, kind, slot }) {
  const path = file(index);
  fs.writeFileSync(path + '.new', receipt, { mode: 0o600, flag: 'wx', flush: true });
  // Immutable no-replace installation, only in the isolated local experiment.
  fs.linkSync(path + '.new', path);
  if (kind === 'full') fs.linkSync(path, entry(slot));
  fs.unlinkSync(path + '.new');
}
module.exports = { settings, session, input, cold, read, lookup, commit };
