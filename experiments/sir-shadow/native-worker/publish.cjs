'use strict';
const { randomUUID } = require('node:crypto');
const { app, worker, assert, dir, shared, fail, hash } = require('../publication/common.cjs');
const { sql } = app('drizzle-orm');
const { PostgresSirSealVerification: Seal } = shared('postgres-sir-seal-verification');
const { SirSnapshot } = worker('@narys/semantic-model/domain/sir-snapshot');
const { key } = require('../independent/publication.cjs');
const { prepared } = require('./base.cjs');
const { delta } = require('./delta.cjs');
const { record, decode } = require('./receipt.cjs');
const { visitor } = require('./database.cjs');
const { execute } = require('../integration/jobs.cjs');

async function persist(tx, p, authority, issuer) {
  const { space, workspace, snapshot, base, revision } = p;
  const { body, signature } = record(p, issuer);
  const result =
    await tx.execute(sql`insert into native.delivery(space,workspace,snapshot,base,revision,body,signature)
   values(${space},${workspace},${snapshot},${base},${revision},${body},${signature})
   on conflict(workspace,snapshot) do nothing`);
  const read = await tx.execute(
    sql`select * from native.delivery where workspace=${workspace} and snapshot=${snapshot}`,
  );
  assert.equal(read.rowCount, 1);
  const saved = decode(authority, read.rows[0], space, workspace, snapshot);
  assert.deepEqual(saved, JSON.parse(JSON.stringify(p)), 'conflicting shadow publication');
  return { bytes: body.length + signature.length, inserted: result.rowCount };
}
function publisher({ id, n, workspace, store, writer }, independent) {
  const space = 'w' + id,
    authority = key(dir);
  const timings = {};
  let request,
    interrupt = false;
  // The real PostgresSirJobs owns this transaction. It checks the claim
  // before invoking the store and checks the same lease again on completion.
  async function write(mode, args) {
    const [target, snapshot, tx, retained] = args;
    assert(tx && request);
    assert.equal(mode === 'publish' ? target.workspaceId : target, workspace);
    assert.equal(request.snapshot, snapshot.serialize().snapshotId);
    assert.equal(request.snapshot, retained.snapshotId);
    if (!independent) await store[mode](...args);
    const started = performance.now();
    const seal = independent
      ? await independent.seal(tx, request, mode, snapshot)
      : await Seal.current(tx, workspace, request.snapshot);
    assert(seal, 'missing admission stamp');
    const { snapshotId, sourceRevisionId, schemaVersion } = seal;
    const p = {
      ...request,
      mode,
      target: {
        seal,
        origins: [request.origin],
        snapshot: { snapshotId, sourceRevisionId, schemaVersion },
      },
    };
    const result = await persist(tx, p, authority, independent?.issuer);
    assert.equal(result.inserted, 1);
    if (independent) await independent.finish(tx, p, target, args[4]);
    timings.writeMs = Math.round(performance.now() - started);
    timings.bytes = result.bytes;
    if (interrupt) {
      await independent?.base?.hidden(writer.db.$client);
      const observer = await visitor(workspace);
      try {
        const found = await observer.query('select 1 from native.delivery where snapshot=$1', [
          request.snapshot,
        ]);
        assert.equal(found.rowCount, 0, 'uncommitted result visible');
      } finally {
        await observer.end();
      }
      assert.equal((await persist(tx, p, authority, independent?.issuer)).inserted, 0);
      await assert.rejects(
        persist(tx, { ...p, attempt: p.attempt + 1 }, authority, independent?.issuer),
        /conflicting shadow publication/,
      );
      // A rejected, differently signed payload must never replace a receipt.
      throw new Error('injected abort after shadow insert');
    }
    timings.mode = mode;
  }
  return {
    store: {
      desired: store.desired.bind(store),
      request: store.request.bind(store),
      activate: independent ? independent.activate : store.activate.bind(store),
      retain: (...args) => write('retain', args),
      publish: (...args) => write('publish', args),
    },
    async publish(jobs, args, structure) {
      const [job, snapshot, , , extraction, evidence, retained] = args;
      const start = performance.now();
      assert(SirSnapshot.isAdmitted(snapshot));
      const s = snapshot.serialize();
      const stage = independent?.base?.stage ?? prepared(id, n, space);
      const { pin } = stage;
      assert.equal(job.workspaceId, workspace);
      assert.equal(job.revision, pin.revision);
      assert.equal(extraction.status().target.origin.repository, pin.origin.repositoryIdentifier);
      assert.equal(stage.pin.origin.id, s.sourceRevisionId);
      request = {
        version: 'native-worker/1',
        space,
        workspace,
        revision: job.revision,
        snapshot: s.snapshotId,
        generation: extraction.status().target.publicationGeneration,
        attempt: job.attemptGeneration ?? 1,
        base: pin.snapshot,
        root: pin.root,
        binding: stage.binding,
        origin: pin.origin,
        originalRun: pin.run.id,
        evidence,
        delta: delta(structure, s, retained, stage),
      };
      timings.prepareMs = Math.round(performance.now() - start);
      timings.readable = request.delta.readable;
      timings.ordered = hash(JSON.stringify(request.delta.ticks));
      timings.retained = request.delta.proof;
      timings.newRows = Object.fromEntries(
        Object.entries(request.delta.plan).map(([k, v]) => [k, v.rows.length]),
      );
      const attempt = (claim) =>
        jobs.publish(claim, snapshot, args[2], Date.now(), ...args.slice(4));
      if (n === 0) {
        await assert.rejects(
          attempt({ ...job, token: randomUUID() }),
          /lease was lost before publication/,
        );
        interrupt = true;
        await assert.rejects(attempt(job), /injected abort after shadow insert/);
        interrupt = false;
        await independent?.base?.hidden(writer.db.$client);
        const after = await writer.db.$client.query(
          `select state,
       exists(select 1 from native.delivery where workspace=$1 and snapshot=$3) as native,
       exists(select 1 from sir_snapshot where workspace_id=$1 and snapshot_id=$3) as primary_written
       from sir_worker_job where workspace_id=$1 and revision_identifier=$2`,
          [workspace, job.revision, s.snapshotId],
        );
        assert.equal(after.rowCount, 1);
        assert.equal(after.rows[0].native, false);
        assert.equal(after.rows[0].primary_written, false);
        assert.notEqual(after.rows[0].state, 'complete');
        timings.faults = {
          stale: true,
          uncommitted: true,
          duplicate: true,
          conflicting: true,
          rollback: true,
        };
      }
      const startCommit = performance.now();
      await attempt(job);
      timings.commitMs = Math.round(performance.now() - startCommit);
      request = undefined;
    },
    observations: () => timings,
  };
}
if (require.main === module)
  execute(publisher).catch((e) => {
    fail(e);
    console.error(String(e.message).slice(0, 200));
  });
module.exports = { publisher, persist };
