'use strict';
// Post-commit observer. Full reconstruction happens only in this offline
// verifier. The online adapter has no access to the writer or replay code.
const {
  worker,
  assert,
  log,
  dir,
  web,
  hash,
  budget,
  fail,
  fs,
} = require('../publication/common.cjs');
const { connect, config, decode, seal } = require('../independent/database.cjs');
const { key } = require('../independent/publication.cjs');
const { open, transport } = require('../independent/reader.cjs');
const { restore, exportDraft } = require('../qualification/reference/reader.cjs');
const { SirDraft } = require('../qualification/reference/baseline/env.cjs');
const { SemanticContributions } = worker(
  './src/feature/semantic-model/domain/semantic-contributions.ts',
);
const { inventory } = require('./inventory.cjs');
const { excerpts } = require('./evidence.cjs');
const { checked, pack } = require('./receipts.cjs');
const { lines } = require('./control.cjs');
const { isDeepStrictEqual: same } = require('node:util');

function one(items) {
  assert.equal(items.length, 1);
  return items[0];
}
async function resolved(app, w, snapshot) {
  const t = await app.store.resolve(w, snapshot, budget({}));
  assert.equal(t.kind, 'ready');
  return t.value;
}

async function inputs(app, t, base, name = 'narys-extraction') {
  const saved = (
    await app.pool.query('select payload from sir_producer_run where snapshot_pk=$1', [
      t.seal.snapshotKey,
    ])
  ).rows.map((x) => x.payload);
  assert.equal(saved.length, 3, 'unsupported producer set');
  // Restore producer field order from JSONB, which preserves only map semantics.
  const ts = one(saved.filter((x) => x.producer === base.producer));
  const producer = one(saved.filter((x) => x.producer === name));
  const tsRun = {
    id: ts.id,
    producer: ts.producer,
    producerVersion: ts.producerVersion,
    inputSha256: ts.inputSha256,
    startedAt: ts.startedAt,
  };
  const extra = {
    id: producer.id,
    producer: producer.producer,
    producerVersion: producer.producerVersion,
    startedAt: producer.startedAt,
    inputSha256: producer.inputSha256,
  };
  assert.deepEqual(tsRun, ts);
  assert.deepEqual(extra, producer);
  const result = await app.store.read(t, budget({}), async (reader) => {
    const cov = await reader.coverage([t.snapshot.sourceRevisionId]);
    const ids = cov.filter((x) => x.analysis === 'semantics').flatMap((x) => x.gapIds);
    const value = await reader.records(ids);
    assert.equal(value.length, ids.length);
    return { kind: 'ready', value };
  });
  assert.equal(result.kind, 'ready');
  return { tsRun, extra, gaps: result.value };
}

function reproduce(view, inputs, job, observe) {
  const { tsRun, extra, gaps } = inputs;
  const { body } = restore({ ...view, run: tsRun });
  const structural = SirDraft.deterministic(body).candidate();
  assert.equal(structural.snapshotId, job.structural, 'different structural scope');
  const contributions = new SemanticContributions(structural, view.origin, extra);
  for (const gap of gaps) {
    assert.equal(gap.kind, 'AnalysisGap');
    assert.equal(contributions.gap(gap.reason, gap.evidenceIds, gap.subjectId), gap.id);
  }
  const candidate = contributions.finish(structural.ontology).candidate();
  assert.equal(candidate.snapshotId, job.snapshot, 'unrepresented semantic contribution');
  const ordered = inventory(candidate);
  for (const [name, v] of Object.entries(job.lanes))
    assert.deepEqual(ordered[name], v, name + ' order or contents');
  assert.deepEqual(ordered, job.lanes);
  const ids = new Set(gaps.map((g) => g.id));
  const subjects = new Set(gaps.map((g) => g.subjectId));
  const coverage = candidate.coverage.filter(
    (c) => c.analysis === 'semantics' && subjects.has(c.subjectId),
  );
  // Only additive gap records and their assertions are representable here.
  assert.equal(candidate.records.length, structural.records.length + ids.size);
  assert.equal(candidate.coverage.length, structural.coverage.length + coverage.length);
  const facts = candidate.provenance.facts.filter((x) => ids.has(x.subjectId));
  assert.equal(
    candidate.provenance.facts.length,
    structural.provenance.facts.length + facts.length,
  );
  observe?.(candidate);
  return { runs: candidate.provenance.runs, gaps, coverage, facts };
}
function original(view, control) {
  const { body } = restore(view);
  const s = exportDraft(body, control.snapshot).candidate();
  const bytes = JSON.stringify(s);
  assert.equal(hash(bytes), control.digest);
  assert.equal(Buffer.byteLength(bytes), control.encoded);
}

async function install(db, p, authority) {
  const { body, signature } = seal(dir, pack(p));
  const { space, workspace, snapshot, base } = p;
  await db.query(
    `insert into compact.delivery(space,workspace,snapshot,base,body,signature)
 values($1,$2,$3,$4,$5,$6) on conflict do nothing`,
    [space, workspace, snapshot, base, body, signature],
  );
  const saved = one(
    (
      await db.query(
        'select body,signature from compact.delivery where space=$1 and workspace=$2 and snapshot=$3',
        [space, workspace, snapshot],
      )
    ).rows,
  );
  assert(same(checked(authority, saved, p.target, p.space), p), 'conflicting binding');
  return Buffer.byteLength(body) + signature.length;
}

async function observe(id, step, accept = install) {
  const space = 'w' + id,
    workspace = 'job' + id;
  const db = await connect(config(dir)),
    app = await web(),
    authority = key(dir);
  const controls = lines(dir + '/control-' + id + '.jsonl'),
    jobs = lines(dir + '/job-' + id + '.jsonl');
  try {
    const blocks = new Map();
    const port = {
      get: (p, k, aux) => {
        assert(!aux);
        const b = blocks.get(k.toString('hex'));
        assert(b && b.first_n <= p.n);
        return b;
      },
    };
    for (const [n, job] of jobs.entries()) {
      const start = performance.now();
      const c = controls[n];
      assert.equal(c.n, n);
      assert.equal(job.n, n);
      assert.equal(c.revision, job.revision);
      const signed = one(
        (await db.query('select * from compact.pin where n=$1 and space=$2', [n, space])).rows,
      );
      const p = decode(authority, signed);
      assert.equal(p.snapshot, c.snapshot);
      assert.equal(p.revision, c.revision);
      for (const b of (
        await db.query('select key,v,first_n from compact.block where space=$1 and first_n=$2', [
          space,
          n,
        ])
      ).rows)
        blocks.set(b.key.toString('hex'), b);
      if (step !== undefined && n !== Number(step)) continue;
      const primary = await resolved(app, space, p.snapshot);
      const target = await resolved(app, workspace, job.snapshot);
      for (const t of [primary, target]) assert.deepEqual(t.origins, [p.origin]);
      const view = open(transport(port, p), n, { maxMemo: 32768 });
      const proof = await excerpts(app.pool, primary.seal, view);
      assert.deepEqual(await excerpts(app.pool, target.seal, view), proof);
      assert.equal(proof.count, c.retained);
      assert.equal(proof.count, job.retained);
      original(view, c);
      global.gc?.();
      const prior = lines(dir + '/oracle-' + id + '.jsonl')[n];
      let callers;
      const extra = reproduce(view, await inputs(app, target, p.run), job, (candidate) => {
        // Preserve the full-reader refusal. Give the separate window experiment
        // an independent expected response under this exact worker identity.
        if (!prior.entries.some((q) => q.label === 'callers' && q.error)) return;
        const { input } = require('../qualification/reference/git-input.cjs');
        const { acquired } = require('../qualification/reference/identity.cjs');
        const { source } = acquired(input(job.revision));
        callers = require('../callers/control.cjs').control(candidate, source, prior.plan, {});
      });
      const bytes = await accept(
        db,
        {
          version: 1,
          space,
          workspace,
          snapshot: job.snapshot,
          base: p.snapshot,
          target,
          root: p.root,
          revision: p.revision,
          originalRun: p.run.id,
          ...extra,
        },
        authority,
        view,
        job,
      );
      log({
        id,
        n,
        revision: p.revision,
        snapshot: job.snapshot,
        base: p.snapshot,
        original: c.digest,
        proof,
        bytes,
        callers,
        ordered: job.lanes,
        ms: Math.round(performance.now() - start),
      });
      global.gc?.();
    }
  } finally {
    await app.connection.close();
    await db.end();
  }
}
async function run(id, step) {
  if (id === 'init') {
    const db = await connect(config(dir));
    try {
      await db.query(fs.readFileSync(__dirname + '/schema.sql', 'utf8'));
    } finally {
      await db.end();
    }
  } else await observe(id, step);
}
if (require.main === module)
  run(...process.argv.slice(2)).catch((e) => {
    fail(e);
    console.error(e.message.split('\n')[0].slice(0, 100));
  });
module.exports = { original, inputs, resolved, reproduce, install, observe };
