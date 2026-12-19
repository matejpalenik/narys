'use strict';
const { fs, path, assert, worker } = require('../qualification/reference/baseline/env.cjs');
const { stamp } = require('../qualification/reference/identity.cjs');
const { open } = require('../qualification/reference/reader.cjs');
const { readNative } = require('../qualification/reference/receipt.cjs');
const { binding } = require('../qualification/reference/binding.cjs');
const { reduce } = require('../qualification/reference/reduce.cjs');
const { adapt } = require('../receipts/adapter.cjs');
const { privateOrder, Witness } = require('./witness.cjs');
const { SirSnapshotSchema } = worker(
  '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema',
);
const schema = worker('@narys/semantic-model/snapshot.schema.json');
const { serializer } = adapt('../qualification/reference/export.cjs', [
  ['const { input, revisions } = require("./baseline/source.cjs");', ''],
  ['module.exports = { exportJson };', 'module.exports = { serializer };'],
]);

// The reducer derives inverse statements and supports from the closed
// archive independently of the verification pass. Observe its actual rows.
function write(fd, x, folder, view, expected, mark) {
  const sink = serializer(fd);
  const witness = new Witness();
  let header;
  const result = reduce(x, folder, view, mark, {
    ...sink,
    start(head, records) {
      header = head;
      sink.start(head, records);
    },
    provenance(runs, facts) {
      const add = facts.add.bind(facts);
      facts.add = (row) => {
        witness.add(row);
        add(row);
      };
      sink.provenance(runs, facts);
    },
  });
  const { stats, assembly, retained, sortParts, sortBytes } = result;
  const {
    records,
    associations,
    coverage,
    contexts,
    runs,
    links,
    facts,
    snapshotId,
    verified,
    excerpts,
  } = stats;
  const lanes = { records, associations, coverage, contexts, runs, links, facts };
  const privateLanes = { ...lanes, facts: witness.finish() };
  assert.equal(privateLanes.facts.n, facts.n);
  const order = privateOrder(header, privateLanes);
  // A rebind carries only its own verified roots, source, run and release.
  // Never reuse the previous revision's ordered proofs or public identities.
  if (expected.kind === 'checked') {
    assert.deepEqual(
      {
        assembly: assembly.id,
        privateOrder: order,
        lanes: privateLanes,
        verified,
        retained: retained.n,
        excerpts,
      },
      expected.proof,
      'export differs from private verification',
    );
  } else assert.equal(expected.kind, 'rebind');
  const checkId = new SirSnapshotSchema().ajv.getSchema(
    schema.$id + '#/$defs/Snapshot/properties/snapshotId',
  );
  assert(checkId && checkId(snapshotId), 'invalid public ID');
  const { encoded, digest, ordered } = sink.finish(stats, { ordered: stamp(header, lanes) });
  fs.fsyncSync(fd);
  assert.equal(fs.fstatSync(fd).size, encoded);
  return {
    proof: {
      assembly: assembly.id,
      snapshotId,
      ordered,
      lanes,
      verified,
      retained: retained.n,
      excerpts,
    },
    privateOrder: order,
    factWitness: privateLanes.facts,
    encoded,
    digest,
    sortParts,
    sortBytes,
  };
}

// A private staging file only. The caller gets its path after all guards
// pass. The session owns the checked receipt, policy and release checks.
async function exportDraft(options, expected, input, guard) {
  await guard();
  const x = structuredClone(input);
  // structuredClone turns Buffers into Uint8Arrays. The pinned evidence
  // reducer compares Buffer slices, including nonzero byte offsets.
  for (const file of x.files) {
    const { buffer, byteOffset, byteLength } = file.bytes;
    file.bytes = Buffer.from(buffer, byteOffset, byteLength);
  }
  const { index, revision, inputScope, root, indexRoot, binding: pin } = expected;
  const { dir, scratch } = options;
  const folder = fs.mkdtempSync(path.join(scratch, 'draft-'));
  const stage = path.join(folder, 'draft.4.json');
  let done = false,
    report;
  try {
    const view = open(dir, index, { privateView: true, maxMemo: 32768 });
    try {
      view.db.db.exec('BEGIN');
      const check = () => {
        const native = readNative(view.db, index);
        assert.equal(binding(native, index), pin, 'stale binding');
        assert.equal(native.root, root);
        assert.equal(native.indexRoot, indexRoot);
        assert.equal(view.root, root);
        assert.equal(x.origin.revision, revision);
      };
      check();
      const marks = {};
      let at = performance.now(),
        result;
      const fd = fs.openSync(stage, 'wx', 0o600);
      try {
        result = write(fd, x, folder, view, expected, (key) => {
          marks[key] = performance.now() - at;
          at = performance.now();
        });
      } finally {
        fs.closeSync(fd);
      }
      check();
      const scratchBytes = fs
        .readdirSync(folder)
        .reduce((n, f) => n + fs.statSync(path.join(folder, f)).size, 0);
      for (const f of fs.readdirSync(folder)) {
        const file = path.join(folder, f);
        if (file !== stage) fs.unlinkSync(file);
      }
      report = {
        index,
        revision,
        inputScope,
        root,
        indexRoot,
        binding: pin,
        ...result,
        reads: view.db.reads,
        marks,
        scratchBytes,
        file: stage,
      };
    } finally {
      view.db.close();
    }
    const start = performance.now();
    const hasher = require('node:crypto').createHash('sha256');
    for await (const chunk of fs.createReadStream(stage, { highWaterMark: 1024 * 1024 })) {
      hasher.update(chunk);
    }
    report.readback = hasher.digest('hex');
    assert.equal(report.readback, report.digest, 'draft readback mismatch');
    report.marks.readback = performance.now() - start;
    await guard(x);
    done = true;
    return report;
  } finally {
    if (!done) fs.rmSync(folder, { recursive: true });
  }
}
module.exports = { exportDraft };
