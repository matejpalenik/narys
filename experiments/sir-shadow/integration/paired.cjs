'use strict';
const { randomBytes } = require('node:crypto');
const { assert, dir, log, budget, fail } = require('../publication/common.cjs');
const { key } = require('../independent/publication.cjs');
const { config } = require('../independent/database.cjs');
const { adapt } = require('../receipts/adapter.cjs');
const { lines } = require('./control.cjs');
const { application } = require('./application.cjs');
const { routes, send } = require('./routes.cjs');
const { semantic, compare } = require('./compare.cjs');
const { journey } = adapt(
  '../independent/journey.cjs',
  [
    [
      'item.hash = digest(visible(answer));',
      'const response=visible(answer); item.hash=digest(response);item.semantic=semantic(label,response);',
    ],
  ],
  { semantic },
);

async function gaps(a, snapshot) {
  const c = budget({});
  const t = await a.db.resolve(a.access.workspaceId, snapshot, c);
  const x = await a.db.read(t.value, c, async (r) => {
    const coverage = (await r.coverage([t.value.snapshot.sourceRevisionId])).filter(
      (x) => x.analysis === 'semantics',
    );
    const ids = coverage.flatMap((z) => z.gapIds);
    const records = await r.records(ids);
    const facts = await r.provenance({ subjectIds: ids, associationIds: [] });
    assert(records.length === ids.length && records.length > 0);
    return {
      kind: 'ready',
      value: { coverage, records, facts, policy: await r.sourceBindingPolicy() },
    };
  });
  return x.kind === 'ready' ? { hash: semantic('provenance', x.value) } : { error: x.reason };
}

async function trial(id, n, arm, worker, plan, previous, secret, positive = false) {
  const space = 'w' + id,
    workspace = positive ? 'active' + id : worker ? 'job' + id : space;
  const a = await application(config(dir, space), key(dir), space, secret, arm, workspace);
  try {
    const active = await a.db.activeSnapshotId(workspace, budget({}));
    if (positive) assert.deepEqual(active, { kind: 'ready', value: plan.snapshotId });
    else if (worker) assert.equal(active.kind, 'failed');
    else if (n === 9) assert.deepEqual(active, { kind: 'ready', value: plan.snapshotId });
    const current = (await send(a, secret, 'overview', 'overview?scope=overview')).status;
    assert(
      worker && !positive ? [404, 409].includes(current) : current === 200,
      'visibility ' + current,
    );
    const live = positive
      ? await require('./active-reader.cjs').activation(a, secret, plan)
      : undefined;
    const { entries, first, moduleCount, errors } = await journey(a, plan);
    if (previous) {
      const next = await a.api
        .overview(
          a.access,
          { snapshotId: plan.snapshotId, scope: { kind: 'modules' }, cursor: previous },
          a.permission(),
        )
        .catch((e) => {
          if (e.name !== 'ProjectionScopeError' && e.reason !== 'invalid-selection') throw e;
        });
      assert.equal(next, undefined);
    }
    const gap = worker && !positive ? await gaps(a, plan.snapshotId) : undefined;
    const http = await routes(a, secret, plan, entries);
    if (errors.length)
      console.error(
        arm,
        n,
        errors.map((e) => [e.label, e.reason]),
      );
    const measured = entries.map(({ label, hash, semantic, status, error, ms, metrics }) => ({
      label,
      hash,
      semantic,
      status,
      error,
      ms,
      metrics,
    }));
    return {
      first,
      observed: { current, live, stale: !!previous, moduleCount, entries: measured, gap, http },
    };
  } finally {
    await a.close();
  }
}
async function paired(id, from, to, positive) {
  const frozen = lines(dir + '/oracle-' + id + '.jsonl'),
    jobs = lines(dir + (positive ? '/active-' : '/job-') + id + '.jsonl'),
    published = lines(dir + '/control-' + id + '.jsonl');
  assert.equal(frozen.length, 10);
  for (const worker of positive ? [true] : [false, true]) {
    const previous = {},
      secret = randomBytes(32).toString('hex');
    for (const { n, plan, entries: oracle, original } of frozen.slice(from, to)) {
      const job = jobs[n];
      assert.equal(job.revision, plan.revision);
      assert.equal(published[n].snapshot, plan.snapshotId);
      assert.equal(published[n].digest, original.digest);
      const request = { ...plan, snapshotId: worker ? job.snapshot : plan.snapshotId };
      const arms = {};
      for (const arm of n % 2 ? ['shadow', 'primary'] : ['primary', 'shadow']) {
        const { observed, first } = await trial(
          id,
          n,
          arm,
          worker,
          request,
          previous[arm],
          secret,
          positive,
        );
        previous[arm] = first;
        arms[arm] = observed;
      }
      const { primary, shadow } = arms;
      assert.equal(primary.moduleCount, plan.modules.length);
      assert.equal(shadow.moduleCount, primary.moduleCount);
      assert.equal(shadow.current, primary.current);
      assert.deepEqual(primary.http, shadow.http);
      assert.deepEqual(primary.live, shadow.live);
      const compared = compare(primary.entries, shadow.entries);
      const baseline = worker ? undefined : compare(oracle, shadow.entries);
      log({
        id,
        n,
        worker,
        snapshot: request.snapshotId,
        revision: plan.revision,
        compared,
        baseline,
        ...arms,
      });
    }
  }
}
module.exports = { trial };
if (require.main === module)
  paired(
    process.argv[2],
    Number(process.argv[3] ?? 0),
    Number(process.argv[4] ?? 10),
    process.argv[5] === 'positive',
  ).catch((e) => {
    fail(e);
    console.error(e.message.split('\n')[0].slice(0, 94));
  });
