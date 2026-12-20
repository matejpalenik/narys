'use strict';
// Post-restart audit only. Compare the full job and completed-revision
// evidence, and the previous dual-write receipt, one revision at a time.
const { app, assert, dir, hash, log, fail, fs } = require('../publication/common.cjs');
const { connect } = require('../independent/database.cjs');
const { key } = require('../independent/publication.cjs');
const { pins } = require('../independent/worker.cjs');
const { lines } = require('../integration/control.cjs');
const { decode } = require('../native-worker/receipt.cjs');
const { root, settings } = require('./isolation.cjs');
const { LocalExtractionArtifacts } = app(
  '@narys/shared/architecture/infrastructure/analysis/local-extraction-artifacts',
);

const { retained } = require('../integration/evidence.cjs');
const { retainedProof } = require('../native-worker/delta.cjs');
const { prepared } = require('../native-worker/base.cjs');
async function primaryEvidence(db, space, job, expected) {
  const key = await one(
    db,
    'select snapshot_pk as "snapshotKey" from public.sir_snapshot where workspace_id=$1 and snapshot_id=$2 and revision_identifier=$3',
    [space, job.snapshot, job.revision],
  );
  const entries = [];
  const indexed = await retained(db, key, (row) =>
    entries.push({
      spanId: row.span_id,
      revisionId: row.revision_id,
      origin: row.location_json.origin,
      span: { ...row.location_json.span, id: row.span_id },
      bytes: row.bytes,
      excerptSha256: row.excerpt_sha256,
    }),
  );
  assert.deepEqual(retainedProof(entries), expected);
  return indexed;
}
async function one(db, sql, binding) {
  const result = await db.query(sql, binding);
  assert.equal(result.rowCount, 1);
  return result.rows[0];
}
function extract(evidence) {
  const { structuralMilliseconds, ...rest } = evidence;
  assert(Number.isFinite(structuralMilliseconds) && structuralMilliseconds >= 0);
  return rest;
}
async function inspect(connection, arm, workspace, space, job, base) {
  const { snapshot, revision } = job;
  const schema = arm === 'primary' ? 'public' : 'native';
  const args = [workspace, revision, snapshot];
  const row = await one(
    connection,
    `select j.state,j.attempt_generation,j.declarations_json::text as declarations,j.outcome_json,
  c.attempt_generation as attempt,c.declarations_json::text as copy,c.outcome_json as completed,
  s.source_revision_id,s.snapshot_pk::text as pk,s.state as status,
  ${schema === 'native' ? 's.seal' : 'null as seal'}
 from ${schema}.sir_worker_job j join ${schema}.sir_completed_revision c using(workspace_id,revision_identifier,snapshot_id)
 join ${schema}.sir_snapshot s using(workspace_id,revision_identifier,snapshot_id)
 where j.workspace_id=$1 and j.revision_identifier=$2 and j.snapshot_id=$3`,
    args,
  );
  assert.equal(row.state, 'complete');
  assert.equal(row.status, 'sealed');
  assert.equal(row.attempt_generation, row.attempt);
  assert(row.declarations);
  assert.equal(row.declarations, row.copy);
  assert.deepEqual(row.outcome_json, row.completed);
  const { evidence, ...outcome } = row.outcome_json;
  assert.equal(outcome.eligibility, job.eligibility);
  assert.equal(outcome.extraction.phase, job.phase);
  const record = await one(
    connection,
    'select * from native.delivery where workspace=$1 and revision=$2 and snapshot=$3',
    args,
  );
  const authority = key(root + '/' + arm);
  const p = decode(authority, record, space, workspace, snapshot);
  assert.equal(p.revision, revision);
  assert.equal(p.mode, job.native.mode);
  assert.equal(p.attempt, Number(row.attempt));
  assert.equal(p.generation, outcome.extraction.target.publicationGeneration);
  assert.equal(p.origin.id, row.source_revision_id);
  assert.equal(p.target.seal.snapshotKey, row.pk);
  assert.equal(p.target.seal.sourceRevisionId, row.source_revision_id);
  if (schema === 'native') {
    assert.deepEqual(p.target.seal, row.seal);
    assert.equal(row.seal.verifierVersion, 'compact-admitted/1');
    const base = await one(
      connection,
      'select binding from native.base where space=$1 and snapshot=$2 and valid',
      [space, p.base],
    );
    assert.equal(base.binding, p.binding);
  }
  assert.deepEqual(p.evidence, evidence);
  assert.deepEqual(p.delta.ticks, job.lanes);
  assert.deepEqual(p.delta.proof, job.native.retained);
  assert(p.delta.readable);
  const refs = [
    evidence.inventory.digest,
    evidence.sourceScope.digest,
    evidence.coverageDigest,
    evidence.findings?.digest,
    evidence.findings?.bindingDigest,
  ].filter(Boolean);
  assert.deepEqual(refs, job.artifactsChecked);
  const store = new LocalExtractionArtifacts(root + '/' + arm + '/artifacts');
  const artifacts = [];
  for (const id of refs) {
    const bytes = await store.read(id);
    assert.equal(hash(bytes), id);
    artifacts.push([id, bytes.length]);
  }
  // A different physical key and verifier bind each backend. Verify those
  // locally, then compare the entire remaining signed worker contribution.
  const { seal, ...publicTarget } = p.target;
  const proof = { ...p, target: publicTarget, evidence: extract(evidence) };
  // Only a separately verified pair can have different physical manifests.
  if (base) {
    assert.equal(p.binding, base[arm]);
    assert.equal(p.base, base.snapshot);
    assert.equal(p.root, base.root);
    proof.binding = base.content;
  }
  return {
    structuralMs: evidence.structuralMilliseconds,
    artifacts,
    descriptor: hash(
      JSON.stringify([row.attempt, hash(row.declarations), outcome, extract(evidence)]),
    ),
    signed: hash(JSON.stringify(proof)),
  };
}
function compareJob(left, right) {
  const { ms, native, ...rest } = right;
  const { ms: oldMs, native: old, ...prior } = left;
  assert.deepEqual(rest, prior);
  const timing = ({ prepareMs, writeMs, commitMs, bytes, ...semantic }) => semantic;
  assert.deepEqual(timing(native), timing(old));
  return { ms, oldMs, ...native };
}
async function audit(id, bases) {
  const db = settings(),
    a = await connect(db.primary),
    b = await connect(db.shadow);
  try {
    const space = 'w' + id;
    for (const positive of [false, true]) {
      const workspace = (positive ? 'active' : 'job') + id;
      const read = (arm) =>
        lines(root + '/' + arm + '/' + (positive ? 'active' : 'job') + '-' + id + '.jsonl');
      const jobs = read('shadow'),
        old = read('primary');
      assert.equal(jobs.length, positive ? 1 : 10);
      assert.equal(old.length, jobs.length);
      const state = await one(
        b,
        `select h.target_generation,h.activated_generation,s.snapshot_id
   from native.sir_workspace_head h left join native.sir_snapshot s
   on (s.workspace_id,s.snapshot_pk)=(h.workspace_id,h.active_snapshot_pk) where h.workspace_id=$1`,
        [workspace],
      );
      assert.equal(state.snapshot_id, positive ? jobs[0].snapshot : null);
      for (const [n, job] of jobs.entries()) {
        const measured = compareJob(old[n], job);
        const control = await inspect(a, 'primary', workspace, space, old[n], bases?.[n]);
        const trial = await inspect(b, 'shadow', workspace, space, job, bases?.[n]);
        const { structuralMs: oldStructuralMs, ...reference } = control;
        const { structuralMs, ...tested } = trial;
        assert.deepEqual(tested, reference);
        const excerpts = await primaryEvidence(a, workspace, job, job.native.retained);
        const pin = prepared(id, n, space);
        const base = positive
          ? undefined
          : await primaryEvidence(
              a,
              space,
              { revision: job.revision, snapshot: pin.pin.snapshot },
              pin.retained,
            );
        log({
          id,
          n,
          positive,
          excerpts,
          base,
          revision: job.revision,
          snapshot: job.snapshot,
          ...measured,
          structuralMs,
          oldStructuralMs,
          reference,
          tested,
        });
      }
    }
  } finally {
    await a.end();
    await b.end();
  }
}
async function run() {
  const ids = process.argv[2] === undefined ? [...pins.keys()] : [Number(process.argv[2])];
  for (const id of ids) {
    assert(pins[id]);
    await audit(id);
  }
}
module.exports = { audit };
if (require.main === module)
  run().catch((e) => {
    fail(e);
    console.error(String(e.message).split('\n')[0].slice(0, 93));
  });
