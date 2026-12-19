'use strict';
// Deliberately exhaustive, offline control. A request may never call this.
const { assert, fs, log } = require('../qualification/reference/baseline/env.cjs');
const { Blocks, all } = require('../qualification/reference/blocks.cjs');
const { open } = require('../qualification/reference/reader.cjs');
const { budget } = require('../qualification/reference/requests.cjs');
const { keys, format, build, candidates, tree } = require('./indexes.cjs');
const { tickets, digest } = require('./tickets.cjs');
const { OUTPUT, ARCHIVE } = process.env;

function audit(index) {
  const { identity, token } = JSON.parse(fs.readFileSync(OUTPUT + '/' + index + '.binding'));
  const signer = tickets(fs.readFileSync(OUTPUT + '/secret'));
  const receipt = signer.verify(identity, token);
  assert.equal(receipt.index, index);
  const db = new Blocks(OUTPUT + '/v2');
  const view = open(ARCHIVE, index);
  const dir = fs.mkdtempSync(OUTPUT + '/clean-');
  try {
    const manifest = db.get(format, receipt.anchor);
    assert.deepEqual(manifest.identity, identity);
    assert.deepEqual(manifest.pin, view.grant);
    assert.equal(digest(view.grant), receipt.grant);
    const rebuilt = build(dir, ARCHIVE, view.grant, identity, manifest.count);
    assert.equal(rebuilt.anchor, receipt.anchor);
    assert.deepEqual(rebuilt.root, manifest.root);
    const start = performance.now();
    const stable = keys(view);
    const directory = tree(db, 'files');
    const totals = [0, 0];
    let collisions = 0,
      files = 0;
    // Compare from the real archive into the persisted point lists. Traverse
    // every prefix match, including later pages, even after finding a hit.
    for (const [shard, file] of view.files()) {
      files++;
      const ranges = directory.find(manifest.root.files, shard);
      assert.equal(ranges.length, 2);
      for (const [lane, kind] of ['members', 'relations'].entries()) {
        let slot = 0;
        for (const entry of all(view.db, kind, file[kind])) {
          const key = stable(lane, shard, slot, entry);
          let hits = 0;
          for (const pos of candidates(db, ranges[lane], key, budget({}))) {
            if (pos === slot) hits++;
            else {
              assert.notEqual(stable(lane, shard, pos), key);
              collisions++;
            }
          }
          assert.equal(hits, 1);
          slot++;
        }
        totals[lane] += slot;
      }
    }
    assert.equal(totals[0] + totals[1], manifest.count);
    log({
      index,
      revision: identity.revision,
      snapshotId: identity.snapshotId,
      root: digest(rebuilt.root),
      cleanMs: rebuilt.ms,
      pointMs: performance.now() - start,
      files,
      records: totals[0],
      associations: totals[1],
      collisions,
      peakKiB: process.resourceUsage().maxRSS,
    });
  } finally {
    view.db.close();
    db.close();
    fs.rmSync(dir, { recursive: true });
  }
}
try {
  audit(Number(process.argv[2]));
} catch (e) {
  console.error(e.name, e.reason ?? e.code ?? '', 'offline directory audit failed');
  process.exitCode = 1;
}
