'use strict';
const { createHmac, timingSafeEqual } = require('node:crypto');
const { app, assert } = require('../qualification/reference/baseline/env.cjs');
const { DirectCallers } = app('@narys/projection/engine');
const { policyDigest } = app('@narys/projection/scoped-policy-pins.json');
const { budget } = require('../qualification/reference/requests.cjs');
const { version, suffix, maxSites } = require('./directory.cjs');

// The position is exclusive. No offsets, archive addresses, permissions or
// evidence are carried forward. The issuing service holds the session key.
function continuations(
  secret,
  { workspaceId, headerDigest, sessionId, snapshotId, targetId, context, limit },
) {
  assert(Buffer.isBuffer(secret) && secret.length === 32);
  const scope = JSON.stringify([
    version,
    'caller/site-asc',
    policyDigest,
    workspaceId,
    sessionId,
    headerDigest,
    snapshotId,
    targetId,
    context,
    limit,
  ]);
  const tag = (payload) => createHmac('sha256', secret).update(scope).update(payload).digest();
  return {
    issue([caller, site]) {
      const payload = Buffer.from(suffix(caller) + suffix(site), 'hex');
      return Buffer.concat([payload, tag(payload)]).toString('base64url');
    },
    open(cursor) {
      assert(typeof cursor === 'string' && /^[A-Za-z0-9_-]{128}$/.test(cursor), 'invalid cursor');
      const raw = Buffer.from(cursor, 'base64url');
      const payload = raw.subarray(0, 64);
      assert(timingSafeEqual(raw.subarray(64), tag(payload)), 'invalid cursor');
      return [0, 32].map((i) => 'urn:narys:sir:record:' + payload.toString('hex', i, i + 32));
    },
  };
}

async function fragment(reader, { snapshotId, targetId, context, limit }, after, control) {
  assert(reader.callerWindow, 'missing caller index');
  const { rows, next } = reader.callerWindow(targetId, after, limit);
  const sites = await reader.records(rows.map(([, id]) => id));
  assert.equal(sites.length, rows.length, 'missing candidate');
  for (const [i, [caller, id]] of rows.entries()) {
    const s = sites[i];
    assert(
      s.kind === 'CallSite' && s.id === id && s.callerId === caller && s.evidenceIds.length,
      'invalid candidate',
    );
  }

  // This reader is private to one complete candidate window. Never return
  // its scoped projection as the answer to an unpaged DirectCallers query.
  const scoped = {
    ...reader,
    incomingCalls(id) {
      assert.equal(id, targetId);
      return sites;
    },
  };
  const result = await DirectCallers.read(scoped, { snapshotId, targetId, context }, control);
  if (result.kind !== 'ready') return result;
  const { callers, ...target } = result.value;
  const selected = new Set(sites.map((s) => s.id));
  // An enclosing call can itself call this target. It is a path premise,
  // and belongs in the output only on the page containing its own key.
  const groups = callers.flatMap((c) => {
    const owned = c.sites.filter((s) => selected.has(s.id));
    return owned.length ? [{ ...c, sites: owned }] : [];
  });
  return { kind: 'ready', value: { target, groups, rows, next } };
}

async function page(client, secret, request, observe) {
  const { snapshotId, targetId, context, limit, cursor } = request;
  assert.match(snapshotId, /^urn:narys:sir:snapshot:[0-9a-f]{64}$/);
  suffix(targetId);
  assert.deepEqual(context, { kind: 'contextless' }, 'outside qualified context');
  assert(Number.isSafeInteger(limit) && limit >= 1 && limit <= maxSites, 'invalid limit');
  const { api, access, db } = client;
  const { workspaceId, sessionId } = access;
  const control = budget({});
  client.reset();
  const auth = client.permission(control);
  const check = async () =>
    assert(await api.authorizeExactSnapshot(access, snapshotId, auth), 'unavailable');
  await check();
  const t = await db.resolve(workspaceId, snapshotId, control);
  assert.equal(t.kind, 'ready', 'unavailable');
  const token = continuations(secret, {
    workspaceId,
    sessionId,
    headerDigest: t.value.seal.headerDigest,
    snapshotId,
    targetId,
    context,
    limit,
  });
  const after = cursor === undefined ? undefined : token.open(cursor);
  const result = await db.read(t.value, control, (reader) =>
    fragment(reader, request, after, control),
  );
  if (result.kind !== 'ready') throw Object.assign(Error(result.reason), { reason: result.reason });
  const { target, groups, rows, next } = result.value;
  const envelope = {
    version,
    target,
    groups,
    scanned: rows.length,
    hasMore: !!next,
    ...(next && { cursor: token.issue(next) }),
  };
  const payload = Buffer.byteLength(JSON.stringify(envelope));
  control.charge('bytes', payload);
  await check();
  control.charge('items', 0);
  // Only the qualification harness needs the candidate keys and counters.
  observe?.({ rows, payload, metrics: control.metrics(), stats: client.stats() });
  return envelope;
}
module.exports = { page, fragment, continuations };
