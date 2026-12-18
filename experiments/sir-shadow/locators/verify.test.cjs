'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test('offline gate rejects incompatible and over-budget evidence', () => {
  const source = path.join(__dirname, 'results');
  const work = fs.mkdtempSync(path.join(process.env.S, 'negative-'));
  const history = fs
    .readFileSync(path.join(source, 'history.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
  fs.copyFileSync(path.join(source, 'cases.jsonl'), path.join(work, 'cases.jsonl'));
  function gate(change) {
    const rows = structuredClone(history);
    change?.(rows);
    fs.writeFileSync(
      path.join(work, 'history.jsonl'),
      rows.map((r) => JSON.stringify(r)).join('\n') + '\n',
    );
    const res = spawnSync(process.execPath, [path.join(__dirname, 'verify.cjs'), work], {
      encoding: 'utf8',
    });
    assert.ifError(res.error);
    return res;
  }
  const baseline = gate();
  assert.equal(baseline.status, 0, baseline.stderr);
  for (const change of [
    (r) => r.pop(),
    (r) => r[1].prep.shared.dataBlocks++,
    (r) => (r[0].passes[0].summary.publicId = r[1].passes[0].summary.publicId),
    (r) => r[2].prep.catalog.retained--,
    (r) => (r[3].passes[1].fixed.shared.maxStatements = 401),
    (r) => r[0].passes[1].fixed.shared.matched++,
    (r) => r[0].passes[1].linked.session.counts.record.fallback--,
    (r) => (r[3].passes[0].fixed.catalog.moduleMs = [1, 151, 159]),
  ]) {
    const result = gate(change);
    assert.equal(result.status, 1, String(change));
    assert.match(result.stderr, /AssertionError/);
  }
});
