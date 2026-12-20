'use strict';
// A separate process after a cluster restart. Re-verify each retained artifact,
// signed workspace binding and both copies of every historical excerpt.
const {
  app,
  assert,
  dir,
  web,
  size,
  budget,
  log,
  fail,
  connect: role,
} = require('../publication/common.cjs');
const { connect, config, decode } = require('../independent/database.cjs');
const { key } = require('../independent/publication.cjs');
const { pins } = require('../independent/worker.cjs');
const { LocalExtractionArtifacts } = app(
  '@narys/shared/architecture/infrastructure/analysis/local-extraction-artifacts',
);
const { lines } = require('./control.cjs');
const { retained } = require('./evidence.cjs');
const { checked } = require('./receipts.cjs');
const { scoped } = require('./scoped.cjs');

async function reopen(count, native) {
  const authority = key(dir),
    artifacts = new LocalExtractionArtifacts(dir + '/artifacts');
  const admin = await connect(config(dir)),
    view = await web(),
    jobs = role('writer');
  const results = [];
  try {
    for (let id = 0; id < count; id++) {
      for (const positive of [false, true]) {
        const space = 'w' + id,
          workspace = (positive ? 'active' : 'job') + id;
        const settings = config(dir, space);
        const visitor = await connect(settings);
        const records = native ? await native.visitor(workspace) : visitor;
        const table = native ? 'native.delivery' : 'compact.delivery';
        const reader = await scoped(view.store, settings, authority, space, workspace);
        try {
          const history = lines(dir + (positive ? '/active-' : '/job-') + id + '.jsonl');
          const receipts = lines(dir + (positive ? '/bound-' : '/audit-') + id + '.jsonl');
          assert.equal(history.length, positive ? 1 : 10);
          assert.equal(receipts.length, history.length);
          assert.equal(
            (await records.query(`select space from ${table} where space<>$1`, [space])).rowCount,
            0,
          );
          assert.equal(
            (
              await records.query(`select space from ${table} where space=$1 and workspace=$2`, [
                space,
                workspace,
              ])
            ).rowCount,
            history.length,
          );
          for (const [n, job] of history.entries()) {
            const { snapshot, revision } = job;
            const stored = (
              await jobs.db.$client.query(
                'select state,snapshot_id,outcome_json from sir_worker_job where workspace_id=$1 and revision_identifier=$2',
                [workspace, revision],
              )
            ).rows;
            assert.equal(stored.length, 1);
            const [{ state, snapshot_id, outcome_json: out }] = stored;
            assert.equal(state, job.state);
            assert.equal(snapshot_id, snapshot);
            assert.equal(out.eligibility, job.eligibility);
            assert.equal(out.extraction.phase, job.phase);
            const { evidence: e } = out;
            const ids = [
              e.inventory.digest,
              e.sourceScope.digest,
              e.coverageDigest,
              e.findings?.digest,
              e.findings?.bindingDigest,
            ].filter(Boolean);
            assert.deepEqual(ids, job.artifactsChecked);
            let artifactBytes = 0;
            for (const digest of ids) artifactBytes += (await artifacts.read(digest)).length;
            const base = decode(
              authority,
              (await visitor.query('select * from compact.pin where n=$1 and space=$2', [n, space]))
                .rows[0],
            );
            const record = (
              await records.query(
                `select * from ${table} where space=$1 and workspace=$2 and snapshot=$3`,
                [space, workspace, snapshot],
              )
            ).rows[0];
            const target = await reader.resolve(workspace, snapshot, budget({}));
            assert.equal(target.kind, 'ready');
            const binding = native
              ? native.verify({
                  authority,
                  record,
                  workspace,
                  space,
                  job,
                  out,
                  target: target.value,
                })
              : checked(authority, record, target.value, space);
            assert.equal(record.base, base.snapshot);
            assert.equal(binding.base, base.snapshot);
            assert.equal(binding.originalRun, base.run.id);
            assert.equal(binding.root, base.root);
            assert.equal(base.revision, revision);
            assert.equal(binding.revision, revision);
            assert.deepEqual(target.value.origins, [base.origin]);
            const control = await view.store.resolve(space, base.snapshot, budget({}));
            assert.equal(control.kind, 'ready');
            for (const t of positive ? [target] : [control, target])
              assert.deepEqual(await retained(view.pool, t.value.seal), receipts[n].proof);
            const bytes = Buffer.byteLength(record.body) + record.signature.length;
            results.push({
              id,
              n,
              positive,
              snapshot,
              bytes,
              artifactBytes,
              artifacts: ids.length,
            });
          }
          // Revoke the additional database permission with the same connections open.
          // A successful signed read prior to revocation cannot authorize a later one.
          const set = async (enabled) =>
            assert.equal(
              (
                await admin.query('update compact.permit set enabled=$1 where space=$2', [
                  enabled,
                  space,
                ])
              ).rowCount,
              1,
            );
          const { snapshot } = history[0];
          assert.equal((await reader.resolve(space, snapshot, budget({}))).kind, 'failed');
          const before = await reader.resolve(workspace, snapshot, budget({}));
          assert.equal(before.kind, 'ready');
          await set(false);
          try {
            assert.equal(
              (
                await visitor.query(
                  native ? 'select space from compact.pin' : 'select space from compact.delivery',
                )
              ).rowCount,
              0,
            );
            assert.equal((await reader.resolve(workspace, snapshot, budget({}))).kind, 'failed');
            assert.equal(
              (
                await reader.read(before.value, budget({}), () =>
                  assert.fail('read after revocation'),
                )
              ).kind,
              'failed',
            );
          } finally {
            await set(true);
          }
          assert.deepEqual(await reader.resolve(workspace, snapshot, budget({})), before);
          if (native) await native.revoke({ records, reader, workspace, snapshot, before });
        } finally {
          if (native) await records.end();
          await visitor.end();
          await reader.close();
        }
      }
    }
    const { bytes, indexes } = await size(view.pool);
    log({
      primary: { bytes, indexes },
      revoked: count * 2,
      results,
      native: await native?.report(),
    });
  } finally {
    await jobs.close();
    await view.connection.close();
    await admin.end();
  }
}
if (require.main === module)
  reopen(process.argv[2] === undefined ? pins.length : Number(process.argv[2])).catch(fail);
module.exports = { reopen };
