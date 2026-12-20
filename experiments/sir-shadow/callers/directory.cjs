'use strict';
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { resolve } = require('../qualification/reference/addresses.cjs');
const version = 'direct-caller-sites/1';
const prefix = 'urn:narys:sir:record:';
const width = 64;
const maxSites = 8;
function suffix(id) {
  assert.match(id, /^urn:narys:sir:record:[0-9a-f]{64}$/);
  return id.slice(prefix.length);
}

// A leaf stores public keys in exact projection order. Each internal key
// bounds its child inclusively. Keep one partial block per height in RAM.
function build(db, rows) {
  const buffers = [];
  let count = 0,
    bytes = 0,
    blocks = 0;
  function flush(level) {
    const data = buffers[level];
    const type = version + '/' + level;
    const before = db.counts[type]?.bytes ?? 0;
    const digest = db.put(type, data);
    bytes += db.counts[type].bytes - before;
    blocks++;
    buffers[level] = [];
    return [level ? data.at(-1)[0] : data.at(-1), digest];
  }
  function push(level, item) {
    const block = (buffers[level] ??= []);
    block.push(item);
    if (block.length === width) push(level + 1, flush(level));
  }
  for (const { k } of rows) {
    push(0, k);
    count++;
  }
  let height = 0;
  while (height < buffers.length - 1) {
    if (buffers[height].length) push(height + 1, flush(height));
    height++;
  }
  const digest = count ? flush(height)[1] : null;
  return { root: { version, count, height, digest }, metrics: { count, blocks, bytes } };
}

function collector() {
  const scratch = new DatabaseSync('');
  scratch.exec(
    'PRAGMA cache_size=-8192; PRAGMA temp_store=FILE; BEGIN; CREATE TABLE sites(k TEXT PRIMARY KEY) WITHOUT ROWID',
  );
  const insert = scratch.prepare('INSERT INTO sites VALUES(?) ON CONFLICT(k) DO NOTHING');
  function add(target, caller, site) {
    insert.run(suffix(target) + suffix(caller) + suffix(site));
  }
  return {
    add,
    // Duplicate applicable bindings form one candidate, never one proof.
    // The engine recovers every binding and support from native facts.
    observe(view, shard, encoded, site) {
      if (encoded.kind !== 'CallSite' || encoded.callerId == null) return;
      const ref = resolve(shard, encoded.targetReferenceId);
      for (const binding of encoded.applicableBindingIds) {
        const address = resolve(shard, binding);
        const b = view.find(address),
          owner = address.slice(0, 64);
        assert.equal(b.kind, 'TargetBinding');
        if (resolve(owner, b.referenceId) === ref)
          add(
            view.decode.publicId(resolve(owner, b.callableId)),
            view.decode.publicId(resolve(shard, encoded.callerId)),
            site,
          );
      }
    },
    finish(db) {
      scratch.exec('COMMIT');
      const scratchBytes = scratch
        .prepare('SELECT page_count * page_size AS n FROM pragma_page_count,pragma_page_size')
        .get().n;
      return {
        ...build(db, scratch.prepare('SELECT k FROM sites ORDER BY k').iterate()),
        scratchBytes,
      };
    },
    close() {
      scratch.close();
    },
  };
}

function windowOf(db, root, target, after, limit, control) {
  assert.equal(root.version, version);
  assert(Number.isSafeInteger(limit) && limit > 0 && limit <= maxSites);
  const { count, height, digest } = root;
  assert(Number.isSafeInteger(count) && count >= 0);
  assert(Number.isSafeInteger(height) && height >= 0 && height <= 9);
  if (!count) {
    assert.equal(digest, null);
    return { rows: [] };
  }
  const key = suffix(target);
  const start = after ? key + suffix(after[0]) + suffix(after[1]) : key;
  function* seek(level, hash) {
    const block = db.get(version + '/' + level, hash);
    assert(block.length > 0 && block.length <= width);
    control.charge('items', block.length);
    for (const entry of block) {
      if (level) {
        if (entry[0] > start) yield* seek(level - 1, entry[1]);
      } else if (entry > start) yield entry;
    }
  }
  const rows = [];
  let previous = start;
  for (const k of seek(height, digest)) {
    assert.match(k, /^[0-9a-f]{192}$/);
    assert(k > previous);
    if (!k.startsWith(key)) break;
    if (rows.length === limit) return { rows, next: rows.at(-1) };
    rows.push([prefix + k.slice(64, 128), prefix + k.slice(128)]);
    previous = k;
  }
  return { rows };
}
module.exports = { collector, windowOf, maxSites, version, suffix };
