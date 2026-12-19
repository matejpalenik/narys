'use strict';
// Only this controller can inspect complete collections. Replay receives
// canonical request inputs and answer digests, never the serialized SIR.
const path = require('node:path');
const { fs, I, hash, assert, log, app } = require('../qualification/reference/baseline/env.cjs');
const { Blocks } = require('../qualification/reference/blocks.cjs');
const { select } = require('../qualification/reference/binding.cjs');
const { trial } = require('../replica/trial.cjs');
const { compare } = require('../replica/compare.cjs');
const { full, oracle } = require('../replica/oracle.cjs');
const legacy = require('../replica/directory.cjs');
const { ArchitectureOverview } = app('@narys/projection/engine');
const { budget, paging } = require('../qualification/reference/requests.cjs');
const { select: input, fail } = require('../publication/common.cjs');
const { tickets, digest } = require('./tickets.cjs');
const { build, format, group } = require('./indexes.cjs');
const { ARCHIVE, OUTPUT } = process.env;
const key = tickets(fs.readFileSync(path.join(OUTPUT, 'secret')));
const file = (i, ext) => path.join(OUTPUT, i + '.' + ext);
const size = (dir) => fs.statSync(dir + '/blocks.sqlite').size;

// Compute stable catalog order directly from admitted declarations. This
// oracle never calls the new key decoder, directory or cursor code.
async function expectedPages(primary, source, identity) {
  const catalogs = { modules: [], overview: [] };
  for (const r of primary.serialize().records) {
    const name = group(r.kind);
    if (!name) continue;
    if (name === 'modules')
      assert.deepEqual(r.identity, I.sourceModuleKey(JSON.parse(r.identity.key)[1]));
    else assert.equal(r.identity.policy, 'logical-boundary');
    const normalized = I.recordId(
      { repository: identity.repository, revision: 'private/lookup/2' },
      r.identity,
    );
    catalogs[name].push([hash(JSON.stringify([format, 0, normalized])), r.id]);
  }
  const reference = oracle(primary, source);
  async function windows(kind) {
    const modules = catalogs[kind].length ? catalogs[kind] : catalogs.modules;
    modules.sort(([a], [b]) => (a < b ? -1 : 1));
    const limit = modules.length > 12 ? 12 : 2;
    const pages = [];
    for (let i = 0; i < modules.length; i += limit) {
      const ids = modules.slice(i, i + limit).map((r) => r[1]);
      const control = budget({});
      const result = await reference(control, async (reader) => {
        // Preserve the actual engine's ordering contract inside a single
        // selected window. The outer envelope owns the stable continuation.
        const restricted = Object.create(reader);
        restricted.orderedRecords = ({ kinds }) => {
          if (kinds[0] !== 'SourceModule' && !catalogs.overview.length) return [];
          if (kind === 'modules') assert.deepEqual(kinds, ['SourceModule']);
          return [...ids].sort();
        };
        // Private fields in the in-memory implementation require its own receiver.
        const bound = new Proxy(restricted, {
          get(target, name) {
            const value = target[name];
            return typeof value === 'function' ? value.bind(reader) : value;
          },
        });
        return ArchitectureOverview.read(
          bound,
          {
            snapshotId: identity.snapshotId,
            context: { kind: 'contextless' },
            scope: { kind },
            limit,
          },
          control,
          paging,
        );
      });
      assert.equal(result.kind, 'ready');
      assert.deepEqual(
        result.value.entries.map((e) => e.recordId),
        [...ids].sort(),
      );
      pages.push({ order: digest(ids), response: digest(result) });
    }
    return { pages, limit, count: modules.length, keys: digest(modules.map(([k]) => k)) };
  }
  return { ...(await windows('modules')), overview: await windows('overview') };
}

async function prepare(index) {
  const { data, prior } = input(index);
  const { primary, source, inputScope, ms: admissionMs } = await full(data, prior);
  const pin = select(ARCHIVE, index);
  const workspaceId = 'reference-qualification';
  const legacyDir = OUTPUT + '/v1',
    stableDir = OUTPUT + '/v2';
  let legacyRoot;
  const replica = await trial({
    primary,
    source,
    inputScope,
    index,
    workspaceId,
    archive: ARCHIVE,
    directory: legacyDir,
    pointRows: 224,
    authorize: (id) =>
      id.workspaceId === workspaceId &&
      id.snapshotId === primary.serialize().snapshotId &&
      id.revision === data.origin.revision &&
      id.repository === data.origin.repository,
    policy: {
      build(...args) {
        const result = legacy.build(...args);
        legacyRoot = result.root;
        return result;
      },
      open: legacy.lookup,
    },
  });
  const { identity } = replica;
  // Confirm the exact manifest already committed by the frozen legacy writer.
  const entry = { identity, grant: pin, root: legacyRoot };
  const legacyAnchor = hash(JSON.stringify(['sir-shadow/compact/2/public-directory/v1', entry]));
  const db = new Blocks(legacyDir);
  try {
    assert.deepEqual(db.get('public-directory/v1', legacyAnchor), entry);
  } finally {
    db.close();
  }
  const cases = [];
  const saved = new Set();
  const comparisonSource = {
    read(origin, name) {
      const bytes = source.read(origin, name);
      assert(bytes);
      const id = digest([origin, name]);
      const filename = OUTPUT + '/sources/' + id;
      if (!saved.has(id)) {
        if (!fs.existsSync(filename)) fs.writeFileSync(filename, bytes, { flag: 'wx' });
        saved.add(id);
      }
      return bytes;
    },
  };
  const { summary } = await compare(
    replica,
    primary,
    comparisonSource,
    (label, request, q, out) => {
      cases.push({ label, q, hash: digest(out.result), status: out.status });
    },
  );
  global.gc?.();
  const pages = await expectedPages(primary, source, identity);
  const previous = index ? JSON.parse(fs.readFileSync(file(index - 1, 'binding'), 'utf8')) : null;
  const parent = previous && key.verify(previous.identity, previous.token);
  assert(!parent || parent.index === index - 1);
  const stable = build(
    stableDir,
    ARCHIVE,
    pin,
    identity,
    replica.preparation.count,
    parent?.anchor,
  );
  const body = { identity, index, grant: digest(pin), anchor: stable.anchor, legacy: legacyAnchor };
  const token = key.seal(body);
  fs.writeFileSync(file(index, 'cases'), JSON.stringify({ cases, pages }), { flag: 'wx' });
  fs.writeFileSync(file(index, 'binding'), JSON.stringify({ identity, token }), { flag: 'wx' });
  const { root, anchor, ...stats } = stable;
  log({
    index,
    revision: identity.revision,
    snapshotId: identity.snapshotId,
    admissionMs,
    baseline: summary,
    legacy: { ...replica.preparation, fileBytes: size(legacyDir) },
    stable: {
      ...stats,
      root: digest(root),
      fileBytes: size(stableDir),
      bindingBytes: Buffer.byteLength(token),
      order: pages.keys,
    },
    peakKiB: process.resourceUsage().maxRSS,
  });
}
prepare(Number(process.argv[2])).catch(fail);
