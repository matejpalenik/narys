'use strict';
// Deliberately excludes admission. No ticket, receipt or publication API.
const { assert, fs, log } = require('../qualification/reference/baseline/env.cjs');
const { input, revisions } = require('../qualification/reference/baseline/source.cjs');
const { open } = require('../qualification/reference/reader.cjs');
const { readNative } = require('../qualification/reference/receipt.cjs');
const { release, plan } = require('../reuse/scope.cjs');
const { fail } = require('../reuse/observe.cjs');
const { OUTPUT, VERIFIER } = process.env;

async function diagnostic() {
  assert(OUTPUT && ['control', 'candidate'].includes(VERIFIER));
  assert(!process.env.ARCHIVE && !process.env.NATIVE_CONTROL);
  const started = performance.now();
  const { openReplay } =
    VERIFIER === 'control' ? require('../graph-delta/replay.cjs') : require('./replay.cjs');
  const environment = await release();
  const policy = {
    workspace: 'local',
    generation: '1',
    resolution: 'pinned-inputs-only/1',
    producer: 'deterministic-typescript/1',
    validation: 'diagnostic/1',
  };
  fs.mkdirSync(OUTPUT, { mode: 0o700 });
  let repository, prior;
  const replay = openReplay({
    environment,
    ...policy,
    scratch: OUTPUT,
    authorize: (o) => o.repository === repository,
  });
  const setupMs = performance.now() - started;
  try {
    for (const [index, revision] of revisions.entries()) {
      const start = performance.now();
      const x = input(revision);
      repository ??= x.origin.repository;
      assert.equal(x.origin.repository, repository);
      const { problem } = plan(x, environment, policy);
      const view = open(process.argv[2], index, { privateView: true, maxMemo: 32768 });
      const { db } = view;
      try {
        db.db.exec('BEGIN');
        const { root, indexRoot, run } = readNative(db, index);
        assert.equal(view.root, root);
        assert.deepEqual(view.origin, x.origin);
        assert.equal(run.startedAt, x.startedAt);
        const reuse = prior?.problem === problem;
        const row = {
          index,
          revision,
          root,
          indexRoot,
          reuse,
          verifier: VERIFIER,
          setupMs: index ? 0 : setupMs,
          prepareMs: performance.now() - start,
        };
        if (reuse) {
          assert.equal(root, prior.root);
          assert.equal(indexRoot, prior.indexRoot);
          assert.deepEqual(run, { ...prior.run, startedAt: x.startedAt });
        } else {
          global.gc();
          const before = db.reads,
            bytes = db.byteReads;
          const cpu = process.cpuUsage(),
            t = performance.now();
          const { work } = replay.reproduce(x, view, indexRoot);
          const ms = performance.now() - t,
            used = process.cpuUsage(cpu);
          Object.assign(row, {
            ms,
            cpuMs: (used.user + used.system) / 1000,
            reads: db.reads - before,
            compressed: db.byteReads - bytes,
            work,
          });
        }
        prior = { problem, root, indexRoot, run };
        log({ ...row, peakKiB: process.resourceUsage().maxRSS });
      } finally {
        db.close();
      }
    }
  } finally {
    replay.close();
  }
}
diagnostic().catch(fail);
