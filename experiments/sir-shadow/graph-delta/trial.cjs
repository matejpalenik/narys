'use strict';
const {
  fs,
  path,
  assert,
  SirDraft,
  worker,
  hash,
  log,
} = require('../qualification/reference/baseline/env.cjs');
const { observe, fail } = require('../reuse/observe.cjs');
const { Blocks } = require('../qualification/reference/blocks.cjs');
const { Sorted } = require('../qualification/reference/sorted.cjs');
const { Session } = require('./session.cjs');
const { adapt } = require('../receipts/adapter.cjs');

const { cases } = adapt('../admission/trial.cjs', [
  ['run().catch(fail);', 'module.exports={cases};'],
]);

// Watch the same spill primitive as the receipts control. Account for
// native assembly runs and reject *any* other collection, even a small one.
async function measure(session, index, input) {
  const { get } = Blocks.prototype;
  const pages = new Map();
  Blocks.prototype.get = function (type, key) {
    const value = get.call(this, type, key);
    if (type === 'members') pages.set(key, value.length);
    return value;
  };
  const { push, store } = Sorted.prototype;
  const sorts = { runs: 0, bytes: 0 };
  Sorted.prototype.push = function (v) {
    assert.match(this.base, /\/(bindings|explicit|pages)-sort-$/);
    return push.call(this, v);
  };
  Sorted.prototype.store = function (rows) {
    const before = this.written;
    store.call(this, rows);
    sorts.runs++;
    sorts.bytes += this.written - before;
  };
  try {
    const r = await observe(async () => {
      global.gc?.();
      return session.validate(index, input);
    });
    assert.equal(r.calls.drafts + r.calls.admissions, 0);
    assert.equal(r.calls.jena, r.value.kind === 'checked' ? 1 : 0);
    assert(!r.value.proof || !('snapshotId' in r.value.proof));
    if (r.value.proof?.inventory) {
      assert.deepEqual(sorts, { runs: 0, bytes: 0 });
      assert.equal(r.calls.analyses, 0);
      const m = r.value.metrics;
      assert(m.partition.visited < m.replay.members, 'whole graph on delta');
    }
    return {
      ...r,
      sorts,
      memberBlocks: pages.size,
      memberSlots: [...pages.values()].reduce((a, b) => a + b, 0),
    };
  } finally {
    Blocks.prototype.get = get;
    Object.assign(Sorted.prototype, { push, store });
  }
}

function roundtrip(file, result) {
  const { SirSnapshotSchema } = worker(
    '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema',
  );
  const bytes = fs.readFileSync(file);
  assert.equal(bytes.length, result.encoded);
  assert.equal(hash(bytes), result.digest);
  const payload = new SirSnapshotSchema().decode(bytes.toString('utf8'));
  assert.equal(payload.snapshotId, result.proof.snapshotId);
  const draft = SirDraft.reconstruct(payload);
  assert.equal(draft.assembly.id, result.proof.assembly);
  return true;
}
async function run() {
  const { OUTPUT, PROFILE } = process.env;
  const [dir, mode, destination] = process.argv.slice(2);
  assert(OUTPUT && mode === 'incremental' && !process.env.ARCHIVE && !process.env.NATIVE_CONTROL);
  const acquire = cases(PROFILE);
  fs.mkdirSync(OUTPUT, { mode: 0o700 });
  let repository;
  const session = new Session({
    dir,
    scratch: OUTPUT,
    workspace: 'local',
    generation: '1',
    authorize: (origin) => origin.repository === repository,
  });
  const tickets = [];
  try {
    for (const [index, load] of acquire.entries()) {
      const t = performance.now(),
        x = load(),
        acquisitionMs = performance.now() - t;
      repository ??= x.origin.repository;
      const { value, ...metrics } = await measure(session, index, x);
      if (destination) tickets.push(value);
      log({ ...value, mode, acquisitionMs, ...metrics, peakKiB: process.resourceUsage().maxRSS });
    }
    for (const file of ['./export.cjs', '../qualification/reference/reduce.cjs']) {
      assert(!require.cache[require.resolve(file)], 'export module loaded during verification');
    }
    const beforeSeal = performance.now();
    session.seal();
    const sealMs = performance.now() - beforeSeal;
    if (!destination) return;
    const fd = fs.openSync(destination, 'wx', 0o600);
    try {
      for (const [index, ticket] of tickets.entries()) {
        const t = performance.now(),
          x = acquire[index](),
          acquisitionMs = performance.now() - t;
        const { value, ...metrics } = await observe(async () => {
          global.gc?.();
          return session.export(ticket, x);
        }, true);
        const { file, ...result } = value;
        const peakKiB = process.resourceUsage().maxRSS;
        try {
          const decoded = PROFILE === 'generated' && roundtrip(file, result);
          fs.writeFileSync(
            fd,
            JSON.stringify({
              ...result,
              decoded,
              acquisitionMs,
              sealMs: index ? 0 : sealMs,
              ...metrics,
              peakKiB,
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
