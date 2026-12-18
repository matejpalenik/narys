'use strict';
// A separate disposable process isolates the qualification verifier's ban
// on legacy reconstruction. Never load the primary reader into this process.
const { initialize } = require('../qualification/reference/trust.cjs');
const { write } = require('../qualification/reference/publish.cjs');
const { admit } = require('../qualification/reference/gate.cjs');
const { sample } = require('./input.cjs');
const { S } = process.env;

async function prepare() {
  await initialize();
  // initialize() creates the test trust directory exclusively. No reader
  // needs signing access after this process.
  try {
    for (let i = 0; i < 3; i++) {
      const input = sample(i);
      await write(input, S + '/native', S + '/staging-' + i, i);
      await admit(input, S + '/native', i, S + '/admission-' + i);
    }
  } finally {
    require('node:fs').unlinkSync(S + '/trust/issue.pem');
  }
}
prepare().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
