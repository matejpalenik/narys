'use strict';
// Separate process. Only this generated control can create a temporary
// signing key. Never open a historical study in write mode.
const { assert, fs } = require('../qualification/reference/baseline/env.cjs');
const { initialize } = require('../qualification/reference/trust.cjs');
const { write } = require('../qualification/reference/publish.cjs');
const { admit } = require('../qualification/reference/gate.cjs');
const { cases } = require('./cases.cjs');
const { fail } = require('../reuse/observe.cjs');

async function prepare() {
  const { S, OUTPUT, PROFILE } = process.env;
  assert.equal(PROFILE, 'generated');
  assert.equal(S, OUTPUT);
  await initialize();
  try {
    for (const [i, { x }] of cases().entries()) {
      await write(x, S + '/native', S + '/staging-' + i, i);
      await admit(x, S + '/native', i, S + '/admission-' + i);
    }
  } finally {
    fs.unlinkSync(S + '/trust/issue.pem');
  }
}
prepare().catch(fail);
