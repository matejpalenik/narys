'use strict';
const { assert, worker } = require('../qualification/reference/baseline/env.cjs');
const { adapt, integrity } = require('../receipts/adapter.cjs');
const { Witness, privateOrder } = require('./witness.cjs');

// These are the only deferred schema obligations. Refuse changes that
// could couple the public digest to another property of the envelope.
const schema = worker('@narys/semantic-model/snapshot.schema.json');
const snapshot = schema.$defs.Snapshot;
assert.deepEqual(Object.keys(snapshot).sort(), [
  'additionalProperties',
  'properties',
  'required',
  'type',
]);
assert(snapshot.required.includes('snapshotId'));
assert.deepEqual(snapshot.properties.snapshotId, {
  type: 'string',
  minLength: 1,
  pattern: '^urn:narys:sir:snapshot:[a-f0-9]{64}$',
});
const { snapshotId, ...privateProperties } = snapshot.properties;
const required = snapshot.required.filter((name) => name !== 'snapshotId');

// Preserve the pinned receipt, domains, legality checks and counter gates.
// Never assemble full fact objects for direct hits. The envelope is private
// and closed, with no synthetic public ID or public schema change.
const { Batch } = adapt(
  '../receipts/receipts.cjs',
  [
    ["':private-receipts-v1'", "':private-envelope-v1'"],
    ['properties: { ...props, records:', 'required, properties: { ...privateProperties, records:'],
    [
      'subject, envelope, products:',
      'subject, envelope: ({snapshotId,...body})=>{assert.equal(snapshotId,undefined);return envelope(body)}, products:',
    ],
    ['#ordered = series();', '#ordered = new Witness();'],
    ['#collect;', ''],
    ['this.#collect = collect;', ''],
    ['this.#collect(fact);', ''],
    [
      'this.emit({ subjectId: r.id, predicateIri: predicate, object, supports });',
      'this.#ordered.term(r.id, predicate, object, supports);',
    ],
  ],
  { Witness, privateProperties, required },
);

const { reproduce } = adapt('../admission/native.cjs', [
  ['module.exports = { check };', 'module.exports = { reproduce };'],
]);

function check(view, x, folder, cache, indexRoot, verifyIndexes, mark, batch) {
  const body = reproduce(x, cache);
  mark('producer');
  const checks = integrity(body, x, mark, batch, () => assert.fail('unexpected fact sink'));
  const { inspectNative } = adapt(
    '../qualification/reference/audit-native.cjs',
    [
      [
        'const clean = cleanIndex(view, dir, indexRoot);',
        'const clean = verifyIndexes(view, dir, body, indexRoot);',
      ],
      ['tags = new Prefixes(),', ''],
      ['tags.add(0, r.id);', ''],
      ['tags.add(1, q.id);', ''],
      ['const snapshotId = alias(assembly.id);', ''],
      ['checks.envelope(snapshotId);', 'checks.envelope();'],
      [
        'const table = tags.finish(x.origin),\n      mapChecksum = table ? checksum({ ...table, snapshotId }) : null;',
        '',
      ],
      ['      snapshotId,', ''],
      ['      mapChecksum,', ''],
      ['ordered: stamp(header, fingerprints)', 'privateOrder: privateOrder(header, fingerprints)'],
    ],
    { verifyIndexes, privateOrder },
  );
  const result = inspectNative(view, x, folder, body, checks, indexRoot, mark);
  const { assembly, privateOrder: order, lanes, verified, retained, excerpts } = result;
  return {
    graph: { ontology: body.ontology, records: body.records, associations: body.associations },
    proof: { assembly: assembly.id, privateOrder: order, lanes, verified, retained, excerpts },
    metrics: { validation: batch.counts, body: cache.statistics, indexes: result.clean },
  };
}
module.exports = { Batch, check };
