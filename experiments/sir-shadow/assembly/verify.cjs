'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const [base = __dirname + '/results', mode = 'all'] = process.argv.slice(2);
const lines = (f) =>
  fs
    .readFileSync(f + '.jsonl', 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
const local = (name, count) => {
  const rows = lines(base + '/' + name);
  assert.equal(rows.length, count, name);
  for (const [i, r] of rows.entries()) assert.equal(i, r.index, name);
  return rows;
};
const previous = (name) =>
  lines(
    __dirname + '/../' + name + '/results/' + (name === 'dependencies' ? 'first' : 'history-full'),
  );
function same(left, right, fields) {
  for (const f of fields) {
    assert(Object.hasOwn(left, f) && Object.hasOwn(right, f), f);
    assert.deepEqual(left[f], right[f], f + ' ' + left.index);
  }
}
function audited(row, audit) {
  same(row, audit, ['revision', 'index', 'root', 'indexRoot']);
  assert(audit.boundMs > 0);
  assert.equal(audit.blocks > 0, row.index === 0);
  assert.deepEqual(audit.calls, {
    analyses: 0,
    bodies: 0,
    drafts: 0,
    admissions: 0,
    schemas: 0,
    evidence: 0,
    jena: 0,
  });
}
function cold(r) {
  assert.equal(r.visited, r.built);
  assert.equal(r.encoded, r.members);
  assert.equal(r.files, r.rebuilt);
  assert.equal(r.retained, r.excerpts);
}
function metrics(r) {
  assert.equal(r.visited, r.built + r.skipped + r.rebound);
  assert(r.totalMs >= r.ms && r.ms > 0 && r.cpuMs > 0 && r.peakKiB > 0);
  assert(r.archiveBytes > 0 && r.stageBytes > 0);
  assert.equal(r.reuse, r.programs === 0);
  if (r.reuse) {
    for (const k of [
      'built',
      'visited',
      'skipped',
      'rebound',
      'emitted',
      'verified',
      'excerpts',
      'encoded',
      'blocks',
      'recounted',
      'edgeFiles',
      'contributions',
      'payloadBytes',
    ])
      assert.equal(r[k], 0, k);
    return;
  }
  assert(r.compileMs > 0 && r.composeMs > 0 && r.indexMs > 0);
  assert(r.files >= r.rebuilt && r.rebuilt >= r.dirty && r.dirty <= r.recounted);
  assert(r.encoded <= r.members && r.encoded > 0 && r.verified > 0);
  assert(r.excerpts <= r.retained && r.retained > 0);
  assert.equal(r.contentBlocks + r.indexBlocks, r.blocks);
  if (!r.index) cold(r);
}
function generated() {
  const controls = local('controls', 10),
    baseline = lines(__dirname + '/../dependencies/results/generated');
  const actual = local('small', 10),
    results = local('edits', 10);
  for (const [i, r] of actual.entries()) {
    const c = controls[i],
      a = results[i];
    same(c, baseline[i], [
      'index',
      'name',
      'primary',
      'ordered',
      'spans',
      'kept',
      'port',
      'other',
      'provider',
    ]);
    metrics(r);
    assert(!r.reuse);
    audited(r, a);
    assert.equal(a.assembly, c.metrics.assembly.id);
    assert.equal(a.snapshotId, c.primary);
    assert.equal(a.ordered, c.ordered);
    assert.equal(a.spans.n, c.spans);
    assert.equal(a.kept.n, c.kept);
    assert.equal(r.retained, c.kept);
    assert.equal(r.built, c.calls.bodies);
    assert.equal(r.visited, c.metrics.body.reused + c.metrics.body.built);
    assert(c.controlMs > 0 && a.exportMs > 0);
  }
  assert.equal(actual[1].built, 1);
  assert.equal(actual[5].built, 0);
  assert.equal(actual[5].rebound, 6);
  assert.equal(actual[5].skipped, 4);
  assert(actual[7].removed > 0);
  assert.equal(actual[8].invalidated, 1);
  console.log('Ten generated controls and exports passed');
}
function history() {
  const full = previous('reuse'),
    prior = previous('dependencies');
  const stream = local('stream', 4),
    serial = local('serial', 4);
  const a = local('one', 4),
    b = local('two', 4),
    c = local('matched', 4);
  const audit = local('audit', 4),
    roots = local('roots', 4),
    forced = local('matched-roots', 4);
  const blocks = stream.reduce((n, r) => n + r.archiveBlocks + r.indexBlocks, 0);
  for (const run of [audit, roots, forced]) assert.equal(run[0].blocks, blocks);
  for (const [i, ref] of stream.entries()) {
    same(serial[i], ref, [
      'index',
      'revision',
      'content',
      'root',
      'bodies',
      'stats',
      'metric',
      'archiveBlocks',
      'indexBlocks',
    ]);
    assert.equal(full[i].revision, ref.revision);
    assert.equal(prior[i].revision, ref.revision);
    assert.equal(ref.stats.records, full[i].lanes.records.n);
    assert.equal(ref.stats.verified, full[i].spans.n);
    assert.equal(ref.stats.retained, full[i].kept.n);
    assert.equal(ref.bodies, full[i].calls.bodies);
    const exp = audit[i];
    same(exp, full[i], [
      'revision',
      'index',
      'snapshotId',
      'assembly',
      'inputScope',
      'ordered',
      'lanes',
      'spans',
      'kept',
    ]);
    assert(exp.exportMs > 0 && exp.sortBytes > 0 && exp.blockReads > 0);
    for (const [r, check] of [
      [a[i], exp],
      [b[i], roots[i]],
      [c[i], forced[i]],
    ]) {
      metrics(r);
      audited(r, check);
      assert.equal(r.revision, ref.revision);
      assert.equal(r.root, ref.content);
      assert.equal(r.indexRoot, ref.root);
      assert.equal(r.reuse, i === 3);
      assert.equal(r.blocks, ref.archiveBlocks + ref.indexBlocks);
      assert.equal(r.built, prior[i].calls.bodies);
      same(r, a[i], [
        'revision',
        'programs',
        'visited',
        'built',
        'skipped',
        'rebound',
        'emitted',
        'reuse',
        'root',
        'indexRoot',
        'blocks',
      ]);
      if (r.reuse) {
        same(r, a[i - 1], ['root', 'indexRoot']);
        continue;
      }
      assert.equal(r.members, ref.stats.records);
      assert.equal(r.relations, full[i].lanes.associations.n);
      assert.equal(r.assessments, full[i].lanes.coverage.n);
      assert.equal(r.retained, ref.stats.retained);
      assert.equal(r.visited, ref.bodies);
      assert.deepEqual(r.postings, ref.metric);
      if (r === c[i]) {
        assert.equal(r.encoded, r.members);
        assert.equal(r.rebuilt, r.files);
        assert.equal(r.contributions, ref.stats.contributions);
        assert.equal(r.excerpts, r.retained);
      } else if (i > 0) {
        assert(r.skipped > 0 && r.rebound > 0 && r.rebuilt < r.files && r.encoded < r.members);
        assert(r.verified < ref.stats.verified && r.excerpts < r.retained);
        same(r, a[i], [
          'files',
          'recounted',
          'rebuilt',
          'encoded',
          'excerpts',
          'verified',
          'contributions',
          'edgeFiles',
        ]);
      }
    }
  }
  console.log(
    'Four revisions passed both writers, the matched control, both signed roots and full exports',
  );
}
assert(['all', 'generated', 'history'].includes(mode));
if (mode !== 'history') generated();
if (mode !== 'generated') history();
