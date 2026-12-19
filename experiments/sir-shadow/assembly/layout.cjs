'use strict';
const { I, hash, assert } = require('../qualification/reference/baseline/env.cjs');
const { key } = require('./scratch.cjs');
const { createHash } = require('node:crypto');
const lanes = ['members', 'relations', 'assessments'];
const groups = () => ({ members: [], relations: [], assessments: [] });

// Duplicates are local to the same owner. Repeated file chunks keep the
// position of the first matching row. Competing spellings fail closed.
function* distinct(scratch, p, lane, counts, digest) {
  const seen = new Map();
  for (const id of p.runs[lane]) {
    const before = seen.size;
    for (const row of scratch.read(id)) {
      const k = lane === 'assessments' ? I.tuple([row.subjectId, row.analysis]) : row.id;
      const sig = hash(JSON.stringify(row));
      if (seen.has(k)) {
        assert.equal(seen.get(k), sig, 'conflicting rows');
        continue;
      }
      seen.set(k, sig);
      digest?.update(sig);
      yield row;
    }
    counts?.push(seen.size - before);
  }
}
function layout(scratch, pages, previous, stats) {
  const files = [],
    dirty = new Set(),
    lookup = new Map();
  for (const { file, lane, id } of pages) {
    const p = (files[file.f] ??= { ...file, runs: groups(), ranks: groups() });
    p.runs[lane].push(id);
  }
  for (const p of files)
    if (p) {
      lookup.set(p.s, p);
      p.signature = hash(JSON.stringify(p.runs));
      const prior = previous[p.f];
      if (prior?.signature === p.signature) {
        p.sizes = prior.sizes;
        p.n = prior.n;
        p.content = prior.content;
        continue;
      }
      // A changed caller can emit an additional copy of evidence elsewhere.
      // Recount the ordered unique rows before invalidating that file.
      stats.recounted++;
      p.sizes = groups();
      const digest = createHash('sha256');
      p.n = 0;
      for (const lane of lanes) {
        digest.update(lane);
        for (const row of distinct(scratch, p, lane, p.sizes[lane], digest)) {
          if (lane === 'members') {
            if (!previous.length) scratch.register.run(key(row.id), p.f, p.n);
            p.n++;
          }
        }
      }
      assert(p.n, 'empty owner');
      p.content = digest.digest('hex');
      if (prior?.content !== p.content) dirty.add(p.f);
    }
  for (const old of previous)
    if (old && (dirty.has(old.f) || !files[old.f])) {
      scratch.remove.run(old.f);
      if (!files[old.f]) stats.removed++;
    }
  // All current slots must exist before resolving cross-file references.
  for (const f of dirty) {
    const p = files[f];
    if (!previous.length) continue;
    let slot = 0;
    for (const r of distinct(scratch, p, 'members')) scratch.register.run(key(r.id), f, slot++);
    assert.equal(p.n, slot);
  }
  stats.dirty = dirty.size;
  stats.files = lookup.size;
  const order = groups();
  const totals = { members: 0, relations: 0, assessments: 0 };
  for (const {
    file: { f },
    lane,
  } of pages) {
    const p = files[f],
      ranks = p.ranks[lane],
      last = ranks.at(-1),
      start = last?.end ?? 0;
    const size = p.sizes[lane][ranks.length];
    assert(Number.isSafeInteger(size));
    ranks.push({ begin: totals[lane], start, end: start + size });
    if (!size) continue;
    const prior = order[lane].at(-1);
    if (prior?.[0] === p.s) prior[1] += size;
    else order[lane].push([p.s, size]);
    totals[lane] += size;
  }
  Object.assign(stats, totals);
  const recent = new Map();
  function find(id) {
    if (recent.has(id)) return recent.get(id);
    const r = scratch.loc.get(key(id));
    assert(r && files[r.f] && r.i < files[r.f].n, 'unresolved reference');
    const position = { f: r.f, s: files[r.f].s, i: r.i, n: r.i };
    if (recent.size >= 16384) recent.clear();
    recent.set(id, position);
    return position;
  }
  // First establish the complete set of files with changed local rows or
  // moved references. No dependency may rely on file visitation order.
  for (const p of files)
    if (p && !dirty.has(p.f)) {
      for (const [id, prior] of previous[p.f].dependencies) {
        const next = find(id);
        if (next.f !== prior.f || next.i !== prior.i) {
          dirty.add(p.f);
          break;
        }
      }
    }
  // Association supports copy the evidence slots of their endpoints. A
  // target may itself have been rebound to an evidence slot in a third file.
  // Only member data is read here. Supports never refer to other supports.
  const changedMembers = new Set(dirty);
  for (const p of files)
    if (p && !dirty.has(p.f)) {
      const old = previous[p.f];
      for (const dependency of old.dependencies.values()) {
        if (dependency.support && changedMembers.has(dependency.f)) {
          dirty.add(p.f);
          break;
        }
      }
      if (!dirty.has(p.f)) {
        p.dependencies = old.dependencies;
        p.vectors = old.vectors;
        p.contributions = old.contributions;
        p.citations = old.citations;
      }
    }
  return { files, dirty, find, order, lookup };
}

// A member slot never changes because an unrelated earlier file grew.
// Sort incoming contributions by this revision's logical order at the join.
function ordinal(p, i, lane = 'members') {
  const ranks = p.ranks[lane];
  let lo = 0,
    hi = ranks.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (ranks[mid].end <= i) lo = mid + 1;
    else hi = mid;
  }
  const r = ranks[lo];
  assert(r && i >= r.start && i < r.end);
  return r.begin + i - r.start;
}
module.exports = { distinct, layout, ordinal };
