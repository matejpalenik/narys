'use strict';
// A test consumer. Only this process reassembles pages for comparison.
// It gets one workspace credential and public query coordinates.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { randomBytes, hash } = require('node:crypto');
const { application } = require('../independent/application.cjs');
const { config } = require('../independent/database.cjs');
const { digest } = require('../independent/journey.cjs');
const { budget } = require('../qualification/reference/requests.cjs');
const { page } = require('./page.cjs');
const { maxSites } = require('./directory.cjs');

async function citations(client, snapshotId, ids) {
  const checks = [];
  const { db, access, api } = client;
  for (let i = 0; i < ids.length; i += maxSites) {
    const chunk = ids.slice(i, i + maxSites);
    const c = budget({}),
      auth = client.permission(c);
    assert(await api.authorizeExactSnapshot(access, snapshotId, auth));
    const t = await db.resolve(access.workspaceId, snapshotId, c);
    assert.equal(t.kind, 'ready');
    const result = await db.read(t.value, c, async (r) => ({
      kind: 'ready',
      value: await r.records(chunk),
    }));
    assert.equal(result.kind, 'ready', result.reason);
    const spans = new Map(result.value.map((s) => [s.id, s]));
    for (const id of chunk) {
      const span = spans.get(id);
      assert.equal(span?.kind, 'SourceSpan');
      const origin = t.value.origins.find((o) => o.id === span.revisionId);
      assert(origin);
      const got = await db.retainedExcerpt(
        t.value,
        {
          ...span,
          origin: 'primary',
          repositoryIdentifier: origin.repositoryIdentifier,
          revisionIdentifier: origin.revisionIdentifier,
        },
        c,
      );
      assert.equal(got.kind, 'ready', got.reason);
      assert.deepEqual(got.value.span, span);
      const bytes = got.value.bytes;
      assert.equal(bytes.length, span.endByteExclusive - span.startByte);
      c.charge('bytes', bytes.length);
      checks.push([digest(span), hash('sha256', bytes)]);
    }
    assert(await api.authorizeExactSnapshot(access, snapshotId, auth));
  }
  return checks;
}

function append(callers, groups) {
  for (const { sites, ...meta } of groups) {
    assert(sites.length);
    let last = callers.at(-1);
    if (last?.id === meta.id) {
      const { sites: prior, ...other } = last;
      assert.deepEqual(meta, other);
      assert(prior.length);
    } else {
      assert(!last || last.id < meta.id);
      last = { ...meta, sites: [] };
      callers.push(last);
    }
    for (const s of sites) {
      assert(!last.sites.length || last.sites.at(-1).id < s.id, 'duplicate or unordered call site');
      assert(s.evidenceIds.length && s.contributions.length);
      last.sites.push(s);
    }
  }
}

async function replay(dir, id, queries) {
  const start = performance.now();
  const space = 'w' + id;
  const client = await application(
    config(dir, space),
    fs.readFileSync(path.join(dir, 'verify.pem')),
    space,
    randomBytes(32).toString('hex'),
  );
  const key = randomBytes(32);
  const setupMs = performance.now() - start;
  let previous;
  try {
    for (const { n, snapshotId, targetId } of queries) {
      const q = { snapshotId, targetId, limit: maxSites, context: { kind: 'contextless' } };
      const pages = [],
        callers = [],
        rows = [],
        proofs = [];
      let target,
        cursor,
        first,
        stale = 0,
        proofMs = 0;
      if (previous) {
        await assert.rejects(page(client, key, { ...q, cursor: previous }), /invalid cursor/);
        stale++;
      }
      do {
        const at = performance.now();
        const p = await page(
          client,
          key,
          { ...q, cursor },
          ({ rows: keys, metrics, stats, payload }) => {
            for (const row of keys) {
              assert(!rows.length || rows.at(-1).join('/') < row.join('/'), 'non-increasing scan');
              rows.push(row);
            }
            pages.push({
              ...metrics,
              blocks: stats.blocks,
              decoded: stats.decodedBytes,
              payload,
              ms: performance.now() - at,
            });
          },
        );
        if (process.env.NARYS_SHADOW_BATCH)
          pages.at(-1).answer = digest({ ...p, cursor: !!p.cursor });
        assert.equal(p.hasMore, !!p.cursor);
        assert(p.scanned <= q.limit && (!p.hasMore || p.scanned === q.limit));
        target ??= p.target;
        assert.deepEqual(target, p.target);
        append(callers, p.groups);
        const ids = p.groups.flatMap((g) => g.sites.flatMap((s) => s.evidenceIds));
        const verify = performance.now();
        proofs.push(...(await citations(client, snapshotId, ids)));
        proofMs += performance.now() - verify;
        cursor = p.cursor;
        first ??= cursor;
      } while (cursor);
      previous = first;
      const response = digest({ kind: 'ready', value: { ...target, callers } });
      console.log(
        JSON.stringify({
          id,
          n,
          snapshotId,
          targetId,
          setupMs: n === 0 ? setupMs : 0,
          stale,
          pages,
          proofMs,
          response,
          candidates: rows.length,
          order: digest(rows),
          callers: callers.length,
          sites: callers.reduce((sum, c) => sum + c.sites.length, 0),
          evidence: proofs.length,
          citations: digest(proofs),
        }),
      );
    }
    for (const file of [
      './control.cjs',
      '../replica/oracle.cjs',
      '../qualification/reference/git-input.cjs',
      '../independent/bundle.cjs',
    ])
      assert(!require.cache[require.resolve(file)], 'unexpected reader import');
  } finally {
    await client.close();
  }
}
module.exports = { append };
if (require.main === module)
  replay(process.argv[2], Number(process.argv[3]), JSON.parse(fs.readFileSync(0, 'utf8'))).catch(
    (e) => {
      console.error(
        e.message.slice(0, 160),
        e.stack
          .split('\n')
          .filter((l) => l.trim().startsWith('at '))
          .slice(0, 4),
      );
      process.exitCode = 1;
    },
  );
