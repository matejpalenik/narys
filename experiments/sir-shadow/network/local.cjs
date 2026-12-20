'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { hash } = require('node:crypto');
const digest = (value) => hash('sha256', JSON.stringify(value));
const lines = (file) => fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse);
const root = path.join(__dirname, '../callers/results');
const withoutTiming = ({
  writerMs,
  validationMs,
  prepareMs,
  publishMs,
  controlMs,
  rebuildMs,
  proofMs,
  ms,
  wal,
  ...data
}) => data;

// Compare evidence, logical storage and every order commitment across
// authorities. Query charges, signatures and physical layout can differ.
function canonical(dir) {
  const read = (name) => lines(path.join(dir, name + '.jsonl'));
  const report = JSON.parse(fs.readFileSync(path.join(dir, 'summary.json')));
  const callers = JSON.parse(fs.readFileSync(path.join(dir, 'callers.json')));
  const versions = read('windows').map(({ id, rows, points, pages, staleRefs, staleCursors }) => ({
    id,
    rows: rows.map(withoutTiming),
    points: points.blocks.n,
    pages: pages.blocks.n,
    staleRefs,
    staleCursors,
  }));
  const pins = read('pins').map(withoutTiming);
  const bytes = read('bytes').map(withoutTiming);
  const windows = read('callers').map(({ full, repeats, ...row }) => ({
    ...withoutTiming(row),
    full: withoutTiming(full),
    repeats: repeats.map(({ maxStatements, ...r }) => withoutTiming(r)),
  }));
  const frames = read('frames').map(({ signatureJSON, bytes, ...row }) => ({
    ...row,
    contentBytes: bytes - signatureJSON,
  }));
  const {
    repositories,
    sessions,
    refusals,
    endpointRequests,
    httpSource,
    recoverability,
    rebuild,
    audit,
  } = report;
  const { sessions: callerSessions, repositories: callerRepos, ...count } = callers;
  const { exportMs, ...wire } = report.export;
  const fields = {
    pins,
    bytes,
    windows,
    versions,
    frames,
    repositories,
    count,
    wire,
    endpointRequests,
    httpSource,
    inventory: audit.inventory,
    scenes: audit.scenes,
    recovery: withoutTiming(recoverability),
    rebuild: rebuild.map(withoutTiming),
    refusals: refusals.map(({ sessions, ...row }) => row),
    sessions: sessions.map(({ catalog, requests, matched, refused, stale }) => ({
      catalog,
      requests,
      matched,
      refused,
      stale,
    })),
    callerSessions: callerSessions.map(({ requests, pages, staleRejected }) => ({
      requests,
      pages,
      staleRejected,
    })),
  };
  return { fields, report, callers };
}
function reconcile(frames, issued) {
  if (!issued) return frames;
  assert.equal(issued.length, frames.length);
  return frames.map((row, i) => {
    const { id, n, frame, changed, accounted } = issued[i];
    assert.equal(id, row.id);
    assert.equal(n, row.n);
    assert.equal(frame, row.frame);
    assert.equal(changed, frame !== accounted);
    return { ...row, frame: accounted };
  });
}
function verifyLocal(dir, issued) {
  const reference = root;
  const baseline = canonical(reference);
  const { fields, report, callers } = canonical(path.join(dir, 'results'));
  const actualFrames = fields.frames;
  fields.frames = reconcile(actualFrames, issued);
  for (const [key, data] of Object.entries(baseline.fields))
    assert.equal(digest(fields[key]), digest(data), 'local difference in ' + key);
  assert.equal(fields.pins.length, 50);
  const pages = [];
  for (const [id] of fields.repositories.entries()) {
    const sessions = [0, 1].map((i) => lines(path.join(dir, 'callers' + i + '-' + id + '.jsonl')));
    for (const [n, first] of sessions[0].entries()) {
      const second = sessions[1][n];
      const pageHashes = (entry) =>
        entry.pages.map((p) => {
          assert.match(p.answer, /^[a-f0-9]{64}$/);
          return p.answer;
        });
      const answers = pageHashes(first);
      assert.deepEqual(answers, pageHashes(second));
      const pin = fields.windows[pages.length];
      assert.equal(pin.id, id);
      assert.equal(pin.n, n);
      for (const entry of [first, second]) {
        assert.equal(entry.n, n);
        assert.equal(entry.snapshotId, pin.snapshot);
        for (const key of ['response', 'order', 'citations'])
          assert.equal(entry[key], pin.full[key]);
      }
      assert.equal(answers.length, pin.repeats[0].pages);
      pages.push({ id, n, answers });
    }
  }
  assert.equal(pages.length, fields.pins.length);
  const { core, compatibility, manifest, verified, retained, wal } = report.storage.all;
  return {
    pages,
    proof: {
      actualFrames,
      issued,
      revisions: fields.pins.length,
      commitments: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, digest(v)])),
      pageOrder: digest(pages),
      bytes: fields.wire.encoded,
      verified,
      retained,
      storage: {
        core,
        compatibility,
        manifest,
        total: core + compatibility + manifest,
        wal,
        physical: report.audit.relations,
      },
      endpointRequests: fields.endpointRequests,
      httpSource: fields.httpSource,
      browsers: fields.repositories.filter((x) => x.browser).length,
      recovery: fields.recovery,
      unpaged: callers.unpaged,
      withCallerWindows: callers.withCallerWindows,
      refusals: report.refusals,
      sessions: report.sessions,
      callerSessions: callers.sessions,
    },
  };
}
module.exports = { reconcile, canonical, verifyLocal, digest, lines };
if (require.main === module)
  console.log(JSON.stringify(verifyLocal(process.argv[2]).proof, null, 2));
