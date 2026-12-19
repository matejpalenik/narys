'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { targets, prepare } = require('./inputs.cjs');

const read = (f) => fs.readFileSync(f, 'utf8');
const readRows = (f) =>
  fs.existsSync(f) ? read(f).trim().split('\n').filter(Boolean).map(JSON.parse) : [];
const write = (file, text) => fs.writeFileSync(file, text, { flag: 'wx', mode: 0o600 });
const mkdir = (f) => fs.mkdirSync(f, { mode: 0o700 });
function usage(dir) {
  let size = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const name = path.join(dir, entry.name);
    if (entry.isDirectory()) size += usage(name);
    else if (entry.isFile()) size += fs.statSync(name).size;
  }
  return size;
}
async function fingerprint(file) {
  const h = createHash('sha256');
  for await (const b of fs.createReadStream(file)) h.update(b);
  return h.digest('hex');
}
function environment(root, dir) {
  const { PATH, HOME, TMPDIR, LANG, JAVA_HOME, NARYS_JENA_BIN } = process.env;
  assert(NARYS_JENA_BIN, 'provide the pinned Jena bin directory');
  return {
    PATH,
    HOME,
    TMPDIR,
    LANG,
    JAVA_HOME,
    NARYS_JENA_BIN,
    NARYS_SIR_ONTOLOGY_DIR: path.resolve('packages/ontology'),
    S: root,
    E: dir,
    STUDY_TARGET: path.join(dir, 'target.json'),
    PROFILE: 'history',
    JVM_ARGS: '-Xmx2048m',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
  };
}

// Only the pinned local worker runs. Target names and Git data never enter
// a shell command. Suspend the whole history if an arm fails or stalls.
async function child(env, stage, script, args = [], output = stage, wire) {
  const file = path.join(env.E, output + '.jsonl'),
    err = path.join(env.E, stage + '.log');
  const out = fs.openSync(file, output === 'cold' ? 'a' : 'wx', 0o600);
  const log = fs.openSync(err, 'wx', 0o600);
  let guard;
  try {
    const p = spawn(
      process.execPath,
      [
        '--expose-gc',
        '--max-old-space-size=7850',
        '--import',
        './apps/worker/node_modules/tsx/dist/loader.mjs',
        path.resolve(__dirname, script),
        ...args,
      ],
      { env, stdio: ['ignore', out, log], detached: true },
    );
    const start = performance.now();
    let last = start,
      length = -1,
      reason;
    const check = () => {
      const size =
        fs.fstatSync(out).size + (wire && fs.existsSync(wire) ? fs.statSync(wire).size : 0);
      if (size !== length) {
        last = performance.now();
        length = size;
      }
      if (performance.now() - last > 600000) reason = 'stalled';
      if (usage(env.E) > 12 * 1024 ** 3) reason = 'scratch-limit';
      if (reason && p.exitCode === null && p.pid) {
        try {
          process.kill(-p.pid, 'SIGKILL');
        } catch (e) {
          if (e.code !== 'ESRCH') throw e;
        }
      }
    };
    guard = setInterval(check, 1000);
    const code = await new Promise((resolve, reject) => {
      p.once('error', reject);
      p.once('close', resolve);
    });
    clearInterval(guard);
    if (code !== 0 || reason)
      throw Object.assign(Error('phase failed'), { stage, reason: reason ?? 'exit', code });
    assert(usage(env.E) <= 12 * 1024 ** 3, 'scratch limit');
  } finally {
    clearInterval(guard);
    fs.closeSync(out);
    fs.closeSync(log);
  }
}
async function initialize(root) {
  const env = environment(root, root);
  await child(env, 'initialize', '../qualification/reference/trust.cjs');
  fs.unlinkSync(path.join(root, 'trust', 'issue.pem'));
}
async function cold(env, count) {
  await child(env, 'inputs', 'inputs.cjs');
  for (let i = 0; i < count; i++) await child(env, 'cold.' + i, 'oracle.cjs', [String(i)], 'cold');
}
async function arm(env, name) {
  const out = path.join(env.E, name + '-build');
  mkdir(out);
  await child({ ...env, OUTPUT: out }, name + '-writer', '../assembly/trial.cjs');
  const archive = path.join(out, 'archive'),
    db = path.join(archive, 'blocks.sqlite');
  const before = await fingerprint(db);
  const wire = name === 'second' ? path.join(env.E, 'wire.jsonl') : undefined;
  try {
    await child(
      { ...env, OUTPUT: path.join(env.E, name + '-check') },
      name,
      'shadow.cjs',
      wire ? [archive, wire] : [archive],
      name,
      wire,
    );
  } finally {
    assert.equal(await fingerprint(db), before, 'archive mutated');
  }
}
function collect(dir) {
  return Object.fromEntries(
    ['inputs', 'cold', 'first-writer', 'first', 'second-writer', 'second', 'wire'].map((name) => [
      name,
      readRows(path.join(dir, name + '.jsonl')),
    ]),
  );
}
async function matrix(repos, root, list, count) {
  const plans = targets(read(list));
  mkdir(root);
  const histories = plans.map((pin, id) => ({ pin, dir: path.join(root, String(id)) }));
  // Pin all chains up front. Complete the development controls before
  // starting any trials. Leave the final history unseen by the analyzers.
  async function phase(items, stage, work) {
    for (const history of items) {
      if (history.failed) continue;
      const { pin, dir } = history;
      try {
        await work(history);
      } catch (error) {
        history.failed = true;
        const completed = {};
        // A killed process may leave a partial line. Count only complete
        // rows for diagnostics. The strict reader still rejects that history.
        for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.jsonl'))) {
          completed[name.slice(0, -6)] = read(path.join(dir, name)).split('\n').length - 1;
        }
        const failed = {
          ...pin,
          stage: error.stage ?? stage,
          reason: error.reason ?? 'check',
          completed,
        };
        write(path.join(dir, 'failure.json'), JSON.stringify(failed) + '\n');
        console.error(JSON.stringify(failed));
        process.exitCode = 1;
      }
    }
  }
  for (const { dir } of histories) mkdir(dir);
  await phase(histories, 'prepare', ({ pin, dir }) => prepare(repos, pin, count, dir));
  const controls = (items) =>
    phase(items, 'cold', ({ dir }) => cold(environment(root, dir), count));
  async function trials(items) {
    for (const item of items) {
      for (const name of ['first', 'second']) {
        await phase([item], name, ({ dir }) => arm(environment(root, dir), name));
      }
      await phase([item], 'compare', ({ pin, dir }) => {
        const result = require('./verify.cjs').compare(pin, count, collect(dir));
        console.log(JSON.stringify(result));
        if (result.rawMismatches) process.exitCode = 1;
      });
    }
  }
  const development = histories.slice(0, -1),
    holdout = histories.slice(-1);
  await controls(development);
  await initialize(root);
  await trials(development);
  await controls(holdout);
  await trials(holdout);
}
module.exports = { environment, initialize, cold, arm, collect };
if (require.main === module) {
  process.umask(0o077);
  const [repos, root, list = path.join(__dirname, 'targets.txt'), n = '10'] = process.argv.slice(2);
  assert(repos && root, 'provide bare repository root and fresh output directory');
  matrix(path.resolve(repos), path.resolve(root), list, Number(n)).catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
