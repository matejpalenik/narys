'use strict';
const { app, assert } = require('../qualification/reference/baseline/env.cjs');
const { split } = require('../qualification/reference/reader.cjs');
const { boundaryKinds } = app('@narys/projection/structural-projection-read');
const { build, lookup } = require('../replica/directory.cjs');
const { ranges, translate } = require('./positions.cjs');

const catalogKinds = new Set([...boundaryKinds, 'SourceModule']);
const capacity = 128;
function metrics() {
  return { sql: 0, rows: 0, sqlBytes: 0, hits: 0, lookups: 0, learned: 0, evicted: 0 };
}
function missing(usage, association, id) {
  usage.missingId = id;
  usage.miss = association ? 'association' : 'record';
  throw Error('unlocated public reference');
}

// Track only IDs in a previously matched result. The private position never
// enters the wire response or cursor. Readers check the whole ID on reuse.
function stage(answer, locate, cache, usage, control) {
  const updates = new Map();
  const pending = [answer.value];
  while (pending.length && updates.size < capacity && control.remaining('items') > 0) {
    control.charge('items', 1);
    const v = pending.pop();
    if (typeof v === 'string' && v.startsWith('urn:narys:sir:record:')) {
      const hint = locate(v);
      if (hint) updates.set(v, split(hint.key));
    } else if (v && typeof v === 'object') {
      if (Array.isArray(v) && v.length + pending.length > control.remaining('items')) break;
      const values = Array.isArray(v) ? v : Object.values(v);
      if (values.length + pending.length > control.remaining('items')) break;
      for (let i = values.length - 1; i >= 0; i--) pending.push(values[i]);
    }
  }
  usage.learned = updates.size;
  return () => {
    for (const [id, p] of updates) {
      cache.delete(id);
      cache.set(id, p);
      if (cache.size > capacity) {
        cache.delete(cache.keys().next().value);
        usage.evicted++;
      }
    }
  };
}

function catalog() {
  // Separate cache even for two trial objects with identical snapshot IDs.
  const sessions = new WeakMap();
  return {
    build(db, entries) {
      let count = 0;
      function* selected() {
        for (const entry of entries) {
          count++;
          if (entry.lane === 0 && catalogKinds.has(entry.kind)) yield entry;
        }
      }
      const built = build(db, selected());
      return { ...built, count, root: { format: 'catalog-only/v1', directory: built.root } };
    },
    clear(identity) {
      sessions.delete(identity);
    },
    open(db, root, control, identity, { query, hints }) {
      assert.equal(root.format, 'catalog-only/v1');
      assert.equal(identity.snapshotId, query.snapshotId);
      if (!sessions.has(identity)) sessions.set(identity, new Map());
      const cache = sessions.get(identity),
        usage = metrics();
      const index = lookup(db, root.directory, control);
      return {
        usage,
        orderedRecords: index.orderedRecords,
        stage: hints ? (answer, locate) => stage(answer, locate, cache, usage, control) : undefined,
        *positions(association, id) {
          usage.lookups++;
          if (association) missing(usage, true, id);
          if (hints && cache.has(id)) {
            control.charge('items', 1);
            usage.hits++;
            yield cache.get(id);
            throw Error('cached position did not reconstruct its public ID');
          }
          yield* index.positions(false, id);
          // direct.lookup stops this iterator on a full match. An exhaustive
          // catalog miss cannot establish absence from the admitted snapshot.
          missing(usage, false, id);
        },
      };
    },
  };
}

function shared(primary) {
  return {
    build: (db, entries) => ranges(db, entries, primary.takePositions()),
    open(db, root, control, identity, { query }) {
      assert.equal(query.snapshotId, identity.snapshotId);
      const usage = metrics(),
        source = primary.bind(identity, control, usage);
      const available = new Map();
      function remember({ id, position }) {
        assert.match(position, /^(0|[1-9]\d*)$/);
        const value = Number(position);
        if (available.has(id)) assert.equal(available.get(id), value);
        available.set(id, value);
        return id;
      }
      return {
        usage,
        async prime() {
          const keys = new Set([
            query.scope?.anchorId,
            query.targetId,
            ...(query.ids ?? []),
            ...(query.subjectIds ?? []),
          ]);
          keys.delete(undefined);
          for (const row of await source.points([...keys])) {
            assert(keys.delete(row.id));
            remember(row);
          }
        },
        async orderedRecords(page) {
          const rows = await source.page(page);
          return rows.map(remember);
        },
        *positions(association, id) {
          usage.lookups++;
          if (association || !available.has(id)) missing(usage, association, id);
          yield translate(db, root, available.get(id), control);
          // The direct reader stops at an exact reconstructed identity.
          throw Error('primary position did not reconstruct its public ID');
        },
      };
    },
  };
}
module.exports = { catalog, shared, stage, capacity };
