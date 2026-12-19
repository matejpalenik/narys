'use strict';
const { session, adapt } = require('./adapter.cjs');
const disabled = process.argv[3] === 'disabled';
if (disabled) process.argv[3] = 'incremental';
adapt('../admission/trial.cjs', [["const { Session } = require('./session.cjs');", '']], {
  Session: session(disabled),
});
