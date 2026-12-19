'use strict';
const { createHmac, timingSafeEqual } = require('node:crypto');
const { worker, assert, hash } = require('../qualification/reference/baseline/env.cjs');
const { SirSnapshot } = worker('@narys/semantic-model/domain/sir-snapshot');
const { scope, stamp, fingerprint } = require('../qualification/reference/identity.cjs');
const { select } = require('../qualification/reference/binding.cjs');
const { plan, portable } = require('./scope.cjs');
const { inspect } = require('./overlay.cjs');

// Bind both independent cold results before caching anything. Even the
// projection alias in the historical grant is not the public draft.4 ID.
function seed(archive, index, x, problem, target, admitted) {
  const grant = select(archive, index);
  assert(SirSnapshot.isAdmitted(admitted));
  assert.equal(grant.assembly, admitted.nativeId);
  assert.equal(grant.scope, scope(x));
  const snapshot = admitted.serialize();
  const { snapshotId, records, associations, contexts, coverage, provenance, ...header } = snapshot;
  const lanes = {
    records,
    associations,
    contexts,
    coverage,
    runs: provenance.runs,
    links: provenance.associations,
    facts: provenance.facts,
  };
  const ordered = stamp(
    header,
    Object.fromEntries(Object.entries(lanes).map(([k, a]) => [k, fingerprint(a)])),
  );
  assert.equal(grant.ordered, ordered, 'different ordered content');
  return { problem, basis: target, grant, snapshotId, portable: portable(snapshot) };
}

// This key protects the experiment's local cache, never a public admission
// signature. Each lookup still requires live authorization for both origins.
function reuse({ archive, key, environment, policy, authorize }) {
  assert(Buffer.isBuffer(key) && key.length === 32);
  const mac = (payload) =>
    createHmac('sha256', key).update('private-reuse/1\0').update(payload).digest();
  function seal(data) {
    const payload = Buffer.from(JSON.stringify(data));
    return Buffer.concat([mac(payload), payload]);
  }
  function unpack(bytes) {
    assert(
      Buffer.isBuffer(bytes) &&
        bytes.length > 32 &&
        timingSafeEqual(bytes.subarray(0, 32), mac(bytes.subarray(32))),
      'invalid private binding',
    );
    return JSON.parse(bytes.subarray(32));
  }
  function allow(origin) {
    assert(authorize({ ...origin }, { ...policy }) === true, 'access denied');
  }
  function match(x, receipt) {
    const planned = plan(x, environment, policy);
    assert(planned, 'unsupported input');
    const { problem, target } = planned;
    const request = hash(
      JSON.stringify(['exact/1', problem, target.origin.revision, target.startedAt]),
    );
    const bytes = typeof receipt === 'function' ? receipt(request, problem) : receipt;
    const prior = bytes == null ? null : unpack(bytes);
    const anchor = prior?.anchor;
    const equal = anchor?.problem === problem;
    const exact =
      equal &&
      anchor.basis.origin.revision === target.origin.revision &&
      anchor.basis.startedAt === target.startedAt;
    return { request, problem, target, prior, exact, hit: equal && (exact || anchor.portable) };
  }
  async function run(input, receipt, cold) {
    allow(input.origin);
    const { hit, exact, request, problem, target, prior } = match(input, receipt);
    let anchor, kind;
    if (hit) {
      anchor = prior.anchor;
      kind = exact ? 'retry' : 'rebind';
    } else {
      // Work on a private copy across the asynchronous verification boundary.
      const x = structuredClone(input);
      const { index, primary } = await cold(x);
      assert.deepEqual(plan(x, environment, policy), { problem, target });
      assert.deepEqual(plan(input, environment, policy), { problem, target });
      allow(target.origin);
      anchor = seed(archive, index, x, problem, target, primary);
      kind = 'full';
    }
    allow(anchor.basis.origin);
    const witness = inspect(archive, anchor, target, ({ db }, source) => ({
      sourceId: source.id,
      blocks: db.reads,
      bytes: db.byteReads,
    }));
    allow(target.origin);
    // Non-portable results are eligible only under their exact key.
    const slot = anchor.portable ? problem : request;
    return { kind, slot, receipt: seal({ anchor, target }), witness };
  }
  function read(input, receipt, visit) {
    allow(input.origin);
    const { hit, target, prior } = match(input, receipt);
    assert(hit, 'stale problem');
    assert.deepEqual(prior.target, target, 'stale target');
    allow(prior.anchor.basis.origin);
    return inspect(archive, prior.anchor, target, visit, true);
  }
  return { run, read };
}
module.exports = { reuse };
