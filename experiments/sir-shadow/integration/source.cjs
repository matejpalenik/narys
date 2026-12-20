'use strict';
const { execFileSync } = require('node:child_process');
const { worker, assert, fs } = require('../publication/common.cjs');
const { RepositoryInventory, GitTreePath } = worker('@narys/shared/architecture');
const { GitInventory } = worker('@narys/shared/architecture/infrastructure/analysis/git-inventory');

// The acquisition seam replaces GitHub installation access with a frozen bare
// mirror. Never check out a tree, execute repository code or fetch missing blobs.
function mirror(run, artifacts) {
  const { repo, repository } = JSON.parse(fs.readFileSync(process.env.STUDY_TARGET, 'utf8'));
  const origin = GitInventory.origin(run);
  assert.equal(origin.repositoryId, repository);
  const git = (args, input) =>
    execFileSync('git', ['--no-replace-objects', '--no-lazy-fetch', '-C', repo, ...args], {
      input,
      maxBuffer: 256 * 1024 * 1024,
    });
  const tree = git(['ls-tree', '-rtz', '--full-tree', origin.commit]);
  const entries = [];
  for (let pos = 0; pos < tree.length;) {
    const end = tree.indexOf(0, pos);
    const cut = tree.indexOf(9, pos);
    assert(cut > pos && cut < end);
    const [mode, , objectId] = tree.toString('ascii', pos, cut).split(' ');
    entries.push({ path: GitTreePath.fromBytes(tree.subarray(cut + 1, end)), mode, objectId });
    pos = end + 1;
  }
  RepositoryInventory.verify(entries);
  const files = entries.filter((e) => ['100644', '100755'].includes(e.mode));
  const objects = git(['cat-file', '--batch'], files.map((e) => e.objectId).join('\n') + '\n');
  let start = 0,
    receipt;
  const content = new Map();
  for (const entry of files) {
    const end = objects.indexOf(10, start);
    const [oid, type, length] = objects.toString('ascii', start, end).split(' ');
    assert.equal(oid, entry.objectId);
    assert.equal(type, 'blob');
    start = end + 1 + Number(length);
    assert.equal(objects[start], 10);
    content.set(entry.path, objects.subarray(end + 1, start++));
  }
  assert.equal(start, objects.length);
  function check(r, signal) {
    signal.throwIfAborted();
    assert.deepEqual(r, run);
  }
  return {
    async inventory(r, signal) {
      check(r, signal);
      receipt = await artifacts.write(
        Buffer.from(JSON.stringify({ pathEncoding: 1, runId: r.runId, ...origin, entries })),
      );
      await artifacts.pinInventory(origin, receipt);
      return receipt;
    },
    async readInventory(r, id, signal) {
      check(r, signal);
      assert.equal(id, receipt);
      return GitInventory.read(await artifacts.read(id), origin).entries;
    },
    async readFile({ run: r, inventory, signal, path }) {
      check(r, signal);
      assert.equal(inventory, receipt);
      return content.get(path.kind === 'inventory' ? path.value : GitTreePath.fromText(path.value));
    },
  };
}
module.exports = { mirror };
