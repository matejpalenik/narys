'use strict';
const assert = require('node:assert/strict');
const { width, ordered } = require('./batches.cjs');
const { lookup } = require('../replica/directory.cjs');
const { Tree } = require('../qualification/reference/baseline/store.cjs');
const { resolve } = require('../qualification/reference/addresses.cjs');
const { split } = require('../qualification/reference/reader.cjs');
const { salt } = require('../qualification/reference/directory.cjs');
const { at } = require('../qualification/reference/blocks.cjs');
const { pageKey, width: slots } = require('../qualification/reference/stable-keys.cjs');

// The only speculative state is an address. Probes cannot supply a semantic
// result. The ordinary reader still resolves collisions, decodes and proves
// every answer against the signed roots, with its normal resource limits.
class Need {
  constructor(lane, type, key) {
    Object.assign(this, { lane, type, key });
  }
}
function lane(db, aux) {
  return {
    db,
    aux,
    get(type, key) {
      const hit = db.cache.get(key);
      if (!hit) throw new Need(this, type, key);
      assert.equal(hit.type, type);
      return hit.value;
    },
  };
}

function session(port, pin, control) {
  const lanes = [];
  const stats = { batches: 0, bulkKeys: 0, maxWidth: 0, attempts: 0 };
  function refill(store, entries) {
    const { db, aux } = store;
    if (entries.length === 1) {
      const [key, type] = entries[0];
      db.get(type, key);
      return;
    }
    const keys = entries.map(([key]) => key);
    const limit = control.remaining('bytes');
    control.charge('statements', 1);
    control.charge('rows', keys.length);
    stats.batches++;
    stats.bulkKeys += keys.length;
    stats.maxWidth = Math.max(stats.maxWidth, keys.length);
    const rows = port.many(pin, aux, keys, limit);
    const values = ordered(keys, rows, limit);
    control.charge(
      'bytes',
      values.reduce((sum, v) => sum + 32 + v.byteLength, 0),
    );
    // Decode even when the next operation will evict a block. Never leave
    // raw or unverified rows available to subsequent requests.
    const original = db.lookup.get;
    try {
      for (const [i, [key, type]] of entries.entries()) {
        db.lookup.get = (k) => {
          assert.equal(k.toString('hex'), key);
          return { v: values[i] };
        };
        db.get(type, key);
      }
    } finally {
      db.lookup.get = original;
    }
  }

  // Each retry is a pure address lookup over the verified block caches.
  // Bound extra work even for adversarial graphs or cache churn. The
  // canonical demand reader is responsible for all remaining dependencies.
  function discover(jobs) {
    for (let depth = 0; jobs.length && depth < 16; depth++) {
      const misses = new Map(),
        retry = [];
      for (const job of jobs) {
        if (stats.attempts >= 4096 || control.remaining('items') < 256) return;
        stats.attempts++;
        control.charge('items', 1);
        try {
          job();
        } catch (e) {
          if (!(e instanceof Need)) throw e;
          if (!misses.has(e.lane)) misses.set(e.lane, new Map());
          const todo = misses.get(e.lane);
          if (todo.has(e.key)) assert.equal(todo.get(e.key), e.type);
          todo.set(e.key, e.type);
          retry.push(job);
        }
      }
      for (const [store, missing] of misses) {
        const entries = Array.from(missing);
        for (let i = 0; i < entries.length; i += width) refill(store, entries.slice(i, i + width));
      }
      jobs = retry;
    }
  }
  function wrap(reader, locator) {
    const [aux, native, routes] = lanes;
    const points = lookup(aux, pin.cache, control);
    const files = new Tree(native, 'files'),
      pages = new Tree(routes, 'stable-pages');
    function prepare(ids, kind) {
      if (!Array.isArray(ids) || ids.length < 2 || stats.attempts >= 4096) return;
      const assoc = kind === 'relations';
      const jobs = [];
      for (const id of new Set(ids.slice(0, 128))) {
        if (
          typeof id !== 'string' ||
          !(
            assoc
              ? /^urn:narys:sir:association:[0-9a-f]{64}$/
              : /^urn:narys:sir:record:[0-9a-f]{64}$/
          ).test(id)
        )
          continue;
        const hint = !assoc && locator(id);
        let pos = hint ? split(hint.key) : undefined;
        jobs.push(() => {
          pos ??= points.positions(assoc, id).next().value;
          if (!pos) return;
          const [s, i] = pos;
          if (kind === 'post') {
            const index = routes.get(salt, pin.indexRoot);
            const page = pages.find(index.pages, pageKey(s, Math.floor(i / slots)));
            if (page) routes.get('post', page);
            return;
          }
          const m = native.get('manifest', pin.root);
          const file = native.get('file', files.find(m.files, s));
          if (kind === 'facts') {
            at(native, 'members', file.members, i);
            at(native, 'edges', file.edges, i);
          } else at(native, kind, file[kind], i);
        });
      }
      if (jobs.length >= 2) discover(jobs);
    }
    const result = { ...reader };
    for (const [kind, names] of [
      ['members', ['records']],
      ['edges', ['callableRoots', 'callSites', 'guardOwners', 'executableChildren', 'transitions']],
      [
        'post',
        [
          'roles',
          'moduleReferences',
          'moduleResolutions',
          'componentUses',
          'authHandoffs',
          'workflowEntries',
          'outboundRequests',
          'receiverAssessments',
          'coverage',
        ],
      ],
    ]) {
      for (const name of names)
        result[name] = (ids) => {
          prepare(ids, kind);
          return reader[name](ids);
        };
    }
    result.sqlWriteRecords = (k, ids) => {
      prepare(ids, 'post');
      return reader.sqlWriteRecords(k, ids);
    };
    result.associations = (q) => {
      if (q.kinds.length && q.oppositeIds?.length !== 0) prepare(q.endpointIds, 'post');
      return reader.associations(q);
    };
    result.provenance = (q) => {
      prepare(q.subjectIds, 'facts');
      prepare(q.associationIds, 'relations');
      return reader.provenance(q);
    };
    return result;
  }
  return {
    stats,
    wrap,
    // At this point the direct reader has selected the exact encoded record.
    // Read only the slot pages needed by its own evidence references.
    evidence(key, refs) {
      if (!Array.isArray(refs) || refs.length < 2 || stats.attempts >= 4096) return;
      const [s] = split(key),
        native = lanes[1];
      const files = new Tree(native, 'files');
      const targets = new Set(refs.slice(0, 128).map((ref) => resolve(s, ref)));
      if (targets.size < 2) return;
      discover(
        Array.from(targets, (ref) => () => {
          const [shard, i] = split(ref);
          const m = native.get('manifest', pin.root);
          const file = native.get('file', files.find(m.files, shard));
          at(native, 'members', file.members, i);
        }),
      );
    },
    attach(db, aux) {
      lanes.push(lane(db, aux));
    },
    prime(db) {
      const native = lanes.find((x) => x.db === db);
      refill(native, [
        [pin.root, 'manifest'],
        [pin.indexRoot, salt],
      ]);
    },
  };
}
module.exports = { session };
