'use strict';
const { fs, path, assert } = require('../qualification/reference/baseline/env.cjs');
const { ProofBlocks } = require('./blocks.cjs');
const { ReplayScratch } = require('./positions.cjs');
const { adapt } = require('../receipts/adapter.cjs');

function openReplay(options) {
  let source;
  class Tracked extends ProofBlocks {
    constructor(dir, write) {
      super(dir, write, source);
    }
  }
  let current;
  const { Builder } = adapt(
    '../assembly/build.cjs',
    [
      ["const { Blocks } = require('../qualification/reference/blocks.cjs');", ''],
      ["const { Scratch } = require('./scratch.cjs');", ''],
      [
        '        stage.finish();',
        '        capture(files,stage,result.origin,result.meta.run,db.confirmed); stage.finish();',
      ],
    ],
    {
      Blocks: Tracked,
      Scratch: ReplayScratch,
      __dirname: path.dirname(require.resolve('../assembly/build.cjs')),
      capture(files, stage, origin, run, confirmed) {
        current = { files: files.filter(Boolean), stage, origin, run, confirmed };
      },
    },
  );
  const scratch = fs.mkdtempSync(path.join(options.scratch, 'replay-'));
  const compiled = new Builder(scratch, options);
  return {
    close() {
      compiled.close();
      current = undefined;
    },
    reproduce(x, view, indexRoot) {
      current = undefined;
      source = view.db;
      let work;
      try {
        work = compiled.add(x);
      } finally {
        source = undefined;
      }
      assert(current && !work.reuse, 'unexpected replay hit');
      assert.deepEqual(current.run, view.run, 'different producer metadata');
      assert.equal(work.root, view.root, 'derivation mismatch records or manifest');
      assert.equal(work.indexRoot, indexRoot, 'wrong posting directory');
      work.positions = current.stage.report();
      work.confirmed = current.confirmed;
      assert.equal(work.blocks, work.confirmed);
      assert.equal(work.payloadBytes, work.blocks * 32);
      return { ...current, work };
    },
  };
}
module.exports = { openReplay };
