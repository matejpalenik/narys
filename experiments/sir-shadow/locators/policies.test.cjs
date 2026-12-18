'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { budget } = require('../qualification/reference/requests.cjs');
const { stage, capacity } = require('./policies.cjs');

const shard = 'e'.repeat(64);
const id = (i) => 'urn:narys:sir:record:' + i.toString(16).padStart(64, '0');
const locate = (needle) => ({ key: shard + ':' + Number.parseInt(needle.split(':').at(-1), 16) });

test('only committed results contribute, eviction keeps the most recently issued positions', () => {
  const cache = new Map(),
    usage = { evicted: 0 };
  const ids = Array.from({ length: capacity + 2 }, (_, i) => id(i));
  const publish = stage({ value: ids }, locate, cache, usage, budget({}));
  assert.equal(usage.learned, capacity);
  assert.equal(cache.size, 0);
  publish();
  assert.equal(cache.size, capacity);
  assert(!cache.has(id(capacity)));
  stage({ value: [id(0), id(capacity), id(capacity + 1)] }, locate, cache, usage, budget({}))();
  assert.equal(cache.size, capacity);
  assert.equal(usage.evicted, 2);
  assert(!cache.has(id(1)));
  assert(!cache.has(id(2)));
  assert.deepEqual(cache.get(id(0)), [shard, 0]);
  assert.deepEqual(cache.get(id(capacity + 1)), [shard, capacity + 1]);
});

test('only issued direct positions can be learned and item exhaustion stops optional caching', () => {
  const cache = new Map(),
    usage = { evicted: 0 };
  const answer = {
    value: { recordId: id(5), other: id(10), untrusted: 'other', extras: [id(11)] },
  };
  const select = (value) => (value === id(5) ? locate(value) : undefined);
  for (const items of [0, 1, 2]) {
    const b = budget({ limits: { items } });
    stage(answer, select, cache, usage, b)();
    assert(b.metrics().items <= items);
    assert.equal(cache.size, 0);
  }
  stage(answer, select, cache, usage, budget({}))();
  assert.deepEqual([...cache.keys()], [id(5)]);
  assert.throws(
    () => stage(answer, () => ({ key: 'invalid' }), cache, usage, budget({})),
    /bad locator/,
  );
});
