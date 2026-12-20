'use strict';
const { assert, budget, hash } = require('../publication/common.cjs');
const { digest } = require('../independent/journey.cjs');
const { send } = require('./routes.cjs');

// Require real system evidence on the live overview. A module fallback is a
// valid UI state for other histories but cannot satisfy this control.
async function activation(client, secret, plan) {
  const response = await send(client, secret, 'overview', 'overview?scope=overview');
  assert.equal(response.status, 200, 'active overview');
  const page = await response.json();
  assert.equal(page.snapshotId, plan.snapshotId);
  assert.equal(page.revision, plan.revision);
  assert.equal(page.scope.kind, 'overview');
  assert.equal(page.entries.length, 1);
  const [entry] = page.entries;
  assert.equal(entry.locations.length, 2);
  const c = budget({});
  const w = client.access.workspaceId;
  const permission = client.permission(c);
  const { db, api, access } = client;
  assert(await api.authorizeExactSnapshot(access, page.snapshotId, permission));
  const target = await db.resolve(w, page.snapshotId, c);
  assert.equal(target.kind, 'ready');
  const got = await db.read(target.value, c, async (r) => {
    const [system] = await r.records([entry.recordId]);
    assert.equal(system.kind, 'System');
    const ids = entry.locations.map((l) => l.id);
    assert.deepEqual([...system.evidenceIds].sort(), [...ids].sort());
    const proof = await r.provenance({ subjectIds: [entry.recordId, ...ids], associationIds: [] });
    assert(proof.runs.some((run) => run.producerVersion === 'offline-manifest-control'));
    const spans = await r.records(ids);
    return { kind: 'ready', value: { system, spans, proof } };
  });
  assert.equal(got.kind, 'ready');
  const { system, spans, proof } = got.value;
  const citations = [];
  for (const spot of entry.locations) {
    const span = spans.find((x) => x.id === spot.id);
    assert.equal(span?.kind, 'SourceSpan');
    const location = {
      ...span,
      origin: 'primary',
      repositoryIdentifier: target.value.origins[0].repositoryIdentifier,
      revisionIdentifier: plan.revision,
    };
    const answer = await db.retainedExcerpt(target.value, location, c);
    assert.equal(answer.kind, 'ready');
    const {
      path,
      fileSha256,
      startByte,
      endByteExclusive,
      startLine,
      endLine,
      startColumn,
      endColumn,
    } = span;
    assert.deepEqual(
      answer.value.span,
      JSON.parse(
        JSON.stringify({
          path,
          fileSha256,
          startByte,
          endByteExclusive,
          startLine,
          endLine,
          startColumn,
          endColumn,
        }),
      ),
    );
    assert.deepEqual(answer.value.origin, {
      repository: location.repositoryIdentifier,
      revision: plan.revision,
    });
    assert.equal(answer.value.bytes.length, endByteExclusive - startByte);
    assert.equal(answer.value.excerptSha256, hash(answer.value.bytes));
    citations.push(answer.value.excerptSha256);
  }
  assert(await api.authorizeExactSnapshot(access, page.snapshotId, permission));
  const { semantic } = require('./compare.cjs');
  return {
    overview: digest(page),
    record: semantic('records', system),
    facts: semantic('provenance', proof),
    citations,
  };
}
module.exports = { activation };
