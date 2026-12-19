'use strict';
// Check recorded claims against independent inventories. Only a live run
// re-opens the signed archives, runs Jena and compares the full responses.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const rows = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').map(JSON.parse);
const hex = /^[0-9a-f]{64}$/;
const refusals = [
  'cross-snapshot',
  'cross-cursor',
  'tamper',
  'tampered-cursor',
  'wrong-kind',
  'wrong-limit',
  'wrong-catalog',
  'wrong-target',
  'bare',
  'invalid-workspace',
  'invalid-binding',
  'budget',
  'raised-limit',
  'prefix-only',
  'physical-substitution',
  'revoked',
  'revoked-before-release',
  'old-cursor',
  'new-cursor',
  'no-legacy',
  'corrupt-manifest',
];
function series(s) {
  assert(s.n > 0 && Number.isSafeInteger(s.n));
  assert.equal(s.ms.length, 3);
  assert(
    s.ms.every((t, i) => Number.isFinite(t) && t >= 0 && t < 10000 && (!i || t >= s.ms[i - 1])),
  );
}
function within(s) {
  series(s);
  for (const [field, limit] of Object.entries({
    statements: 400,
    blocks: 8192,
    decoded: 128 * 1024 ** 2,
    rows: 24000,
    bytes: 24 * 1024 ** 2,
    items: 48000,
  })) {
    const n = s.max[field];
    assert(Number.isSafeInteger(n) && n >= 0 && n <= limit, field);
  }
  assert(
    s.max.directoryReads > 0 &&
      s.max.directoryReads <= s.max.blocks &&
      s.max.blocks <= s.max.statements,
  );
}

function checkPin(write, audit, visit, read, prior, origin, previous, identical) {
  const { baseline, legacy, stable, snapshotId, revision, index } = write;
  assert.match(revision, /^[0-9a-f]{40}$/);
  assert.equal(snapshotId, prior.publicId);
  for (const result of [audit, visit, read]) {
    assert.equal(result.index, index);
    assert.equal(result.snapshotId, snapshotId);
  }
  assert.equal(audit.revision, revision);
  assert.equal(read.revision, revision);
  for (const field of [
    'publicId',
    'order',
    'queries',
    'matched',
    'primaryOnly',
    'orderedModules',
    'verified',
    'modulePages',
  ])
    assert.equal(baseline[field], prior[field], field);
  if (origin) {
    assert.equal(revision, origin.revision);
    assert.equal(snapshotId, origin.public);
    assert.equal(revision, prior.revision);
    assert.equal(audit.records, origin.lanes.records.n);
    assert.equal(audit.associations, origin.lanes.associations.n);
  }
  assert.equal(stable.count, audit.records + audit.associations);
  assert.equal(stable.count, legacy.count);
  assert.equal(legacy.count, prior.preparation.count);
  assert.equal(legacy.retained, prior.preparation.retained);
  assert.equal(stable.root, audit.root);
  assert.match(stable.root, hex);
  assert.match(stable.order, hex);
  assert.equal(stable.reused, identical);
  assert(write.admissionMs > 0 && audit.pointMs > 0 && audit.cleanMs > 0);
  assert(stable.bindingBytes > 0 && stable.bindingBytes < 8192);
  for (const store of [legacy, stable]) {
    assert(store.ms > 0 && store.manifestBytes > 0 && store.addedBytes >= store.manifestBytes);
    assert(store.fileBytes > 0 && store.scratchBytes >= 0 && store.archiveReads > 0);
    assert.equal(store.addedBytes === store.manifestBytes, store.dataBlocks === 0);
  }
  assert(legacy.dataBlocks > 0);
  if (previous) {
    assert.notEqual(snapshotId, previous.snapshotId);
    assert.notEqual(baseline.order, previous.baseline.order);
    if (identical) {
      assert.equal(stable.root, previous.stable.root);
      assert.equal(stable.order, previous.stable.order);
      assert.equal(stable.dataBlocks, 0);
      assert.equal(stable.scratchBytes, 0);
    }
  }
  assert(visit.setupMs > 0 && visit.firstMs > 0 && visit.nextMs > 0 && visit.maxBlocks <= 400);
  assert(read.reopened);
  assert.deepEqual(read.faults, refusals);
  const { matched, catalog, refused, absent, migrated, association, upgrades } = read.legacy;
  within(read.legacy.route);
  within(matched);
  within(upgrades);
  assert.equal(matched.n, baseline.matched);
  assert.equal(refused, baseline.primaryOnly);
  assert.equal(matched.n + refused, baseline.queries);
  assert.equal(absent, 1);
  assert(migrated > 0 && association > 0 && catalog >= baseline.modulePages);
  assert.equal(read.passes.length, 2);
  for (const pass of read.passes) {
    for (const record of [pass.pages, pass.overview, pass.queries, pass.points]) within(record);
    within(pass.route.requests);
    assert.equal(pass.route.requests.n, read.legacy.route.n);
    assert(
      pass.route.requests.n >= 5 &&
        pass.route.selected > 0 &&
        pass.route.verified >= 0 &&
        pass.route.verified <= pass.route.selected,
    );
    assert.equal(pass.verified, baseline.verified);
    assert.equal(pass.modules, baseline.orderedModules);
    assert.equal(pass.pages.n, Math.ceil(pass.modules / (pass.modules > 12 ? 12 : 2)));
    assert(pass.pages.ms[1] < 150, 'module p95');
    assert.equal(pass.points.n, 3);
    assert(pass.linked > 0);
    assert.match(pass.order, hex);
    assert.equal(pass.order, read.passes[0].order);
    assert.deepEqual(pass.counts, read.passes[0].counts);
    assert.equal(pass.queries.n + absent + catalog, matched.n);
    assert.equal(pass.queries.n + absent, upgrades.n);
    assert.equal(
      Object.values(pass.counts).reduce((a, b) => a + b),
      pass.queries.n,
    );
    for (const label of [
      'body',
      'summary',
      'structure',
      'inspector',
      'callers',
      'provenance',
      'WorkflowAccess',
      'BranchNavigation',
    ])
      assert(pass.counts[label] > 0, label);
  }
}

function verify(directory) {
  const read = (name) => rows(path.join(directory, name + '.jsonl'));
  const pinned = JSON.parse(
    fs.readFileSync(path.join(__dirname, '../qualification/evidence/comparison.json')),
  ).rows;
  for (const profile of ['check', 'history']) {
    const real = profile === 'history';
    const revisionCount = real ? 4 : 3;
    const control = rows(
      path.join(__dirname, '../replica/results', real ? 'history.jsonl' : 'cases.jsonl'),
    );
    if (real) control.reverse();
    const [writes, audits, visits, reads, reruns] = [
      'writes',
      'audits',
      'visits',
      'reads',
      'repeat',
    ].map((s) => read(profile + '-' + s));
    for (const series of [writes, audits, visits, reads, reruns])
      assert.equal(series.length, revisionCount);
    const prefix = real ? read('history-prefix') : [];
    if (real) assert.equal(prefix.length, 3);
    const idSet = new Set();
    for (const [i, w] of writes.entries()) {
      assert.equal(w.index, i);
      idSet.add(w.snapshotId);
      if (real && i < revisionCount - 1) assert(visits[i].beforeNext);
      for (const run of [reads[i], reruns[i], ...prefix.slice(i, i + 1)])
        checkPin(
          w,
          audits[i],
          visits[i],
          run,
          control[i],
          real ? pinned[i] : undefined,
          writes[i - 1],
          i === (real ? 3 : 1),
        );
      assert.equal(reads[i].passes[0].order, reruns[i].passes[0].order);
      assert.deepEqual(reads[i].passes[0].counts, reruns[i].passes[0].counts);
    }
    assert.equal(idSet.size, revisionCount);
  }
  const ladder = read('catalog');
  assert.deepEqual(
    ladder.map((p) => p.count),
    [435, 1000, 10000, 50000, 100000],
  );
  for (const probe of ladder) {
    series(probe.cold);
    series(probe.warm);
    assert(probe.width === 12 && probe.cold.n === 40 && probe.warm.n === 40);
    assert(probe.cold.maxBlocks > 0 && probe.cold.maxBlocks <= 32 && probe.warm.maxBlocks === 0);
    assert(probe.deltaBlocks > 0 && probe.deltaBlocks < probe.blocks);
  }
}
if (require.main === module) {
  verify(process.argv[2] ?? path.join(__dirname, 'results'));
  console.log(
    'Verified saved stable directory, canonical identities, clean rebuilds, bounded windows, replay and rejection evidence. Shadow only.',
  );
}
module.exports = { verify, checkPin };
