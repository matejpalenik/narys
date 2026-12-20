'use strict';
// A separate pilot. Reuse the frozen v2 implementation, changing only
// the block transport and binding it to the independent signed PG pins.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { config, connect, decode } = require('./database.cjs');
const { key } = require('./publication.cjs');
const { open, connect: direct, transport } = require('./reader.cjs');
const { channel } = require('./bridge.cjs');
const { adapt } = require('../receipts/adapter.cjs');
const { tickets, digest, profile } = require('../references/tickets.cjs');
const { pins } = require('./worker.cjs');
const { distribution } = require('./report.cjs');

const { build } = adapt(
  '../references/indexes.cjs',
  [["const { open } = require('../qualification/reference/reader.cjs');", '']],
  { open },
);
const { reader } = adapt(
  '../references/reader.cjs',
  [
    [
      "const { open, split } = require('../qualification/reference/reader.cjs');",
      "const {split}=require('../qualification/reference/reader.cjs');",
    ],
    ["const { connect } = require('../qualification/reference/direct.cjs');", ''],
    // Charge both permission reads and the returned PG rows against the
    // same control as the existing block and decoded-byte counters.
    ['async function allowed()', 'async function allowed(control)'],
    ['await authorize(identity)', 'await authorize(identity,control)'],
    ['    await allowed();\n    const receipt', '    await allowed(control);\n    const receipt'],
    [
      '      await allowed();\n      control.charge',
      '      await allowed(control);\n      control.charge',
    ],
  ],
  { open, connect: direct },
);

function archive(port, p, grant, account) {
  const source = transport(
    {
      get(pin, k, aux) {
        assert(!aux, 'v1 lookup in a v2 request');
        const row = port.get(pin, k, false);
        account(row.v.byteLength);
        return row;
      },
    },
    p,
  );
  source.grant = grant;
  return source;
}
function point(api, snapshotId, first) {
  const {
    reference,
    entry: { recordId },
  } = first;
  return api.query({ snapshotId, ids: [recordId] }, [[recordId, reference]], async (facts) => {
    const records = await facts.records([recordId]);
    assert.equal(records.length, 1);
    assert.equal(records[0].id, recordId);
    return { kind: 'ready', value: records[0] };
  });
}
async function traverse(api, p, expected, previous) {
  const { limit } = expected;
  const seen = new Set(),
    pages = [],
    points = [];
  let cursor, first, last, resume;
  if (previous) {
    if (previous.resume)
      await assert.rejects(api.modules(limit, previous.resume), /wrong ticket binding/);
    if (previous.first)
      await assert.rejects(point(api, p.snapshot, previous.first), /wrong ticket binding/);
  }
  for (const window of expected.pages) {
    const { value, stats } = await api.modules(limit, cursor);
    assert.equal(value.proof, window.response);
    assert.equal(digest(value.entries.map((r) => r.entry.recordId)), window.order);
    pages.push(stats);
    for (const entry of value.entries) {
      assert(!seen.has(entry.entry.recordId));
      seen.add(entry.entry.recordId);
      first ??= entry;
      last = entry;
    }
    cursor = value.cursor;
    resume ??= cursor;
    assert.equal(Boolean(cursor), seen.size < expected.count);
  }
  assert.equal(seen.size, expected.count);
  const ends = [...new Set([first, last].filter(Boolean))];
  assert.equal(ends.length, expected.ends.length);
  for (const [i, entry] of ends.entries()) {
    const { value, stats } = await point(api, p.snapshot, entry);
    assert.equal(digest(value.result.value), expected.ends[i]);
    points.push(stats);
  }
  return { first, resume, pages, points };
}
async function trial(lab, id) {
  const space = 'w' + id,
    settings = config(lab, space),
    db = await connect(settings);
  const verifier = key(lab),
    signer = tickets(randomBytes(32));
  const port = channel(settings);
  const directory = fs.mkdtempSync(path.join(lab, 'references-'));
  const storage = path.join(directory, 'v2');
  fs.mkdirSync(storage, { mode: 0o700 });
  const rows = [],
    prepared = [],
    pages = [],
    points = [];
  let staleRefs = 0,
    staleCursors = 0;
  try {
    async function pin(n, c) {
      c?.charge('statements', 1);
      const result = await db.query(
        'select p.* from compact.pin p join compact.head h using(space) where p.space=$1 and p.n=$2 and p.n<=h.n',
        [space, n],
      );
      assert.equal(result.rows.length, 1, 'inaccessible historical pin');
      const [row] = result.rows;
      c?.charge('rows', 1);
      c?.charge('bytes', Buffer.byteLength(JSON.stringify(row)));
      return decode(verifier, row);
    }
    const controls = fs
      .readFileSync(path.join(lab, 'oracle-' + id + '.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map(JSON.parse);
    assert.equal(controls.length, 10);
    for (const [n, expected] of controls.entries()) {
      const p = await pin(n);
      assert.equal(p.snapshot, expected.plan.snapshotId);
      assert.equal(p.revision, expected.plan.revision);
      assert.equal(expected.stable.count, expected.plan.modules.length);
      const identity = {
        workspaceId: space,
        repository: p.origin.repositoryIdentifier,
        revision: p.revision,
        snapshotId: p.snapshot,
        sourceRevisionId: p.origin.id,
      };
      const grant = {
        index: n,
        content: p.root,
        root: p.indexRoot,
        revision: p.revision,
        snapshotId: p.snapshot,
        profile,
        implementation: p.release,
        binding: p.binding,
      };
      let bytes = 0;
      const view = archive(port, p, grant, (n) => (bytes += n));
      const stats = build(
        storage,
        view,
        grant,
        identity,
        expected.stable.population,
        prepared.at(-1)?.anchor,
      );
      assert.deepEqual(await pin(n), p);
      const token = signer.seal({
        identity,
        index: n,
        grant: digest(grant),
        anchor: stats.anchor,
        legacy: p.cacheDelta,
      });
      prepared.push({ identity, token, grant, p, anchor: stats.anchor });
      rows.push({
        n,
        revision: p.revision,
        root: digest(stats.root),
        bytes: stats.addedBytes,
        ticketBytes: Buffer.byteLength(token),
        reused: stats.reused,
        blocks: stats.dataBlocks,
        prepareMs: stats.ms,
        pgBytes: bytes,
        pgReads: stats.archiveReads,
        scratchBytes: stats.scratchBytes,
      });
    }
    // Read every revision only after the final append. Do not retain
    // addresses, cursors or reader caches between operations.
    let previous;
    for (const [n, { identity, token, grant, p }] of prepared.entries()) {
      let active;
      const source = archive(port, p, grant, (bytes) => {
        active.charge('rows', 1);
        active.charge('bytes', bytes);
      });
      const api = reader({
        archive: source,
        directory,
        identity,
        token,
        signer,
        authorize: async (scope, c) => {
          assert.deepEqual(scope, identity);
          active = c;
          assert.deepEqual(await pin(n, c), p);
          return true;
        },
      });
      const result = await traverse(api, p, controls[n].stable, previous);
      if (previous?.resume) staleCursors++;
      if (previous?.first) staleRefs++;
      previous = result;
      pages.push(...result.pages);
      points.push(...result.points);
      Object.assign(rows[n], {
        modules: controls[n].stable.count,
        pages: result.pages.length,
        points: result.points.length,
        stableOrder: controls[n].stable.stableOrder,
        verifiedWindows: digest(controls[n].stable.pages),
        verifiedRecords: digest(controls[n].stable.ends),
      });
    }
    const metrics = (events) => ({
      ms: distribution(events.map((e) => e.ms)),
      blocks: distribution(events.map((e) => e.blocks)),
      statements: distribution(events.map((e) => e.statements)),
    });
    return {
      id,
      rows,
      points: metrics(points),
      pages: metrics(pages),
      staleRefs,
      staleCursors,
      fileBytes: fs.statSync(path.join(storage, 'blocks.sqlite')).size,
    };
  } finally {
    await port.close();
    await db.end();
  }
}
async function run(lab) {
  for (const id of pins.keys()) console.log(JSON.stringify(await trial(lab, id)));
}
module.exports = { trial };
if (require.main === module)
  run(process.argv[2]).catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
