'use strict';
// Imported only by the independent repeat. Keep the existing writer intact.
// Observe newly inserted block keys at the compressor boundary. No record
// materialization or reverse lookup in the archived snapshot is needed.
if (process.argv[1] === require.resolve('../assembly/trial.cjs')) {
  const { Blocks } = require('../qualification/reference/blocks.cjs');
  const { Builder } = require('../assembly/build.cjs');
  const fs = require('node:fs'),
    path = require('node:path'),
    assert = require('node:assert/strict');
  const add = Builder.prototype.add,
    put = Blocks.prototype.put;
  let keys;
  Blocks.prototype.put = function (type, value) {
    const before = this.counts[type]?.added ?? 0;
    const key = put.call(this, type, value);
    if (this.dir === path.join(process.env.OUTPUT, 'archive') && this.counts[type].added !== before)
      keys.push(Buffer.from(key, 'hex'));
    return key;
  };
  Builder.prototype.add = function (input) {
    keys = [];
    const row = add.call(this, input);
    assert.equal(keys.length, row.blocks);
    fs.writeFileSync(path.join(process.env.OUTPUT, 'delta-' + row.index), Buffer.concat(keys), {
      flag: 'wx',
    });
    keys = undefined;
    return row;
  };
}
