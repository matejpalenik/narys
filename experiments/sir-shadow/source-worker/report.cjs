'use strict';
const assert = require('node:assert/strict');
const { hash } = require('node:crypto');
const { report, list, get } = require('../payload-free/report.cjs');
const checks = {};
for (const name of ['provision', 'initial', 'during', 'published', 'after', 'storage', 'compare'])
  checks[name] = get(name);
checks.recovery = list('recovery.jsonl');
checks.appendFaults = list('faults.jsonl');
const before = list('preaudit.jsonl'),
  after = list('audit.jsonl');
assert.deepEqual(before, after);
checks.preRestart = hash('sha256', JSON.stringify(before));
const bases = list('bases.jsonl');
assert.deepEqual(list('prebases.jsonl'), bases);
checks.baseRestart = hash('sha256', JSON.stringify(bases));
report(checks, after);
require('node:fs').copyFileSync(
  process.env.OUTPUT + '/bases.jsonl',
  process.env.OUTPUT + '/results/bases.jsonl',
  require('node:fs').constants.COPYFILE_EXCL,
);
