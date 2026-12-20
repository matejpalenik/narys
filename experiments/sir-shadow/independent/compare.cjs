'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const { spawnSync } = require('node:child_process');
const { hash } = require('node:crypto');
const assert = require('node:assert/strict');
const lines = (s) => s.trim().split('\n').filter(Boolean).map(JSON.parse);
function diff(control, actual) {
  assert.equal(control.length, actual.length, 'truncated history');
  return control.map((c, i) => {
    const a = actual[i];
    assert.equal(c.n, a.n);
    assert.equal(Number(c.id), a.id);
    const failures = [],
      matched = [];
    for (const [arm, r] of [
      ['control', c],
      ['candidate', a],
    ])
      for (const { label, reason } of r.errors) failures.push({ label, arm, reason });
    if (c.moduleCount !== a.moduleCount || a.moduleCount !== c.plan.modules.length)
      failures.push({ label: 'module-count' });
    const length = Math.max(c.entries.length, a.entries.length);
    for (let j = 0; j < length; j++) {
      const x = c.entries[j],
        y = a.entries[j];
      if (x?.label === y?.label && x.hash && x.hash === y.hash && x.status === y.status)
        matched.push(x.label);
      else failures.push({ label: x?.label ?? y.label, reason: 'response', j });
    }
    return { id: a.id, n: i, matched: matched.length, expected: c.entries.length, failures };
  });
}
function run(lab, id, name, count = 10) {
  const control = lines(fs.readFileSync(path.join(lab, 'oracle-' + id + '.jsonl'), 'utf8')).slice(
    0,
    count,
  );
  assert.equal(control.length, count);
  const dir = fs.mkdtempSync(path.join(lab, 'client-'));
  for (const f of ['w' + id + '.json', 'verify.pem'])
    fs.copyFileSync(path.join(lab, f), path.join(dir, f));
  const r = spawnSync(
    process.execPath,
    [
      '--max-old-space-size=7850',
      '--import',
      './apps/worker/node_modules/tsx/dist/loader.mjs',
      require.resolve('./replay.cjs'),
      dir,
      id,
    ],
    {
      input: JSON.stringify(
        control.map(({ n, plan: { modules, ...plan } }) => ({
          n,
          plan: {
            ...plan,
            moduleCount: modules.length,
            order: hash('sha256', JSON.stringify(modules)),
          },
        })),
      ),
      env: {
        PATH: process.env.PATH,
        HOME: dir,
        TMPDIR: dir,
        NARYS_SHADOW_BATCH: process.env.NARYS_SHADOW_BATCH,
      },
      encoding: 'utf8',
      timeout: 600000,
      maxBuffer: 64000000,
    },
  );
  fs.writeFileSync(path.join(lab, name + '-' + id + '.jsonl'), r.stdout, { flag: 'wx' });
  fs.writeFileSync(path.join(lab, name + '-' + id + '.err'), r.stderr, { flag: 'wx' });
  assert.equal(r.status, 0, 'reader exit ' + id);
  const comparisons = diff(control, lines(r.stdout));
  console.log(JSON.stringify(comparisons));
  if (comparisons.some((c) => c.failures.length)) process.exitCode = 1;
}
module.exports = { diff };
if (require.main === module)
  run(process.argv[2], Number(process.argv[3]), process.argv[4], Number(process.argv[5] ?? 10));
