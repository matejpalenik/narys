'use strict';
const { test, before } = require('node:test');
const { assert, fs } = require('../qualification/reference/baseline/env.cjs');
const { observe } = require('../reuse/observe.cjs');
const { input, settings, lookup, read } = require('../reuse/study.cjs');
const { reuse } = require('../reuse/reuse.cjs');
const { verifyRanges } = require('./evidence.cjs');
const { Session, bind } = require('./session.cjs');

const truth = fs
  .readFileSync(__dirname + '/../reuse/results/check-full.jsonl', 'utf8')
  .trim()
  .split('\n')
  .map(JSON.parse);
let options;
const request = (index) => ({
  index,
  lookup: null,
  authority: () => ({ id: truth[index].assembly, snapshotId: truth[index].snapshotId }),
});
before(async () => {
  assert.equal(process.env.PROFILE, 'check');
  options = bind(await settings(input(0)));
});
function fresh(metrics, index) {
  assert.equal(metrics.body.built, truth[index].calls.bodies / truth[index].calls.analyses);
  assert.equal(metrics.body.reused, 0);
  assert.equal(metrics.schema.reusedTerms, 0);
  assert.equal(metrics.queries.reused, 0);
  assert.equal(metrics.shapes.local.reused, 0);
  assert.equal(metrics.graph.warm, false);
  assert.equal(metrics.ranges.reused, 0);
}

test('serialize changes and drop all generations after failed derivation, revocation and cancellation', async (t) => {
  const session = new Session();
  t.after(() => session.close());
  const first = session.run(options, input(0), request(0));
  await assert.rejects(session.run(options, input(2), request(2)), /session busy/);
  fresh((await first).metrics, 0);

  const changed = await session.run(options, input(2), request(2));
  assert(changed.metrics.body.reused > 0 && changed.metrics.ranges.reused > 0);
  assert.equal(changed.metrics.graph.warm, true);
  // A correct assembly with an incorrect public identity fails only after
  // schema, evidence, SHACL and query checks have already returned.
  const fault = {
    ...request(0),
    authority: () => ({ id: truth[0].assembly, snapshotId: truth[2].snapshotId }),
  };
  const failed = await observe(() =>
    assert.rejects(session.run(options, input(0), fault), /authorized derivation/),
  );
  assert.equal(failed.calls.jena, 1);
  fresh((await session.run(options, input(2), request(2))).metrics, 2);

  const abort = new AbortController();
  const afterExtract = {
    ...request(0),
    signal: abort.signal,
    authority: () => {
      abort.abort();
      return request(0).authority();
    },
  };
  await assert.rejects(
    session.run(options, input(0), afterExtract),
    (e) => e.name === 'AbortError',
  );
  fresh((await session.run(options, input(0), request(0))).metrics, 0);

  let permission = true;
  const revoked = { ...options, authorize: () => permission };
  await assert.rejects(
    session.run(revoked, input(2), {
      ...request(2),
      authority: () => {
        permission = false;
        return request(2).authority();
      },
    }),
    /access denied/,
  );
  fresh((await session.run(options, input(0), request(0))).metrics, 0);
});

test('never carry authority between policy generations or read an unauthorized prior', async (t) => {
  const session = new Session();
  t.after(() => session.close());
  await session.run(options, input(0), request(0));
  const next = {
    ...options,
    policy: { ...options.policy, resolution: 'new dependencies', validation: 'new policy' },
  };
  const changed = await session.run(next, input(2), { ...request(2), lookup });
  fresh(changed.metrics, 2);
  const deny = { ...next, authorize: (o) => o.revision !== input(2).origin.revision };
  fresh((await session.run(deny, input(0), request(0))).metrics, 0);
  const denied = { ...options, authorize: (o) => o.revision !== input(0).origin.revision };
  await assert.rejects(session.run(denied, input(1), { ...request(1), lookup }), /access denied/);
  await assert.rejects(
    session.run(options, { ...input(0), model: [] }, request(0)),
    /unsupported input/,
  );
});

test('either dependency alone invalidates a local excerpt proof and a damaged excerpt is rejected', () => {
  const cache = reuse(options);
  const visit = (i, fn) => cache.read(input(i), read(i), fn);
  const check = (i, prior) => visit(i, (v, s) => verifyRanges(v, s, input(i), prior));
  const old = check(0),
    next = check(2);
  const same = check(0, old.state);
  assert.equal(same.metrics.checked, 0);
  assert.equal(same.metrics.reused, old.metrics.total);
  const delta = check(2, old.state);
  assert(delta.metrics.reused > 0 && delta.metrics.checked > 0);
  assert.deepEqual(delta.state, next.state);
  for (const field of ['files', 'inputs']) {
    // Hold one directory fixed to isolate invalidation by the other.
    const prior = { ...old.state, [field]: next.state[field] };
    assert.equal(check(2, prior).metrics.checked, delta.metrics.checked);
    assert.throws(
      () =>
        visit(2, (v, s) =>
          verifyRanges({ ...v, excerpt: () => Buffer.from('damaged') }, s, input(2), prior),
        ),
      /incorrect compact excerpt/,
    );
  }
  assert.deepEqual(check(2, old.state).state, next.state);
});
