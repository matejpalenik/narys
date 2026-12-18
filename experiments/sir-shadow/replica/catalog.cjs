'use strict';
const { assert, fs, hash, log } = require('../qualification/reference/baseline/env.cjs');
const { Blocks } = require('../qualification/reference/blocks.cjs');
const { budget } = require('../qualification/reference/requests.cjs');
const { build, lookup } = require('./directory.cjs');

const modules = 100_000,
  systems = 1_029,
  limit = 12;
const directory = fs.mkdtempSync(process.env.S + '/catalog-');
const moduleIds = [],
  allIds = [];
function* input() {
  for (let i = 0; i < modules + systems; i++) {
    const id = 'urn:narys:sir:record:' + hash('catalog/' + i);
    const kind = i < modules ? 'SourceModule' : 'System';
    allIds.push(id);
    if (i < modules) moduleIds.push(id);
    yield { id, lane: 0, kind, shard: hash('group/' + Math.floor(i / 512)), slot: i % 512 };
  }
}
function create() {
  const db = new Blocks(directory, true);
  try {
    db.begin();
    const { root } = build(db, input());
    const digest = db.put('test-catalog', root);
    db.commit();
    return digest;
  } finally {
    db.close();
  }
}
const digest = create();
allIds.sort();
moduleIds.sort();

let pages = 0,
  maxReads = 0,
  probes = 0;
function verify(db, expected, kinds, offset) {
  const before = db.reads;
  const values = lookup(db, db.get('test-catalog', digest), budget({})).orderedRecords({
    kinds,
    after: expected[offset - 1],
    limit,
  });
  assert.deepEqual(values, expected.slice(offset, offset + limit));
  maxReads = Math.max(maxReads, db.reads - before);
}
for (const [expected, kinds] of [
  [moduleIds, ['SourceModule']],
  [allIds, ['SourceModule', 'Application', 'System', 'SourceModule']],
  [[], ['Component']],
]) {
  const db = new Blocks(directory);
  try {
    for (let i = 0; i < expected.length; i += limit) {
      verify(db, expected, kinds, i);
      pages++;
    }
  } finally {
    db.close();
  }
  for (const offset of new Set([
    0,
    510,
    512,
    Math.floor(expected.length / 2),
    expected.length - 1,
    expected.length,
  ])) {
    if (offset < 0 || offset > expected.length) continue;
    const reopened = new Blocks(directory);
    try {
      verify(reopened, expected, kinds, offset);
      probes++;
    } finally {
      reopened.close();
    }
  }
}
assert(maxReads < 32);
log({ modules, systems, pages, probes, maxReads });
