'use strict';
const { fs, path, assert } = require('../qualification/reference/baseline/env.cjs');
const { Blocks } = require('../qualification/reference/blocks.cjs');
const { adapt } = require('../receipts/adapter.cjs');

// The verifier consumes source, never the candidate's edit list, slots,
// checkpoints or receipts. Reuse the pinned streaming compiler and indexing
// algorithms in a disjoint store. Observe each newly inserted key once.
function openReplay(options) {
  const inserted = [];
  class Tracked extends Blocks {
    put(type, value) {
      const was = this.counts[type]?.added ?? 0;
      const key = super.put(type, value);
      if (this.counts[type].added !== was) inserted.push([type, key]);
      return key;
    }
  }
  let current;
  const { Builder } = adapt(
    '../assembly/build.cjs',
    [
      ["const { Blocks } = require('../qualification/reference/blocks.cjs');", ''],
      [
        '        stage.finish();',
        '        capture(files,stage,result.origin,result.meta.run); stage.finish();',
      ],
    ],
    {
      Blocks: Tracked,
      __dirname: path.dirname(require.resolve('../assembly/build.cjs')),
      capture(files, stage, origin, run) {
        current = { files: files.filter(Boolean), stage, origin, run };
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
      inserted.length = 0;
      current = undefined;
      const work = compiled.add(x);
      assert(current && !work.reuse, 'unexpected replay hit');
      assert.deepEqual(current.run, view.run, 'different producer metadata');
      assert.equal(work.root, view.root, 'derivation mismatch records or manifest');
      assert.equal(work.indexRoot, indexRoot, 'wrong posting directory');
      assert.equal(work.blocks, inserted.length);
      // A matching root does not imply availability. The candidate is
      // read-only and get verifies the type and uncompressed bytes. An old
      // key is reusable only within the session's immutable, stamped batch.
      for (const [type, key] of inserted) view.db.get(type, key);
      inserted.length = 0;
      return { ...current, work };
    },
  };
}
module.exports = { openReplay };
