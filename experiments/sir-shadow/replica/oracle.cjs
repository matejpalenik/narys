'use strict';
// Deliberately separate from the compact reader. Full analysis and the
// approved ontology gate live only in the comparison controller.
const { worker, app, TS, assert } = require('../qualification/reference/baseline/env.cjs');
const { validators, acquired, scope } = require('../qualification/reference/identity.cjs');
const { SirSnapshot } = worker('@narys/semantic-model/domain/sir-snapshot');
const { InMemoryStructureFacts } = app('@narys/projection/in-memory-structure-facts');
const { RetainedSourceEvidence } = worker('@narys/semantic-model/domain/retained-source-evidence');

async function full(input, prior) {
  const t = performance.now();
  function independent() {
    const fresh = new TS().extract(input);
    return { id: fresh.assembly.id, snapshotId: fresh.candidate().snapshotId };
  }
  const expected = prior ?? independent();
  global.gc?.();
  const source = acquired(input);
  const { deps, close } = await validators(input);
  try {
    const draft = new TS().extract(input);
    const primary = await SirSnapshot.admitNative(draft, expected.id, source, deps.ontology, {
      validate: (candidate) => deps.validate(candidate, draft),
      reproduce: () => expected,
    });
    assert(SirSnapshot.isAdmitted(primary));
    return { primary, inputScope: scope(input), source: source.source, ms: performance.now() - t };
  } finally {
    close();
  }
}

function oracle(primary, source) {
  const snapshot = primary.serialize();
  let active;
  const reader = new InMemoryStructureFacts(snapshot, {
    charge: (...args) => active.charge(...args),
  });
  const kept = new Map(
    RetainedSourceEvidence.capture(snapshot, source)
      .entries()
      .map((e) => [e.spanId, e]),
  );
  function retained(scope, id) {
    assert.equal(scope, snapshot.snapshotId);
    return kept.get(id);
  }
  return (budget, run) => {
    active = budget;
    return run(reader, budget, retained);
  };
}
module.exports = { full, oracle };
