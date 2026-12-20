'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const fc = require('node:module').createRequire(resolve('apps/narys/package.json'))('fast-check');
const { Blocks } = require('../qualification/reference/blocks.cjs');
const { collector, windowOf } = require('./directory.cjs');
const rec = (n) => 'urn:narys:sir:record:' + n.toString(16).padStart(64, '0');
function exercise(run) {
  const dir = mkdtempSync(join(tmpdir(), 'direct-callers-'));
  const db = new Blocks(dir, true);
  try {
    run(db);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
const meter = { charge() {} };
test('paged candidates have identical order and membership under permutations and repeated bindings', () => {
  exercise((db) =>
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(
            fc.integer({ min: 0, max: 3 }),
            fc.integer({ min: 0, max: 5 }),
            fc.integer({ min: 0, max: 300 }),
          ),
          { maxLength: 320 },
        ),
        fc.integer({ min: 1, max: 8 }),
        (items, size) => {
          const c = collector();
          try {
            const ordered = new Set();
            for (const [t, o, s] of items) {
              const triple = [rec(t), rec(o), rec(s + o * 500)];
              c.add(...triple);
              c.add(...triple);
              ordered.add(triple.join('/'));
            }
            const { root } = c.finish(db);
            for (let t = 0; t <= 4; t++) {
              const actual = [];
              let after;
              do {
                const page = windowOf(db, root, rec(t), after, size, meter);
                assert(page.rows.length <= size);
                for (const [caller, site] of page.rows)
                  actual.push([rec(t), caller, site].join('/'));
                assert(actual.length <= ordered.size);
                after = page.next;
              } while (after);
              assert.deepEqual(
                actual,
                [...ordered].filter((k) => k.startsWith(rec(t) + '/')).sort(),
              );
            }
          } finally {
            c.close();
          }
        },
      ),
      { seed: 963712, numRuns: 80 },
    ),
  );
});
test('cold first, middle and last pages for one caller do not scan earlier sites', () => {
  exercise((db) => {
    const c = collector();
    try {
      for (let i = 50000; i; i--) c.add(rec(1), rec(2), rec(i));
      const { root } = c.finish(db);
      for (const [start, expectedReads] of [
        [0, 3],
        [24576, 3],
        [49992, 3],
        [63, 4],
        [4091, 5],
      ]) {
        db.cache.clear();
        db.weight = 0;
        const before = db.reads;
        const page = windowOf(db, root, rec(1), start ? [rec(2), rec(start)] : undefined, 8, meter);
        assert.deepEqual(
          page.rows,
          Array.from({ length: 8 }, (_, i) => [rec(2), rec(start + i + 1)]),
        );
        assert.equal(!!page.next, start !== 49992);
        assert.equal(db.reads - before, expectedReads, 'unexpected directory scan');
      }
    } finally {
      c.close();
    }
  });
});
