'use strict';
const {
  worker,
  assert,
  log,
  hash,
  fs,
  shared,
  time,
  connect,
  web,
  size,
  delta,
  fail,
  budget,
  SirDraftSchema,
} = require('../publication/common.cjs');
const { acquired, validators, scope } = require('../qualification/reference/identity.cjs');
const { SirSnapshot } = worker('@narys/semantic-model/domain/sir-snapshot');
const { RetainedSourceEvidence } = worker('@narys/semantic-model/domain/retained-source-evidence');
const { PostgresSirStore } = shared('postgres-sir-store');

async function workspace(pool, id, { repository, revision }) {
  const [owner, name] = repository.split('/');
  await pool.query(
    `insert into architecture_workspace
 (id,repository_id,repository_owner,repository_name,repository_url,selected_path,tracked_branch,initial_revision,configured_by,created_at)
 values ($1,$2,$3,$4,$5,'.','main',$6,'owner',1)`,
    [id, repository, owner, name, 'https://github.com/' + repository, revision],
  );
}
const lines = (path) =>
  fs
    .readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
async function history(id, run, limit, ports) {
  const { input, revisions } = require('../qualification/reference/git-input.cjs');
  assert.match(id, /^\d+$/);
  const expected = ports?.source
    ? revisions.map((revision) => ({ revision }))
    : lines(__dirname + '/../cross-repository/results/' + id + '/cold.jsonl');
  assert.deepEqual(
    revisions,
    expected.map((x) => x.revision),
  );
  const writer = ports ? ports.writer() : connect('writer');
  const db = ports ? await ports.open(id) : await web();
  const schema = new SirDraftSchema();
  const store = new PostgresSirStore(writer.db, schema);
  const { deps, close } = await validators(input(revisions[0]));
  try {
    for (const [n, row] of expected.slice(0, limit).entries()) {
      const data = input(row.revision);
      const source = await ports?.source?.(data, n);
      try {
        if (ports?.source) {
          assert.equal(scope(data), source.stage.pin.input);
          assert.equal(data.origin.revision, source.stage.pin.revision);
        } else assert.equal(scope(data), row.inputScope);
        await run({ id, n, row, data, db, writer, store, deps, source });
        source?.committed();
      } finally {
        source?.close();
      }
      global.gc?.();
    }
  } finally {
    close();
    await writer.close();
    await db.connection.close();
  }
}
async function publish({ id, n, row, data, db, writer, store, deps }) {
  const space = 'w' + id;
  if (n === 0) await workspace(writer.db.$client, space, data.origin);
  const t = time();
  const source = acquired(data);
  const draft = deps.structure(
    data.origin,
    new Map(data.files.map((f) => [f.path, f.bytes])),
    data.startedAt,
    data.inventoryPaths,
    data.workspaceRoots,
  );
  const primary = await SirSnapshot.admitNative(draft, row.proof.assembly, source, deps.ontology, {
    validate: (candidate) => deps.validate(candidate, draft),
    reproduce: () => ({ id: row.proof.assembly, snapshotId: row.proof.snapshotId }),
  });
  assert(SirSnapshot.isAdmitted(primary));
  const snapshot = primary.serialize();
  const bytes = JSON.stringify(snapshot);
  assert.equal(snapshot.snapshotId, row.proof.snapshotId);
  assert.equal(hash(bytes), row.digest);
  assert.equal(Buffer.byteLength(bytes), row.encoded);
  const retained = RetainedSourceEvidence.capture(snapshot, source.source);
  const start = await size(db.pool);
  const publishing = time();
  const target = await store.request(space, data.origin);
  const active = () => db.store.activeSnapshotId(space, budget({}));
  const resolve = () => db.store.resolve(space, snapshot.snapshotId, budget({}));
  const before = await active();
  assert.equal(before.kind, n ? 'ready' : 'failed');
  assert.equal((await resolve()).kind, 'failed');
  let checkpoints = 0;
  const checkpoint = async () => {
    checkpoints++;
    assert.deepEqual(await active(), before);
    assert.equal((await resolve()).kind, 'failed');
  };
  if (!n)
    await assert.rejects(
      store.publish(target, primary, undefined, retained, async () => {
        await checkpoint();
        throw Error('interrupt');
      }),
      /interrupt/,
    );
  await store.publish(target, primary, undefined, retained, checkpoint);
  assert(checkpoints >= 2);
  assert.deepEqual(await active(), { kind: 'ready', value: snapshot.snapshotId });
  assert.equal((await resolve()).kind, 'ready');
  log({
    id,
    n,
    revision: row.revision,
    snapshot: snapshot.snapshotId,
    digest: row.digest,
    encoded: row.encoded,
    recordCount: snapshot.records.length,
    retained: retained.entries().length,
    checkpoints,
    admitMs: Math.round(publishing - t),
    publishMs: Math.round(time() - publishing),
    ...(await delta(db.pool, start)),
  });
}
module.exports = { history, workspace, lines };
if (require.main === module) history(process.argv[2], publish).catch(fail);
