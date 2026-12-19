'use strict';
const assert = require('node:assert/strict');
const { createHmac, timingSafeEqual } = require('node:crypto');
const { I, app, hash } = require('../qualification/reference/baseline/env.cjs');
const policy = app('@narys/projection/scoped-policy-pins.json');
const profile = 'private/typed-lookup/v2';
const hex = /^[a-f0-9]{64}$/;
const digest = (value) => hash(I.serialize(JSON.parse(JSON.stringify(value)), 'preserve'));

// This key belongs to a single disposable experiment. Bind the private
// protocol separately from the canonical projection's version and policy.
function tickets(secret) {
  assert(Buffer.isBuffer(secret) && secret.length === 32);
  function tag(type, scope, raw) {
    return createHmac('sha256', secret)
      .update(JSON.stringify([profile, policy.policyDigest, type, scope, raw]))
      .digest('base64url');
  }
  function issue(type, scope, data) {
    const raw = Buffer.from(JSON.stringify(data)).toString('base64url');
    return type + '.' + raw + '.' + tag(type, scope, raw);
  }
  function read(type, scope, value) {
    assert(
      typeof value === 'string' && value.length <= (type === 'seal2' ? 8192 : 512),
      'invalid ticket',
    );
    const parts = value.split('.');
    assert(parts.length === 3 && parts[0] === type, 'wrong ticket version');
    const [, raw, sig] = parts;
    assert(/^[a-zA-Z0-9_-]+$/.test(raw) && /^[a-zA-Z0-9_-]{43}$/.test(sig), 'invalid encoding');
    assert(
      timingSafeEqual(Buffer.from(tag(type, scope, raw)), Buffer.from(sig)),
      'wrong ticket binding',
    );
    return JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  }
  return {
    seal: (body) => issue('seal2', body.identity, body),
    verify(identity, token) {
      const result = read('seal2', identity, token);
      assert.deepEqual(result.identity, identity);
      assert(hex.test(result.anchor) && hex.test(result.grant) && hex.test(result.legacy));
      return result;
    },
    bind({ identity, anchor, grant }) {
      const domain = digest([identity, anchor, grant]);
      return {
        reference: (point) => issue('r2', domain, point),
        point(token) {
          const point = read('r2', domain, token);
          assert(Array.isArray(point) && point.length === 4);
          const [lane, shard, key, id] = point;
          assert(lane === 0 || lane === 1);
          assert(hex.test(shard) && hex.test(key));
          assert(
            lane
              ? /^urn:narys:sir:association:[a-f0-9]{64}$/.test(id)
              : /^urn:narys:sir:record:[a-f0-9]{64}$/.test(id),
          );
          return point;
        },
        cursor: (scope, limit, after) => issue('c2', [domain, scope, limit], after),
        resume(token, scope, limit) {
          const key = read('c2', [domain, scope, limit], token);
          assert(hex.test(key));
          return key;
        },
        page: (scope, limit, after) =>
          digest([profile, policy.policyDigest, domain, scope, limit, after]),
      };
    },
  };
}
module.exports = { tickets, digest, profile };
