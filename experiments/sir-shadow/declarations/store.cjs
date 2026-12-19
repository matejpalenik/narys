'use strict';
const { assert, hash } = require('../qualification/reference/baseline/env.cjs');
const { Blocks, width } = require('../qualification/reference/blocks.cjs');
const { decoder } = require('../qualification/reference/addresses.cjs');
const { adapt } = require('../receipts/adapter.cjs');

const { body } = adapt('../graph-delta/partition.cjs', [
  ['module.exports = { partitions, qualified, describe };', 'module.exports = { body };'],
]);
const lanes = ['declaration', 'body', 'span', 'binding'];
function lane(r) {
  // Gaps and bindings can belong to either graph. Spans are shared.
  if (r.kind === 'SourceSpan') return 2;
  if (r.kind === 'TargetBinding' || r.kind === 'AnalysisGap') return 3;
  return body.has(r.kind) ? 1 : 0;
}
const tag = 'sir-shadow/declarations/1';
function logical(rows) {
  const bytes = Buffer.from(JSON.stringify(['sir-shadow/compact/2/members', rows]));
  assert(bytes.length <= 32 * 1024 * 1024, 'oversize block');
  return hash(bytes);
}
function directory(mask, keys) {
  return Buffer.from(JSON.stringify([tag, mask, keys]));
}

// Store a routing directory in place of each mixed leaf. Its logical
// address is the old typed digest, verified on assembly. No mixed payload
// is stored. The replay and writer count logical additions exactly once.
class Split extends Blocks {
  stripes = {};
  directories = new Map();
  put(type, rows) {
    if (type !== 'members') return super.put(type, rows);
    assert(rows.length > 0 && rows.length <= width);
    const digest = logical(rows),
      key = Buffer.from(digest, 'hex');
    const stats = (this.counts.members ??= { checked: 0, added: 0, bytes: 0 });
    stats.checked++;
    if (this.lookup.get(key)) {
      this.get(type, digest);
      return digest;
    }
    const mask = rows.map(lane).join('');
    const sink = Object.create(this);
    sink.counts = this.stripes;
    const keys = lanes.map((role, n) => {
      const part = rows.filter((_, i) => +mask[i] === n);
      if (!part.length) return null;
      const before = this.stripes[role]?.bytes ?? 0;
      const id = Blocks.prototype.put.call(sink, role, part);
      stats.bytes += this.stripes[role].bytes - before;
      return id;
    });
    const data = directory(mask, keys);
    assert.equal(this.insert.run(key, data).changes, 1);
    stats.added++;
    stats.bytes += data.length + 32;
    return digest;
  }
  route(digest) {
    const hit = this.directories.get(digest);
    if (hit) return hit;
    assert.match(digest, /^[0-9a-f]{64}$/);
    const row = this.lookup.get(Buffer.from(digest, 'hex'));
    assert(row, 'missing members');
    assert(row.v.length <= 512, 'oversize member directory');
    this.reads++;
    this.byteReads += row.v.length;
    this.decoded += row.v.length;
    const [format, mask, keys] = JSON.parse(Buffer.from(row.v).toString());
    assert.equal(format, tag);
    assert(typeof mask === 'string' && mask.length <= width && /^[0-3]+$/.test(mask));
    assert(Array.isArray(keys) && keys.length === lanes.length);
    assert(directory(mask, keys).equals(row.v), 'ambiguous member directory');
    const counts = lanes.map(() => 0);
    const ranks = Array.from(mask, (n) => counts[n]++);
    for (const [j, key] of keys.entries()) {
      if (counts[j]) assert.match(key, /^[0-9a-f]{64}$/);
      else assert.equal(key, null);
    }
    const page = { mask, keys, ranks, counts };
    if (this.directories.size >= 256) this.directories.delete(this.directories.keys().next().value);
    this.directories.set(digest, page);
    return page;
  }
  get(type, digest) {
    if (type !== 'members') return super.get(type, digest);
    const page = this.route(digest);
    // Keep only the last complete page across sequential at() calls.
    if (this.last?.page === page) return this.last.rows;
    const { mask, keys, counts, ranks } = page;
    const parts = keys.map((key, n) => {
      if (!key) return;
      const part = super.get(lanes[n], key);
      assert.equal(part.length, counts[n], 'wrong stripe length');
      return part;
    });
    const rows = ranks.map((rank, i) => {
      const n = +mask[i],
        r = parts[n][rank];
      assert.equal(lane(r), n, 'misplaced member');
      return r;
    });
    assert.equal(logical(rows), digest, 'wrong member assembly');
    this.last = { page, rows };
    return rows;
  }
}

// A point read is internal to the checked delta. The independent replay
// reads every new logical page in full before any point read is possible.
// Old pages are bound to the same stamped, read-only session.
function slot(db, [n, h, digest], i) {
  assert(Number.isSafeInteger(i) && i >= 0 && i < n, 'absent slot');
  while (h > 0) {
    digest = db.get('members/index', digest)[Math.floor(i / width ** h) % width];
    h--;
  }
  const pos = i % width;
  const { mask, keys, counts, ranks } = db.route(digest);
  assert.equal(mask.length, Math.min(width, n - i + pos));
  const k = +mask[pos];
  const rows = db.get(lanes[k], keys[k]);
  assert.equal(rows.length, counts[k]);
  const r = rows[ranks[pos]];
  assert.equal(lane(r), k);
  return r;
}
const { open, split } = adapt(
  '../qualification/reference/reader.cjs',
  [['const { Blocks, all, at, scan }', 'const { all, at, scan }']],
  { Blocks: Split },
);
function selected(view) {
  const find = (k) => {
    const [s, i] = split(k);
    return slot(view.db, view.file(s).members, i);
  };
  return { ...view, find, decode: decoder(view.origin, find, { maxMemo: 32768 }) };
}
module.exports = { Split, lanes, open, slot, selected };
