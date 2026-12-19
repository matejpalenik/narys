'use strict';
const {
  assert,
  fs,
  hash,
  log,
  workspace,
  profile,
  time,
  privateFile,
  select,
  web,
  fail,
  budget,
  size,
  delta,
} = require('./common.cjs');
const { trial } = require('../replica/trial.cjs');
const { full } = require('../replica/oracle.cjs');
const { shared } = require('../locators/policies.cjs');
const { primary, plans } = require('./lookup.cjs');
const { application } = require('./service.cjs');
const { expectations, journey } = require('./journey.cjs');
const { controls } = require('./controls.cjs');

const proof = (i) => JSON.parse(fs.readFileSync(privateFile(i + '.proof'), 'utf8'));

// This is the independent qualification controller. The reader gets a
// verified compact binding and a PostgreSQL connection. It has no snapshot
// loader or access to the oracle's semantic collections.
async function prepare(index, db, seal, permission) {
  const { S, REPLAY } = process.env;
  const { data, prior } = select(index);
  const { primary: admitted, source, inputScope, ms: oracleMs } = await full(data, prior);
  const snapshot = admitted.serialize();
  assert.equal(snapshot.snapshotId, seal.snapshotId);
  const expected = expectations(snapshot);
  const capture = proof(index);
  const addresses = fs.readFileSync(privateFile(index + '.offsets'));
  assert.equal(hash(addresses), capture.digest);
  assert.equal(addresses.byteLength, snapshot.records.length * 8);
  const authorize = authorized(seal, data.origin, permission);
  const lookup = primary(
    db,
    seal,
    new Float64Array(addresses.buffer, addresses.byteOffset, snapshot.records.length),
    authorize,
  );
  const directory = REPLAY + '/positions';
  const replica = await trial({
    primary: admitted,
    source,
    inputScope,
    workspaceId: workspace,
    archive: S + (prior ? '/persistent' : '/native'),
    index,
    directory,
    policy: shared(lookup),
    authorize,
  });
  const prep = {
    ...replica.preparation,
    fileBytes: fs.statSync(directory + '/blocks.sqlite').size,
  };
  return { expected, lookup, replica, origin: data.origin, oracleMs, prep, source };
}
function authorized(seal, origin, permission) {
  return (identity) =>
    permission.active &&
    identity.workspaceId === workspace &&
    identity.snapshotId === seal.snapshotId &&
    identity.revision === origin.revision &&
    identity.repository === origin.repository &&
    identity.sourceRevisionId === seal.sourceRevisionId;
}
async function run(index) {
  const { store, connection, pool } = await web();
  try {
    const { seal } = proof(index);
    const otherIndex = index === 0 ? 1 : 0;
    const other = { seal: proof(otherIndex).seal, origin: select(otherIndex).data.origin };
    const head = await store.activeSnapshotId(workspace, budget({}));
    assert.equal(head.kind, 'ready');
    assert.equal(head.value, proof(profile === 'check' ? 2 : 3).seal.snapshotId);
    const resolved = await store.resolve(workspace, seal.snapshotId, budget({}));
    assert.equal(resolved.kind, 'ready');
    assert.deepEqual(resolved.value.seal, seal);
    const permission = { active: true };
    const { replica, expected, lookup, origin, oracleMs, prep, source } = await prepare(
      index,
      connection.db,
      seal,
      permission,
    );
    global.gc?.();
    const startSetup = time();
    const api = application({ store, connection, seal, origin });
    const setupMs = time() - startSetup;
    const start = await size(pool);
    const passes = [];
    let last;
    for (const repeat of [false, true]) {
      const t = time();
      last = await journey(api, replica, expected, repeat, source);
      passes.push({ ...last.result, elapsedMs: time() - t });
    }
    assert.deepEqual(passes[0].counts, passes[1].counts);
    const readFootprint = await delta(pool, start);
    const probes = await plans(connection.db, seal, expected.modules);
    const faults = await controls({
      api,
      replica,
      store,
      connection,
      lookup,
      expected,
      permission,
      seal,
      other,
      firstCursor: last.firstCursor,
      inspected: last.inspected,
    });
    log({
      index,
      revision: origin.revision,
      snapshotId: seal.snapshotId,
      historical: head.value !== seal.snapshotId,
      oracleMs,
      setupMs,
      prep,
      passes,
      readFootprint,
      probes,
      faults,
      peakKiB: process.resourceUsage().maxRSS,
    });
  } finally {
    await connection.close();
  }
}
run(Number(process.argv[2])).catch(fail);
