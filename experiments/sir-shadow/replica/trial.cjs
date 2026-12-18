'use strict';
const { isDeepStrictEqual } = require('node:util');
const { worker, assert, I, fs } = require('../qualification/reference/baseline/env.cjs');
const { fingerprint, stamp } = require('../qualification/reference/identity.cjs');
const { open, sequence } = require('../qualification/reference/reader.cjs');
const { address, resolve } = require('../qualification/reference/addresses.cjs');
const { Blocks, at } = require('../qualification/reference/blocks.cjs');
const { connect } = require('../qualification/reference/direct.cjs');
const { budget } = require('../qualification/reference/requests.cjs');
const { implementation } = require('../qualification/reference/trust.cjs');
const { SirSnapshot } = worker('@narys/semantic-model/domain/sir-snapshot');
const { RetainedSourceEvidence } = worker('@narys/semantic-model/domain/retained-source-evidence');
const { build, lookup } = require('./directory.cjs');

const format = 'public-directory/v1';

function bind(primary, workspaceId, inputScope) {
  if (!primary || typeof primary !== 'object' || !SirSnapshot.isAdmitted(primary))
    throw Error('admitted primary required');
  const snapshot = primary.serialize();
  const origins = snapshot.records.filter((record) => record.kind === 'SourceRevision');
  if (
    snapshot.contexts.length ||
    origins.length !== 1 ||
    origins[0].id !== snapshot.sourceRevisionId ||
    snapshot.provenance.runs.length !== 1 ||
    !primary.nativeId ||
    snapshot.schemaVersion !== '0.1.0-draft.4'
  )
    throw Error('unsupported primary profile');
  if (typeof workspaceId !== 'string' || !workspaceId) throw Error('missing workspace');
  return Object.freeze({
    workspaceId,
    inputScope,
    snapshotId: snapshot.snapshotId,
    sourceRevisionId: snapshot.sourceRevisionId,
    revision: origins[0].revisionIdentifier,
    repository: origins[0].repositoryIdentifier,
  });
}

function verifyIdentity(primary, view, identity, release) {
  const { snapshotId, records, associations, contexts, coverage, provenance, ...header } =
    primary.serialize();
  const { grant } = view;
  if (
    grant.scope !== identity.inputScope ||
    grant.implementation !== release ||
    grant.assembly !== primary.nativeId ||
    grant.revision !== identity.revision ||
    view.origin.repository !== identity.repository
  )
    throw Error('wrong archive binding');
  const collections = {
    records,
    associations,
    contexts,
    coverage,
    runs: provenance.runs,
    links: provenance.associations,
    facts: provenance.facts,
  };
  const lanes = Object.fromEntries(
    Object.entries(collections).map(([k, a]) => [k, fingerprint(a)]),
  );
  if (grant.ordered !== stamp(header, lanes)) throw Error('ordered semantic content differs');
  assert.equal(identity.snapshotId, snapshotId);
}

// Only preparation enumerates the archive. Check the actual physical positions
// before committing locators. The signature covers all seven ordered collections.
function* entries(view, snapshot, expected) {
  let n = 0;
  for (const [shard, slot, encoded] of sequence(view, 'members')) {
    const pos = address(shard, slot);
    const id = view.decode.fromPage(pos, encoded);
    const record = snapshot.records[n++];
    assert.equal(id, record.id);
    assert.equal(encoded.kind, record.kind);
    if (record.kind === 'SourceSpan') {
      const evidence = view.file(shard).evidence;
      const kept = evidence && at(view.db, 'ranges', evidence.ranges, slot) !== null;
      const wanted = expected.get(id);
      if (!!kept !== !!wanted) throw Error('retained span set differs');
      if (wanted) {
        if (!view.excerpt(pos).equals(wanted.bytes)) throw Error('retained source differs');
        expected.delete(id);
      }
    }
    yield { lane: 0, id, shard, slot, kind: record.kind };
  }
  assert.equal(n, snapshot.records.length);
  assert.equal(expected.size, 0);
  n = 0;
  for (const [shard, slot, [edge]] of sequence(view, 'relations')) {
    const ref = (v) => view.decode.publicId(resolve(shard, v));
    const id = I.associationId(edge.kind, ref(edge.sourceId), ref(edge.targetId));
    assert.equal(id, snapshot.associations[n++].id);
    yield { lane: 1, id, shard, slot };
  }
  assert.equal(n, snapshot.associations.length);
}

function prepare(directory, view, identity, primary, source, pointRows, policy) {
  const snapshot = primary.serialize();
  const evidence = RetainedSourceEvidence.capture(snapshot, source).entries();
  const expected = new Map(evidence.map((e) => [e.spanId, e]));
  assert.equal(expected.size, evidence.length);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const db = new Blocks(directory, true);
  try {
    db.begin();
    const { count, scratchBytes, root } = (policy?.build ?? build)(
      db,
      entries(view, snapshot, expected),
      pointRows,
    );
    const anchor = db.put(format, { identity, grant: view.grant, root });
    db.commit();
    return {
      anchor,
      stats: {
        count,
        ...(policy && {
          dataBlocks: Object.entries(db.counts).reduce(
            (n, [k, v]) => n + (k === format ? 0 : v.added),
            0,
          ),
          manifestBytes: db.counts[format].bytes,
        }),
        retained: evidence.length,
        scratchBytes,
        archiveReads: view.db.reads,
        addedBytes: Object.values(db.counts).reduce((sum, c) => sum + c.bytes, 0),
      },
    };
  } finally {
    db.close();
  }
}

// A fresh request owns all decoded data. Keep the signed alias inside the compact
// reader. The engine and the citation boundary both use the canonical ID.
function openReader(binding, control, policy, context) {
  const { identity, directory, anchor, archive, pin } = binding;
  const db = new Blocks(directory);
  let handle;
  try {
    // Native receipt, ledger twice, grant table check and grant row.
    control.charge('statements', 5);
    db.onFetch = () => control.charge('statements', 1);
    const manifest = db.get(format, anchor);
    if (!isDeepStrictEqual(manifest.identity, identity) || !isDeepStrictEqual(manifest.grant, pin))
      throw Error('invalid directory binding');
    const index = policy
      ? policy.open(db, manifest.root, control, identity, context)
      : lookup(db, manifest.root, control);
    handle = connect(archive, archive, pin, control, {
      compat: { bind: () => index.positions },
      get blocks() {
        return Math.min(8192 - db.reads, control.remaining('statements'));
      },
      get decodedBytes() {
        return 128 * 1024 * 1024 - db.decoded;
      },
    });
    const { snapshot } = handle.reader;
    if (snapshot.sourceRevisionId !== identity.sourceRevisionId) throw Error('revision mismatch');
    return {
      index,
      stage: (answer) => index.stage?.(answer, handle.locator),
      reader: {
        ...handle.reader,
        snapshot: { ...snapshot, snapshotId: identity.snapshotId },
        orderedRecords: index.orderedRecords,
      },
      retained(scope, spanId) {
        if (scope !== identity.snapshotId) throw Error('wrong evidence scope');
        return handle.retained(pin.snapshotId, spanId);
      },
      finish() {
        const native = handle.stats();
        control.charge('statements', native.blocks);
        if (native.blocks + db.reads > 8192 || db.decoded + native.decodedBytes > 128 * 1024 * 1024)
          throw Error('combined budget exceeded');
        return {
          ...(policy && { usage: index.usage }),
          blocks: native.blocks + db.reads,
          directoryReads: db.reads,
          decoded: db.decoded + native.decodedBytes,
          charges: control.metrics(),
        };
      },
      close() {
        handle.close();
        db.close();
      },
    };
  } catch (e) {
    handle?.close();
    db.close();
    throw e;
  }
}

// Trusted local harness only. There is deliberately no API to issue grants,
// install a head, return a replica answer, or rebuild a reader on a miss.
async function trial({
  workspaceId,
  inputScope,
  primary,
  source,
  archive,
  index,
  directory,
  pointRows,
  policy,
  authorize,
}) {
  const start = performance.now(),
    identity = bind(primary, workspaceId, inputScope);
  async function permitted() {
    if ((await authorize(identity)) !== true) throw Error('access unavailable');
  }
  await permitted();
  const view = open(archive, index, { maxMemo: 32768 });
  let prepared;
  try {
    verifyIdentity(primary, view, identity, await implementation());
    prepared = prepare(directory, view, identity, primary, source, pointRows, policy);
  } finally {
    view.db.close();
  }
  const binding = Object.freeze({
    identity,
    archive,
    directory,
    pin: view.grant,
    anchor: prepared.anchor,
  });
  await permitted();
  let quarantined = false;
  const preparation = { ...prepared.stats, ms: performance.now() - start };
  return Object.freeze({
    identity,
    preparation,
    async compare(scope, readPrimary, observe, context) {
      if (!isDeepStrictEqual(scope, identity)) throw Error('wrong scope');
      await permitted();
      const result = await readPrimary();
      await permitted();
      if (result?.kind !== 'ready' || quarantined)
        return { result, status: quarantined ? 'quarantined' : 'primary-only' };
      const control = budget({}),
        t = performance.now();
      let reader, stats, status, publishHints;
      try {
        reader = openReader(binding, control, policy, context);
        let shadow;
        try {
          await reader.index.prime?.();
          shadow = await observe(reader.reader, control, reader.retained);
        } finally {
          stats = reader.finish();
        }
        status =
          shadow?.kind === 'failed' && ['reader-limit', 'deadline'].includes(shadow.reason)
            ? 'budget'
            : isDeepStrictEqual(result, shadow)
              ? 'matched'
              : 'diverged';
        if (status === 'matched' && policy) {
          publishHints = reader.stage(shadow);
          stats.charges = control.metrics();
        }
        if (stats.usage?.miss && shadow?.kind === 'failed' && status !== 'budget')
          status = 'fallback';
      } catch (e) {
        status =
          e?.reason === 'reader-limit' || e?.reason === 'deadline'
            ? 'budget'
            : stats?.usage?.miss
              ? 'fallback'
              : 'unavailable';
      } finally {
        reader?.close();
      }
      // Only a missing private locator permits fallback. A broken binding,
      // conflicting result or unreadable page must remain distinguishable.
      if (stats?.usage?.miss && status === 'matched') status = 'diverged';
      if (!['matched', 'budget', 'fallback'].includes(status)) quarantined = true;
      await permitted();
      if (status === 'matched' && !quarantined) publishHints?.();
      return { result, status, stats, ms: performance.now() - t };
    },
  });
}
module.exports = { trial };
