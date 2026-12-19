'use strict';
const {
  worker,
  assert,
  log,
  hash,
  workspace,
  profile,
  shared,
  time,
  write,
  select,
  connect,
  web,
  size,
  delta,
  fail,
  budget,
  SirDraftSchema,
} = require('./common.cjs');
const { capture, verify } = require('./capture.cjs');
const { full } = require('../replica/oracle.cjs');
const { RetainedSourceEvidence } = worker('@narys/semantic-model/domain/retained-source-evidence');
const { PostgresSirStore } = shared('postgres-sir-store');

async function publish(index) {
  const { data, prior } = select(index);
  const { primary, source, ms: admissionMs } = await full(data, prior);
  const snapshot = primary.serialize(),
    { snapshotId, records } = snapshot;
  const retained = RetainedSourceEvidence.capture(snapshot, source);
  const writer = connect('writer');
  const { store: reader, pool, connection } = await web();
  try {
    const store = new PostgresSirStore(writer.db, new SirDraftSchema());
    const target = await store.request(workspace, data.origin);
    const active = () => reader.activeSnapshotId(workspace, budget({}));
    const resolve = () => reader.resolve(workspace, snapshotId, budget({}));
    const before = await active();
    assert.equal(before.kind, index ? 'ready' : 'failed');
    assert.equal((await resolve()).kind, 'failed');
    const controls = [];
    if (profile === 'check') {
      const interrupted = new Error('stop inside publication');
      let checkpoints = 0;
      await assert.rejects(
        capture(records, () =>
          store.publish(target, primary, undefined, retained, async () => {
            if (++checkpoints === 2) throw interrupted;
          }),
        ),
        (e) => e === interrupted,
      );
      assert.deepEqual(await active(), before);
      assert.equal((await resolve()).kind, 'failed');
      assert.equal(
        (
          await pool.query('SELECT 1 FROM sir_snapshot WHERE workspace_id=$1 AND snapshot_id=$2', [
            workspace,
            snapshotId,
          ])
        ).rowCount,
        0,
      );
      controls.push('rollback');
    }
    global.gc?.();
    const start = await size(pool);
    const steps = [];
    const t = time();
    const { positions, key } = await capture(records, () =>
      store.publish(target, primary, undefined, retained, async () => {
        steps.push(time() - t);
        assert.deepEqual(await active(), before);
        assert.equal((await resolve()).kind, 'failed');
      }),
    );
    const publishMs = time() - t;
    const footprint = await delta(pool, start);
    assert(steps.length >= 2);
    const auditStart = time();
    assert.deepEqual(await active(), { kind: 'ready', value: snapshotId });
    const result = await resolve();
    assert.equal(result.kind, 'ready');
    assert.equal(result.value.seal.snapshotKey, key);
    assert.equal(result.value.seal.sourceRevisionId, snapshot.sourceRevisionId);
    const batches = await verify(pool, key, records, positions);
    const auditMs = time() - auditStart;
    if (profile === 'check') {
      const bad = positions.slice();
      bad[0] = bad[1];
      await assert.rejects(verify(pool, key, records, bad), /stored position mismatch/);
      await store.publish(target, primary, undefined, retained);
      assert.deepEqual(await resolve(), result);
      controls.push('altered-capture', 'duplicate');
    }
    const offsets = Buffer.from(positions.buffer);
    write(index + '.offsets', offsets);
    write(index + '.proof', JSON.stringify({ seal: result.value.seal, digest: hash(offsets) }));
    log({
      index,
      revision: data.origin.revision,
      snapshotId,
      records: records.length,
      retained: retained.entries().length,
      admissionMs,
      publishMs,
      steps,
      footprint,
      auditMs,
      batches,
      offsetBytes: offsets.byteLength,
      controls,
      peakKiB: process.resourceUsage().maxRSS,
    });
  } finally {
    await connection.close();
    await writer.close();
  }
}
publish(Number(process.argv[2])).catch(fail);
