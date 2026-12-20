'use strict';
const { hash } = require('node:crypto');
const { isDeepStrictEqual: same } = require('node:util');
const { connect } = require('../independent/database.cjs');
const { store } = require('../independent/store.cjs');
const { checked } = require('./receipts.cjs');
const { augment } = require('./augment.cjs');
const unavailable = () => ({ kind: 'failed', reason: 'unavailable' });

// The job store remains authoritative for visibility, seals, issuance and
// workspace membership. Only semantic and excerpt reads use compact blocks.
function excerpt(p, location, c) {
  const saved = p?.extraBytes?.find((x) => x.spanId === location.id);
  if (!saved) return;
  const span = p.records.find((x) => x.id === location.id);
  const { origin, repositoryIdentifier: repository, revisionIdentifier: revision } = location;
  const bytes = Buffer.from(saved.data, 'base64');
  const { excerptSha256 } = saved;
  if (
    !span ||
    origin !== 'primary' ||
    repository !== p.target.origins[0].repositoryIdentifier ||
    revision !== p.revision ||
    span.revisionId !== p.target.snapshot.sourceRevisionId ||
    ![
      'id',
      'path',
      'fileSha256',
      'revisionId',
      'startByte',
      'endByteExclusive',
      'startLine',
      'endLine',
      'startColumn',
      'endColumn',
      'granularity',
    ].every((k) => location[k] === span[k]) ||
    bytes.length !== span.endByteExclusive - span.startByte ||
    hash('sha256', bytes) !== excerptSha256
  )
    return unavailable();
  c.charge('bytes', bytes.length);
  const {
    path,
    fileSha256,
    startByte,
    endByteExclusive,
    startLine,
    endLine,
    startColumn,
    endColumn,
  } = span;
  const interval = JSON.parse(
    JSON.stringify({
      path,
      fileSha256,
      startByte,
      endByteExclusive,
      startLine,
      endLine,
      startColumn,
      endColumn,
    }),
  );
  return {
    kind: 'ready',
    value: { span: interval, bytes, excerptSha256, origin: { repository, revision } },
  };
}
async function scoped(primary, settings, key, space, workspace, stats) {
  const compact = await store(settings, key, stats);
  const native =
    workspace !== space && process.env.NARYS_SHADOW_NATIVE_WORKER === '1'
      ? await require('../native-worker/reader.cjs').delivery(
          key,
          space,
          workspace,
          primary.resolveSeal,
        )
      : undefined;
  const db = native ? undefined : await connect(settings);
  const permitted = (c) => compact.allowed(space, c);
  const resolve = async (w, s, c) => {
    if (w !== workspace || !(await permitted(c))) return unavailable();
    if (native) return native.resolve(s, c);
    if (primary.resolveCompact) return primary.resolveCompact(compact, w, s, c);
    return primary.resolve(w, s, c);
  };
  async function bound(target, c, action) {
    const { snapshotId: snapshot, workspaceId: w } = target.seal;
    const current = await resolve(w, snapshot, c);
    if (current.kind !== 'ready' || !same(current.value, target)) return unavailable();
    let p;
    if (native) {
      p = await native.read(target, c);
      if (!p) return unavailable();
    } else if (workspace !== space) {
      c.charge('statements', 1);
      const row = (
        await db.query(
          'select body,signature from compact.delivery where space=$1 and workspace=$2 and snapshot=$3',
          [space, w, snapshot],
        )
      ).rows[0];
      if (!row) return unavailable();
      c.charge('rows', 1);
      c.charge('bytes', Buffer.byteLength(row.body) + row.signature.length);
      p = checked(key, row, target, space);
    }
    const base = await compact.resolve(space, p?.base ?? snapshot, c);
    if (
      base.kind !== 'ready' ||
      (native && base.value.seal.headerDigest !== p.binding) ||
      !same(target.origins, base.value.origins) ||
      target.snapshot.schemaVersion !== base.value.snapshot.schemaVersion ||
      target.snapshot.sourceRevisionId !== base.value.snapshot.sourceRevisionId
    )
      return unavailable();
    const result = await action(base.value, p);
    const check = await resolve(w, snapshot, c);
    return check.kind === 'ready' && same(check.value, target) ? result : unavailable();
  }
  return {
    resolve,
    allowed: permitted,
    async activeSnapshotId(w, c) {
      return w === workspace && (await permitted(c))
        ? primary.activeSnapshotId(w, c)
        : unavailable();
    },
    read: (t, c, fn) =>
      bound(t, c, (base, p) => compact.read(base, c, (r) => fn(p ? augment(r, p, c) : r))),
    retainedExcerpt: (t, span, c) =>
      bound(t, c, (base, p) => excerpt(p, span, c) ?? compact.retainedExcerpt(base, span, c)),
    rememberIssued: (t, scene, c) => bound(t, c, () => primary.rememberIssued(t, scene, c)),
    async issuedRequest(w, s, id, c) {
      const target = await resolve(w, s, c);
      if (target.kind !== 'ready') return unavailable();
      return bound(target.value, c, () => primary.issuedRequest(w, s, id, c));
    },
    async close() {
      await compact.close();
      await db?.end();
      await native?.close();
    },
  };
}
module.exports = { scoped, excerpt };
