'use strict';
// Supply only request coordinates, the public verifier and a restricted
// reader role. Never pass full expected answers or archive paths to a client.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { hash } = require('node:crypto');
const { pins } = require('../independent/worker.cjs');

async function history(lab, output, id, variant) {
  const control = fs
    .readFileSync(path.join(lab, 'oracle-' + id + '.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
  assert.equal(control.length, 10);
  const queries = control.map(({ n, plan: { modules, ...plan } }) => ({
    n,
    plan: { ...plan, moduleCount: modules.length, order: hash('sha256', JSON.stringify(modules)) },
  }));
  for (const [i, delay] of [2, 8, 25].entries()) {
    for (const batch of (id + i) % 2 ? [true, false] : [false, true]) {
      const dir = fs.mkdtempSync(path.join(output, 'visitor-'));
      for (const f of ['w' + id + '.json', 'verify.pem'])
        fs.copyFileSync(path.join(lab, f), path.join(dir, f));
      const arm = batch ? variant : 'scalar';
      const name = path.join(output, [id, delay, arm].join('-'));
      const log = fs.openSync(name + '.jsonl', 'wx', 0o600);
      const start = performance.now();
      const child = spawn(
        process.execPath,
        [
          '--max-old-space-size=1500',
          '--import',
          './apps/worker/node_modules/tsx/dist/loader.mjs',
          require.resolve('./sample.cjs'),
          dir,
          id,
          delay,
        ],
        {
          stdio: ['pipe', log, 'inherit'],
          timeout: 1200000,
          env: {
            PATH: process.env.PATH,
            HOME: dir,
            TMPDIR: dir,
            NARYS_SHADOW_NETWORK: '1',
            NARYS_SHADOW_BATCH: batch ? (variant === 'batch' ? '1' : 'evidence') : '0',
          },
        },
      );
      fs.closeSync(log);
      child.stdin.end(JSON.stringify(queries));
      const [code, signal] = await once(child, 'close');
      console.log(
        JSON.stringify({ id, delay, arm, elapsedMs: performance.now() - start, code, signal }),
      );
      assert.equal(code, 0);
    }
  }
}
async function run(lab, output, variant = 'batch') {
  assert(['batch', 'evidence'].includes(variant));
  fs.mkdirSync(output, { mode: 0o700 });
  const jobs = await Promise.allSettled(
    [...pins.keys()].map((id) => history(lab, output, id, variant)),
  );
  for (const job of jobs) if (job.status === 'rejected') throw job.reason;
}
if (require.main === module)
  run(...process.argv.slice(2)).catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
