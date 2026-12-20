'use strict';
const { report, list, get } = require('../payload-free/report.cjs');
const checks = {};
for (const name of ['provision', 'initial', 'during', 'published', 'after', 'storage', 'compare'])
  checks[name] = get(name);
checks.recovery = list('recovery.jsonl');
const before = list('preaudit.jsonl'),
  after = list('audit.jsonl');
require('node:assert/strict').deepEqual(before, after);
checks.preRestart = require('node:crypto').hash('sha256', JSON.stringify(before));
report(checks, after);
