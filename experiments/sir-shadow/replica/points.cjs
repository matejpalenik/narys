'use strict';
const { assert, log, fs, hash } = require('../qualification/reference/baseline/env.cjs');
const { Blocks } = require('../qualification/reference/blocks.cjs');
const { budget } = require('../qualification/reference/requests.cjs');
const { build, lookup } = require('./directory.cjs');

const pointRows = Number(process.argv[2] ?? 224);
const total = 1_000_000;
const workspace = fs.mkdtempSync(process.env.S + '/points-');
function row(i) {
  const lane = i % 11 === 10 ? 1 : 0;
  const kind = lane ? 'association' : 'record';
  const raw = hash('identity/' + i);
  const key = i < 600 ? '1234aabb' + raw.slice(8) : raw;
  return {
    lane,
    id: 'urn:narys:sir:' + kind + ':' + key,
    shard: hash('group/' + Math.floor(i / 512)),
    slot: i % 512,
  };
}
function* input() {
  for (let i = 0; i < total; i++) yield row(i);
}
const started = performance.now();
const writer = new Blocks(workspace, true);
writer.begin();
const { root, scratchBytes, count } = build(writer, input(), pointRows);
writer.commit();
writer.close();
assert.equal(count, total);
const prepared = performance.now() - started;
let maxReads = 0,
  maxCandidates = 0;
const probes = [0, 5, 10, 593, 599, 600, 786430, 786431, 786432, 999999];
for (let i = 0; i < 96; i++) probes.push((i * 104729 + 761) % total);
for (const i of probes) {
  const db = new Blocks(workspace);
  try {
    const { id, lane, shard, slot } = row(i);
    const hits = [...lookup(db, root, budget({})).positions(lane, id)];
    // Same filter as the adapter. A prefix hit cannot establish identity.
    const full = hits.filter(
      ([owner, ordinal]) => owner === shard && row(Math.floor(i / 512) * 512 + ordinal).id === id,
    );
    assert.deepEqual(full, [[shard, slot]]);
    maxReads = Math.max(maxReads, db.reads);
    maxCandidates = Math.max(maxCandidates, hits.length);
  } finally {
    db.close();
  }
}
assert(maxCandidates > 512);
assert(maxReads < 32);
log({
  pointRows,
  total,
  prepared,
  scratchBytes,
  bytes: fs.statSync(workspace + '/blocks.sqlite').size,
  probes: probes.length,
  maxCandidates,
  maxReads,
  peakKiB: process.resourceUsage().maxRSS,
});
