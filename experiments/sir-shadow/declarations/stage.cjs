'use strict';
const { adapt } = require('../receipts/adapter.cjs');
const { Builder } = require('./builder.cjs');
adapt('../assembly/trial.cjs', [["const { Builder } = require('./build.cjs');", '']], { Builder });
