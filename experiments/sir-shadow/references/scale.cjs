'use strict';
// Catalog microbenchmark only. No compiler, admission or projection in these timings.
const { assert, fs, hash, I, log } = require('../qualification/reference/baseline/env.cjs');
const { Blocks } = require('../qualification/reference/blocks.cjs');
const { tree, format, successor } = require('./indexes.cjs');
const width = 12;
const origin = { repository: 'generated/collection', revision: 'private/lookup/2' };
function modulePair(i) {
  const path = String(i) + '.ts';
  const local = I.recordId(origin, I.sourceModuleKey(path));
  return [
    hash(JSON.stringify([format, 0, local])),
    [hash(JSON.stringify(['file', path])), i % 151],
  ];
}
function example(count) {
  const dir = process.env.OUTPUT + '/catalog-' + count;
  fs.mkdirSync(dir);
  const start = performance.now();
  const db = new Blocks(dir, true),
    catalog = tree(db, 'modules');
  const input = Array.from({ length: count }, (_, i) => modulePair(i));
  db.begin();
  const root = catalog.build([...input]);
  db.commit();
  const buildMs = performance.now() - start;
  const stats = () => db.counts[catalog.name].added;
  const blocks = stats();
  const size = fs.statSync(dir + '/blocks.sqlite').size;
  const expected = [...input].sort(([a], [b]) => (a < b ? -1 : 1));
  const repeats = { cold: [], warm: [] },
    reads = { cold: [], warm: [] };
  // Cold opens a new connection and decoder. Warm repeats on the same connection.
  for (let trial = 0; trial < 10; trial++) {
    for (const pos of [0, width, Math.floor(count / 2), count - width]) {
      const after = pos ? expected[pos - 1][0] : '';
      let current;
      for (const kind of ['cold', 'warm']) {
        const prior = current?.reads ?? 0;
        const t = performance.now();
        current ??= new Blocks(dir);
        const page = [];
        for (const entry of successor(tree(current, 'modules'), root, after)) {
          page.push(entry);
          if (page.length === width + 1) break;
        }
        repeats[kind].push(performance.now() - t);
        reads[kind].push(current.reads - prior);
        assert.deepEqual(page, expected.slice(pos, pos + width + 1));
      }
      current.close();
    }
  }
  const replacement = modulePair(count);
  const offset = Math.floor(count / 2);
  const editStart = performance.now();
  db.begin();
  const removed = catalog.patch(root, input[offset][0], null);
  const changed = catalog.patch(removed, ...replacement);
  db.commit();
  const patchMs = performance.now() - editStart;
  const deltaBlocks = stats() - blocks;
  db.begin();
  const clean = [...input];
  clean[offset] = replacement;
  assert.equal(catalog.build(clean), changed);
  assert.equal(stats(), blocks + deltaBlocks);
  assert.equal(catalog.find(changed, input[offset][0]), undefined);
  assert.deepEqual(catalog.find(changed, replacement[0]), replacement[1]);
  assert.deepEqual(catalog.find(root, input[offset][0]), input[offset][1]);
  assert.equal(catalog.find(root, replacement[0]), undefined);
  db.commit();
  db.close();
  const series = (kind) => {
    const times = repeats[kind].sort((a, b) => a - b);
    return {
      n: times.length,
      ms: [0.5, 0.95, 0.99].map((p) => times[Math.ceil(times.length * p) - 1]),
      maxBlocks: Math.max(...reads[kind]),
    };
  };
  const cold = series('cold'),
    warm = series('warm');
  assert(cold.ms[1] < 150 && cold.maxBlocks <= 32 && warm.maxBlocks === 0);
  log({
    count,
    width,
    blocks,
    size,
    buildMs,
    patchMs,
    deltaBlocks,
    cold,
    warm,
    peakKiB: process.resourceUsage().maxRSS,
  });
}
for (const count of [435, 1000, 10000, 50000, 100000]) example(count);
