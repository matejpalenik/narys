'use strict';
const assert = require('node:assert/strict');
const { hash } = require('node:crypto');
const { Blocks } = require('../qualification/reference/blocks.cjs');
const empty = Buffer.alloc(0);

// The private ledger stores only addresses derived by this replay. The
// underlying immutable batch is a dictionary of untrusted preimages. The
// verifier owns revisions, root bindings, hit decisions and traversal.
class ProofBlocks extends Blocks {
  confirmed = 0;
  constructor(dir, write, source) {
    assert(write && source instanceof Blocks && source.dir !== dir);
    super(dir, true);
    this.source = source;
  }
  put(type, value) {
    const raw = Buffer.from(JSON.stringify(['sir-shadow/compact/2/' + type, value]));
    if (raw.length > 32 * 1024 * 1024) throw Error('oversize block');
    const key = hash('sha256', raw, 'buffer');
    const digest = key.toString('hex');
    const c = (this.counts[type] ??= { checked: 0, added: 0, bytes: 0, plain: 0 });
    c.checked++;
    if (this.insert.run(key, empty).changes) {
      // Check even terminal pages that no later traversal requests.
      // Throwing aborts the transaction and poisons this generation.
      this.source.get(type, digest);
      this.confirmed++;
      c.added++;
      c.bytes += key.length;
      c.plain += raw.length;
    }
    return digest;
  }
  get(type, digest) {
    if (!this.cache.has(digest)) {
      assert.match(digest, /^[0-9a-f]{64}$/);
      this.reads++;
      assert(this.lookup.get(Buffer.from(digest, 'hex')), 'unearned replay key');
      // Bounded positive membership cache. No values or negative lookups.
      if (this.cache.size === 2048) this.cache.delete(this.cache.keys().next().value);
      this.cache.set(digest, true);
    }
    return this.source.get(type, digest);
  }
}
module.exports = { ProofBlocks };
