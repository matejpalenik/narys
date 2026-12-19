'use strict';
// Deliberately change copies of the observations. A failed timing criterion
// is a valid result. A false semantic match or a missing control is not.
const fs = require('node:fs'),
  path = require('node:path'),
  cp = require('node:child_process'),
  assert = require('node:assert/strict');
const root = path.join(__dirname, 'results'),
  tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'replay-check-'));
const check = () =>
  cp.spawnSync(process.execPath, [path.join(__dirname, 'verify.cjs'), tmp], { encoding: 'utf8' });
try {
  for (const f of [
    'bindings',
    'pressure',
    'overflow',
    'old1',
    'new1',
    'new2',
    'old2',
    'first',
    'control1',
    'control2',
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
    ['first', 'fact witness', (r) => (r[1].proof.current.witness = '0'.repeat(64))],
    ['control2', 'control semantic mismatch', (r) => r[1].proof.inventory.records++],
    ['control1', 'excerpt digest', (r) => (r[0].proof.excerpts = 'a'.repeat(64))],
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
    ['first', 'declaration accounting', (r) => r[1].metrics.partition.headerFacts++],
    ['small', 'omitted supporting endpoint', (r) => r[2].metrics.partition.endpoints++],
    ['second', 'unreported relationship', (r) => r[1].metrics.partition.hiddenRelations--],
    [
      'control2',
      'unreported repeat load',
      (r) => {
        r[1].archive.fetches--;
        r[1].io.fetches--;
      },
    ],
    [
      'first',
      'transfer work from archive to replay',
      (r) => {
        r[1].replay.payloadBytes++;
        r[1].archive.payloadBytes--;
      },
    ],
    ['first', 'omitted replay bytes', (r) => r[1].replay.payloadBytes--],
    ['first', 'unknown verifier arm', (r) => (r[2].verifier = 'split')],
    ['history', 'archive growth', (r) => r[3].archiveBytes++],
    [
      'first',
      'reused predecessor seal',
      (r) =>
        (r[1].proof.commitment = JSON.parse(
          fs
            .readFileSync(
              path.join(__dirname, '../declaration-validation/results/first.jsonl'),
              'utf8',
            )
            .trim()
            .split('\n')[1],
        ).proof.commitment),
    ],
    ['second', 'body analysis on unchanged input', (r) => r[3].calls.bodies++],
    ['pressure', 'hide a spill regression', (r) => (r[12].regression = false)],
    ['overflow', 'lose a spilled position', (r) => r[12].overflow--],
    ['overflow', 'double SQL request', (r) => (r[12].sql = 2 * r[12].reference)],
    ['old1', 'missing cold replay', (r) => r.shift()],
    ['new2', 'missing diagnostic block', (r) => r[1].work.confirmed--],
    ['old2', 'extra diagnostic CPU omitted', (r) => (r[1].cpuMs = 0)],
    ['new1', 'changed diagnostic basis', (r) => (r[1].root = r[0].root)],
    ['first', 'unconfirmed derived page', (r) => r[1].metrics.replay.confirmed--],
    ['second', 'duplicate compact payload', (r) => r[1].metrics.replay.payloadBytes++],
    ['small', 'lost position', (r) => r[1].metrics.replay.positions.resident--],
    ['control2', 'replay compiler shortcut', (r) => r[2].metrics.replay.programs--],
    ['first', 'missing posting work', (r) => r[2].metrics.replay.postings.records--],
    [
      'second',
      'position SQL regression',
      (r) => {
        const p = r[2].metrics.replay.positions;
        p.sql = p.operations;
      },
    ],
    ['generated-wire', 'decoding omitted', (r) => (r[1].decoded = false)],
    ['generated-wire', 'omitted generated export', (r) => r.pop()],
  ]) {
    const file = path.join(tmp, f + '.jsonl'),
      contents = fs.readFileSync(file, 'utf8');
    const rows = contents.trim().split('\n').map(JSON.parse);
    fn(rows);
    assert.notEqual(rows.map((r) => JSON.stringify(r)).join('\n') + '\n', contents, label);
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
