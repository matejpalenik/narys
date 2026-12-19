'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { targets } = require('./inputs.cjs');

const [destination, list = path.join(__dirname, 'targets.txt'), n = '10'] = process.argv.slice(2);
assert(destination, 'give a fresh private destination');
const plans = targets(fs.readFileSync(list, 'utf8')),
  depth = Number(n);
assert(Number.isSafeInteger(depth) && depth >= 2);
process.umask(0o077);
const root = path.resolve(destination);
fs.mkdirSync(root, { mode: 0o700 });
function git(args) {
  execFileSync('git', args, {
    cwd: root,
    env: {
      PATH: process.env.PATH,
      HOME: root,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_TERMINAL_PROMPT: '0',
      GIT_ASKPASS: '/usr/bin/false',
    },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
}
for (const { repository, tip } of plans) {
  const dir = path.join(root, repository + '.git');
  fs.mkdirSync(dir, { recursive: true });
  git(['init', '-q', '--bare', dir]);
  git([
    '-C',
    dir,
    '-c',
    'credential.helper=',
    '-c',
    'protocol.version=2',
    'fetch',
    '-q',
    '--no-tags',
    '--no-recurse-submodules',
    '--depth=' + depth,
    'https://github.com/' + repository + '.git',
    tip,
  ]);
  console.log(repository, tip);
}
