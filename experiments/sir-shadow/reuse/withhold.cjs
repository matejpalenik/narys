'use strict';
// A separate negative control. Drop the selected grant and revision from
// an exclusive scratch copy. Never open the original archive for writing.
const { fs, assert } = require('../qualification/reference/baseline/env.cjs');
const { DatabaseSync } = require('node:sqlite');
const { select } = require('../qualification/reference/binding.cjs');
function without(archive, dir, index) {
  fs.mkdirSync(dir, { mode: 0o700 });
  const path = dir + '/blocks.sqlite';
  fs.copyFileSync(archive + '/blocks.sqlite', path, fs.constants.COPYFILE_EXCL);
  const db = new DatabaseSync(path);
  try {
    for (const table of ['revisions', 'native_grants']) {
      assert.equal(db.prepare('DELETE FROM ' + table + ' WHERE n=?').run(index).changes, 1);
    }
  } finally {
    db.close();
  }
  assert.throws(() => select(dir, index), /absent receipt/);
}
if (require.main === module)
  without(process.env.ARCHIVE, process.env.OUTPUT + '/withheld', Number(process.argv[2]));
module.exports = { without };
