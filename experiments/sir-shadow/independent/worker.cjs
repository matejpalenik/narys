'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { targets, prepare } = require('../cross-repository/inputs.cjs');
const { environment, initialize, arm } = require('../cross-repository/run.cjs');
const { verify } = require('./repeat.cjs');
const reference = path.resolve(__dirname, '../cross-repository');
const pins = targets(fs.readFileSync(path.join(reference, 'targets.txt'), 'utf8'));
const mkdir = (p) => fs.mkdirSync(p, { mode: 0o700 });
const { pathToFileURL } = require('node:url');
async function digest(dir) {
  const h = createHash('sha256');
  for await (const b of fs.createReadStream(
    path.join(dir, 'second-build', 'archive', 'blocks.sqlite'),
  ))
    h.update(b);
  return h.digest('hex');
}
async function build(repos, root) {
  process.umask(0o077);
  mkdir(root);
  await initialize(root);
  for (const [id, pin] of pins.entries()) {
    const dir = path.join(root, String(id));
    mkdir(dir);
    try {
      prepare(repos, pin, 10, dir);
      const env = environment(root, dir);
      const r = spawnSync(
        process.execPath,
        [
          '--import',
          './apps/worker/node_modules/tsx/dist/loader.mjs',
          path.join(reference, 'inputs.cjs'),
        ],
        { env, timeout: 600000, encoding: 'utf8' },
      );
      assert.equal(r.status, 0, 'input discovery');
      fs.writeFileSync(path.join(dir, 'inputs.jsonl'), r.stdout, { flag: 'wx' });
      const preload = (file) => ({
        ...env,
        NODE_OPTIONS:
          '--import=' +
          pathToFileURL(path.resolve('apps/worker/node_modules/tsx/dist/loader.mjs')) +
          ' --import=' +
          pathToFileURL(require.resolve(file)),
      });
      await arm(preload('./draft4.cjs'), 'second');
      await arm(preload('./capture.cjs'), 'first');
      const { record } = await verify(dir, id, pin, root, digest);
      fs.writeFileSync(path.join(dir, 'qualified.json'), JSON.stringify(record) + '\n', {
        flag: 'wx',
      });
      console.log(JSON.stringify(record));
    } catch (error) {
      console.error(
        'worker failed',
        id,
        error.stage ?? 'compare',
        error.reason ?? error.code ?? 'check',
        error.message.slice(0, 128),
      );
      process.exitCode = 1;
    }
  }
}
module.exports = { digest, pins };
if (require.main === module)
  build(...process.argv.slice(2).map((p) => path.resolve(p))).catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
