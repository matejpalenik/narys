'use strict';
const { isDeepStrictEqual: same } = require('node:util');
const { hash } = require('node:crypto');
const { channel } = require('./bridge.cjs');
const { connect, decode } = require('./database.cjs');
const { read } = require('./reader.cjs');
const { app } = require('../qualification/reference/baseline/env.cjs');
const { StructureReadError } = app('@narys/projection/structural-projection-read');
const ready = (value) => ({ kind: 'ready', value });
const failed = (reason = 'unavailable') => ({ kind: 'failed', reason });
function target(p, body) {
  const snapshot = {
    snapshotId: p.snapshot,
    sourceRevisionId: p.origin.id,
    schemaVersion: p.version,
  };
  // Shadow-local seal. Never claim a production verifier version.
  return {
    snapshot,
    origins: [p.origin],
    seal: {
      ...snapshot,
      workspaceId: p.space,
      snapshotKey: String(p.n + 1),
      payloadVersion: String(p.n + 1),
      headerDigest: hash('sha256', body),
      verifierVersion: 'compact-shadow-1',
    },
  };
}
async function store(settings, key, stats = () => {}) {
  const db = await connect(settings);
  let counters;
  function measure(name, n) {
    if (counters) counters[name] += n;
  }
  const port = channel(settings, measure);
  async function select(sql, args, c) {
    c?.charge('statements', 1);
    measure('sql', 1);
    const { rows } = await db.query(sql, args);
    if (counters) {
      measure('rows', rows.length);
      for (const row of rows) measure('bytes', Buffer.byteLength(JSON.stringify(row)));
    }
    c?.charge('rows', rows.length);
    for (const r of rows) c?.charge('bytes', Buffer.byteLength(JSON.stringify(r)));
    return rows;
  }
  async function pin(space, snapshot, c) {
    const [row] = await select(
      'select p.* from compact.pin p join compact.head h using(space) where p.space=$1 and p.snapshot=$2 and p.n<=h.n',
      [space, snapshot],
      c,
    );
    if (!row) return;
    const p = decode(key, row);
    return { p, t: target(p, row.body) };
  }
  async function checked(t, c) {
    const saved = await pin(t.seal.workspaceId, t.seal.snapshotId, c);
    if (saved && same(saved.t, t)) return saved.p;
  }
  async function invoke(t, c, fn) {
    let h;
    try {
      const p = await checked(t, c);
      if (!p) return failed();
      h = read(port, p, c);
      const result = await fn(h);
      if (!(await checked(t, c))) return failed();
      return result;
    } catch (e) {
      if (e instanceof StructureReadError) return failed(e.reason);
      throw e;
    } finally {
      if (h) {
        stats(h.stats());
        h.close();
      }
    }
  }
  async function issuedRequest(space, snapshot, id, c) {
    if (!(await pin(space, snapshot, c))) return failed();
    const [r] = await select(
      'select request from compact.scene where space=$1 and snapshot=$2 and scene=$3',
      [space, snapshot, id],
      c,
    );
    return r ? ready(JSON.parse(r.request)) : failed();
  }
  return {
    measure() {
      counters = { sql: 0, sets: 0, rows: 0, bytes: 0 };
    },
    observed: () => counters && { ...counters },
    ...(process.env.NARYS_SHADOW_NETWORK === '1' && {
      async calibrate() {
        const start = performance.now();
        await db.query('select 1');
        return performance.now() - start;
      },
    }),
    async close() {
      await port.close();
      await db.end();
    },
    async allowed(space, c) {
      return (
        (await select('select space from compact.permit where space=$1', [space], c)).length === 1
      );
    },
    async activeSnapshotId(space, c) {
      const [r] = await select(
        'select p.* from compact.head h join compact.pin p using(space,n) where h.space=$1',
        [space],
        c,
      );
      return r ? ready(decode(key, r).snapshot) : failed();
    },
    async resolve(space, snapshot, c) {
      const found = await pin(space, snapshot, c);
      return found ? ready(found.t) : failed();
    },
    read: (t, c, fn) => invoke(t, c, (h) => fn(h.reader)),
    retainedExcerpt: (t, span, c) =>
      invoke(t, c, (h) => {
        const x = h.retained(t.seal.snapshotId, span.id);
        if (x) {
          if (
            span.origin !== 'primary' ||
            x.origin.repository !== span.repositoryIdentifier ||
            x.origin.revision !== span.revisionIdentifier
          )
            return failed();
          for (const field of [
            'id',
            'revisionId',
            'path',
            'fileSha256',
            'startByte',
            'endByteExclusive',
            'startLine',
            'endLine',
            'startColumn',
            'endColumn',
            'granularity',
          ])
            if (span[field] !== x.span[field]) return failed();
        }
        return ready(x);
      }),
    issuedRequest,
    async rememberIssued(t, scene, c) {
      if (!(await checked(t, c))) return failed();
      const { workspaceId: space, snapshotId: snapshot } = t.seal;
      await select(
        'insert into compact.scene(space,snapshot,scene,request) values($1,$2,$3,$4) on conflict do nothing',
        [space, snapshot, scene.sceneId, JSON.stringify(scene.request)],
        c,
      );
      const result = await issuedRequest(space, snapshot, scene.sceneId, c);
      return result.kind === 'ready' && same(scene.request, result.value)
        ? ready(undefined)
        : failed();
    },
  };
}
module.exports = { store, ready, failed };
