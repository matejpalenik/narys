'use strict';
const { assert, I, app } = require('../qualification/reference/baseline/env.cjs');
const { at, Blocks } = require('../qualification/reference/blocks.cjs');
const { address, resolve } = require('../qualification/reference/addresses.cjs');
const { open, split } = require('../qualification/reference/reader.cjs');
const { connect } = require('../qualification/reference/direct.cjs');
const { budget, paging, limits: ceilings } = require('../qualification/reference/requests.cjs');
const { boundaryKinds } = app('@narys/projection/structural-projection-read');
const { ArchitectureOverview } = app('@narys/projection/engine');
const { digest, profile } = require('./tickets.cjs');
const { tree, format, keys, candidates, successor } = require('./indexes.cjs');
const legacy = require('../replica/directory.cjs');

const context = { kind: 'contextless' };
function publicId(view, lane, shard, slot) {
  if (lane === 0) return view.decode.publicId(address(shard, slot));
  const [edge] = at(view.db, 'relations', view.file(shard).relations, slot);
  const ref = (x) => view.decode.publicId(resolve(shard, x));
  return I.associationId(edge.kind, ref(edge.sourceId), ref(edge.targetId));
}

function requested(input) {
  return [
    ...new Set(
      [
        input.scope?.anchorId,
        input.targetId,
        ...(input.ids ?? []),
        ...(input.subjectIds ?? []),
        ...(input.associationIds ?? []),
      ].filter((id) => id !== undefined),
    ),
  ];
}

// One scope per call. The trusted controller supplies the expected identity
// and permission function independently of the untrusted incoming reference.
function reader({ archive, directory, identity, token, signer, authorize }) {
  async function allowed() {
    if ((await authorize(identity)) !== true) throw Error('access unavailable');
  }
  async function run(version, job, limits) {
    const start = performance.now();
    for (const [k, v] of Object.entries(limits ?? {}))
      assert(Number.isSafeInteger(v) && v >= 0 && v <= ceilings[k], 'invalid budget');
    const control = budget({ limits });
    await allowed();
    const receipt = signer.verify(identity, token);
    const names = signer.bind(receipt);
    const db = new Blocks(directory + '/' + version);
    let view, handle;
    let blocks = 0,
      decoded = 0;
    const account = (_type, n) => {
      control.charge('statements', 1);
      if (++blocks > 8192 || (decoded += n) > 128 * 1024 ** 2) throw Error('lookup limit');
    };
    db.onFetch = account;
    try {
      const current = version === 'v2';
      const manifest = current
        ? db.get(format, receipt.anchor)
        : db.get('public-directory/v1', receipt.legacy);
      assert.deepEqual(manifest.identity, identity);
      const pin = current ? manifest.pin : manifest.grant;
      assert.equal(digest(pin), receipt.grant);
      assert.equal(pin.index, receipt.index);
      const { root } = manifest;
      let stable;
      function addresses() {
        if (!view) {
          control.charge('statements', 5);
          view = open(archive, pin.index, {
            pointOnly: true,
            onFetch: account,
            maxMemo: 32768,
            onIdentity() {
              control.charge('items', 1);
            },
          });
          assert.deepEqual(view.grant, pin);
          assert.equal(view.origin.repository, identity.repository);
          assert.equal(view.origin.revision, identity.revision);
          stable = keys(view, control);
        }
        return view;
      }
      function point(lane, shard, slot) {
        const id = publicId(addresses(), lane, shard, slot);
        return [lane, shard, stable(lane, shard, slot), id];
      }
      const v1 = current ? undefined : legacy.lookup(db, root, control);
      function issue(point) {
        const ref = names.reference(point);
        control.charge('bytes', Buffer.byteLength(ref));
        return ref;
      }
      const known = new Map();
      function remember(id, p) {
        if (known.has(id)) assert.deepEqual(known.get(id), p);
        known.set(id, p);
      }
      function* positions(lane, id) {
        const p = known.get(id);
        if (!p) throw Error('reference required');
        yield p;
        throw Error('reference identity mismatch');
      }
      function engine() {
        if (!handle) {
          control.charge('statements', 5);
          handle = connect(archive, archive, pin, control, {
            compat: { bind: () => (current ? positions : v1.positions) },
            get blocks() {
              return Math.min(8192 - blocks, control.remaining('statements'));
            },
            get decodedBytes() {
              return 128 * 1024 ** 2 - decoded;
            },
          });
          assert.equal(handle.reader.snapshot.sourceRevisionId, identity.sourceRevisionId);
        }
        return {
          ...handle.reader,
          snapshot: { ...handle.reader.snapshot, snapshotId: identity.snapshotId },
          orderedRecords:
            v1?.orderedRecords ??
            (() => {
              throw Error('catalog requires a versioned window');
            }),
        };
      }
      function retained(scope, id) {
        assert.equal(scope, identity.snapshotId);
        return handle.retained(pin.snapshotId, id);
      }
      function accept(id, ref) {
        assert(current);
        control.charge('items', 1);
        const [lane, shard, key, expected] = names.point(ref);
        control.charge('bytes', Buffer.byteLength(ref));
        assert.equal(expected, id, 'wrong reference target');
        if (known.has(id)) throw Error('duplicate reference');
        const range = tree(db, 'files').find(root.files, shard)?.[lane];
        assert(range, 'missing shard');
        const native = addresses();
        for (const slot of candidates(db, range, key, control)) {
          if (stable(lane, shard, slot) !== key) continue;
          if (publicId(native, lane, shard, slot) !== id) continue;
          remember(id, [shard, slot]);
          return;
        }
        throw Error('missing reference');
      }
      function upgrade(id) {
        assert(!current);
        const lane = Number(id.startsWith('urn:narys:sir:association:'));
        for (const [shard, slot] of v1.positions(lane === 1, id)) {
          const resolved = point(lane, shard, slot);
          if (resolved[3] === id) return issue(resolved);
        }
        return undefined;
      }
      function follow(id) {
        const locator = handle?.locator(id);
        if (!locator) throw Error('unknown result member');
        const resolved = point(0, ...split(locator.key));
        assert.equal(resolved[3], id);
        return issue(resolved);
      }
      function windowRows(kind, after, limit) {
        const rows = [];
        for (const [key, [shard, slot]] of successor(tree(db, kind), root[kind], after)) {
          control.charge('items', 1);
          const resolved = point(0, shard, slot);
          assert.equal(resolved[2], key);
          const id = resolved[3];
          remember(id, [shard, slot]);
          rows.push({ id, key });
          if (rows.length === limit) break;
        }
        return rows;
      }
      const value = await job({
        control,
        engine,
        retained,
        accept,
        upgrade,
        follow,
        names,
        windowRows,
      });
      const stats = handle?.stats();
      control.charge('statements', stats?.blocks ?? 0);
      blocks += stats?.blocks ?? 0;
      decoded += stats?.decodedBytes ?? 0;
      assert(blocks <= 8192 && decoded <= 128 * 1024 ** 2);
      await allowed();
      control.charge('items', 0);
      return {
        value,
        stats: {
          ms: performance.now() - start,
          blocks,
          decoded,
          directoryReads: db.reads,
          ...control.metrics(),
        },
      };
    } finally {
      handle?.close();
      view?.db.close();
      db.close();
    }
  }

  // v1 is an explicit, optional operation. No v2 failure calls this code.
  function upgrade(ids) {
    assert(Array.isArray(ids) && ids.length <= 128);
    assert(ids.every((id) => typeof id === 'string' && id.length <= 128));
    return run('v1', ({ upgrade, control }) =>
      ids.map((id) => {
        control.charge('items', 1);
        control.charge('bytes', Buffer.byteLength(id));
        return [id, upgrade(id)];
      }),
    );
  }

  async function execute(modern, input, references, invoke, limits) {
    assert.equal(input.snapshotId, identity.snapshotId, 'wrong snapshot');
    return run(
      modern ? 'v2' : 'v1',
      async ({ engine, control, retained, accept, follow }) => {
        if (modern) {
          assert(Array.isArray(references) && references.length <= 128);
          for (const ids of [input.ids, input.subjectIds, input.associationIds])
            if (ids !== undefined) assert(Array.isArray(ids) && ids.length <= 128, 'invalid set');
          const required = requested(input);
          assert(required.length > 0 && required.length <= 128);
          assert.deepEqual(
            references.map(([id]) => id),
            required,
            'wrong targets',
          );
          for (const [id, ref] of references) accept(id, ref);
        }
        const result = await invoke(engine(), control, retained);
        // Only issue references to actual returned entries. Never traverse
        // arbitrary strings, prose or source excerpts looking for identifiers.
        const links = [];
        if (modern && result.kind === 'ready' && input.kind === 'page')
          for (const entry of result.value.entries)
            links.push([entry.recordId, follow(entry.recordId)]);
        return { result, links };
      },
      limits,
    );
  }

  // v2 chooses the candidate window. Feed just that window to the unchanged
  // engine in its mandatory public order. Only the private envelope can resume.
  function catalog(kind, limit, cursor, limits) {
    assert(Number.isSafeInteger(limit) && limit > 0 && limit <= 24);
    const scope = { kind };
    return run(
      'v2',
      async ({ control, names, windowRows, engine, follow }) => {
        const after = cursor === undefined ? '' : names.resume(cursor, scope.kind, limit);
        if (cursor !== undefined) control.charge('bytes', Buffer.byteLength(cursor));
        let rows = windowRows(kind, after, limit + 1);
        const fallback = kind === 'overview' && rows.length === 0;
        if (fallback) rows = windowRows('modules', after, limit + 1);
        const more = rows.length > limit;
        if (more) rows.pop();
        const ids = rows.map((r) => r.id).sort();
        const facts = engine();
        facts.orderedRecords = (q) => {
          if (fallback && q.kinds[0] !== 'SourceModule') return [];
          assert.deepEqual(
            q.kinds,
            kind === 'modules' || fallback ? ['SourceModule'] : boundaryKinds,
          );
          assert.equal(q.after, undefined);
          assert.equal(q.limit, limit + 1);
          control.charge('rows', ids.length);
          control.charge('bytes', Buffer.byteLength(JSON.stringify(ids)));
          return ids;
        };
        const result = await ArchitectureOverview.read(
          facts,
          { snapshotId: identity.snapshotId, context, limit, scope },
          control,
          paging,
        );
        assert.equal(result.kind, 'ready', result.reason);
        assert.equal(result.value.nextCursor, undefined);
        const byId = new Map(result.value.entries.map((e) => [e.recordId, e]));
        // This profile requires a witnessed entry for every selected module.
        // A filtered or incomplete catalog must stay on the original contract.
        assert.equal(byId.size, ids.length);
        const entries = rows.map(({ id }) => {
          const entry = byId.get(id);
          assert(entry);
          return { entry, reference: follow(id) };
        });
        const { pageId: discard, entries: ordered, ...factsPage } = result.value;
        const next = more ? names.cursor(scope.kind, limit, rows.at(-1).key) : undefined;
        if (next) control.charge('bytes', Buffer.byteLength(next));
        return {
          profile,
          pageId: names.page(scope.kind, limit, after),
          facts: factsPage,
          entries,
          ...(next && { cursor: next }),
          proof: digest(result),
        };
      },
      limits,
    );
  }
  return Object.freeze({
    query: (q, refs, invoke, limits) => execute(true, q, refs, invoke, limits),
    historical: (q, invoke, limits) => execute(false, q, undefined, invoke, limits),
    upgrade,
    modules: (...args) => catalog('modules', ...args),
    overview: (...args) => catalog('overview', ...args),
  });
}
module.exports = { reader, requested };
