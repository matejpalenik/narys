'use strict';
// Deliberately change copies of the observations. A failed timing criterion
// is a valid result. A false semantic match or a missing control is not.
const fs = require('node:fs'),
  path = require('node:path'),
  cp = require('node:child_process'),
  assert = require('node:assert/strict');
const root = path.join(__dirname, 'results'),
  tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'declarations-check-'));
const check = () =>
  cp.spawnSync(process.execPath, [path.join(__dirname, 'verify.cjs'), tmp], { encoding: 'utf8' });
try {
  for (const f of [
    'history-split',
    'generated-split',
    'history-repeat',
    'history-split-repeat',
    'compare-mixed',
    'compare-split',
    'bindings',
    'first',
    'matched',
    'repeated',
    'second',
    'history',
    'generated',
    'small',
    'generated-wire',
    'history-wire',
  ])
    fs.copyFileSync(path.join(root, f + '.jsonl'), path.join(tmp, f + '.jsonl'));
  const start = check();
  assert.equal(start.status, 0, start.stderr);
  for (const [f, label, fn] of [
    ['compare-split', 'missing directory reads', (r) => (r[1].io.directoryBytes = 0)],
    [
      'compare-mixed',
      'different declaration witness',
      (r) => (r[2].proof.current.witness = r[1].proof.current.witness),
    ],
    ['first', 'hidden header count', (r) => r[1].metrics.partition.checked++],
    ['second', 'hidden associations', (r) => r[2].metrics.partition.hiddenRelations++],
    ['small', 'lost assertion', (r) => r[1].metrics.partition.headerFacts++],
    ['history-split', 'wrong posting root', (r) => (r[2].indexRoot = r[0].indexRoot)],
    ['generated-split', 'wrong split replay volume', (r) => r[1].payloadBytes++],
    ['first', 'missing body pages', (r) => r[1].stripes.body.unique--],
    ['history-split-repeat', 'missing directory', (r) => r[0].directories--],
    ['first', 'fact witness', (r) => (r[1].proof.current.witness = '0'.repeat(64))],
    ['repeated', 'control semantic mismatch', (r) => r[1].proof.inventory.records++],
    ['matched', 'excerpt digest', (r) => (r[0].proof.excerpts = 'a'.repeat(64))],
    ['history-wire', 'public snapshot ID', (r) => (r[2].proof.snapshotId = r[1].proof.snapshotId)],
    [
      'history-wire',
      'digest from the wrong revision',
      (r) => (r[2].digest = r[2].readback = r[1].digest),
    ],
    ['history-wire', 'changed file readback', (r) => (r[0].readback = '0'.repeat(64))],
    ['history-wire', 'export calls analyzer', (r) => (r[3].calls.analyses = 1)],
    ['second', 'private order', (r) => (r[1].proof.privateOrder = r[0].proof.privateOrder)],
    ['second', 'public ID on private result', (r) => (r[0].proof.snapshotId = 'alias')],
    ['second', 'canonical sort on native path', (r) => (r[0].marks.publicId = 1)],
    ['first', 'claimed facts', (r) => r[1].metrics.validation.reusedFacts++],
    ['second', 'omitted schema work', (r) => r[1].metrics.validation.checkedRecords--],
    [
      'first',
      'nonlocal shortcut',
      (r) => (r[1].metrics.validation.nonlocal = r[1].metrics.validation.checkedSubjects + 1),
    ],
    ['first', 'rebind grant', (r) => (r[3].proof = r[2].proof)],
    ['small', 'basis substitution', (r) => (r[2].proof.basis = r[0].root)],
    [
      'small',
      'lost root relationships',
      (r) => (r[1].metrics.partition.inherited -= r[1].metrics.partition.inheritedRoots),
    ],
    ['first', 'member block scan', (r) => (r[1].memberSlots = r[1].metrics.replay.members)],
    ['first', 'unexpected full verifier', (r) => (r[2].calls.analyses = 1)],
    ['second', 'missed incoming dependency', (r) => r[2].metrics.partition.indirect++],
    ['second', 'truncated claims', (r) => r[1].proof.inventory.facts--],
    ['first', 'missing ontology query', (r) => r[1].metrics.queries.executed--],
    ['first', 'unexpected sort', (r) => r[2].sorts.runs++],
    ['bindings', 'binding', (r) => (r[0].binding = r[1].binding)],
    ['generated-wire', 'omitted generated export', (r) => r.pop()],
  ]) {
    const file = path.join(tmp, f + '.jsonl'),
      contents = fs.readFileSync(file, 'utf8');
    const rows = contents.trim().split('\n').map(JSON.parse);
    fn(rows);
    fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    const result = check();
    assert.equal(result.status, 1, label);
    assert.match(result.stderr, /AssertionError/);
    console.log('Rejected', label);
    fs.writeFileSync(file, contents);
  }
  assert.equal(check().status, 0);
  console.log('Restored. Verified.');
} finally {
  fs.rmSync(tmp, { recursive: true });
}
