'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const assert = require('node:assert/strict');
const { hash } = require('node:crypto');
function stable(rows) {
  return rows.map(({ prepareMs, publishMs, wal, ...r }) => r);
}
// store.select charges JSON.stringify(row). A PostgreSQL binary signature
// becomes an array of decimal bytes with variable display length. Keep every
// other byte, failure identity and budget counter exact across authorities.
function compareTransport(left, right, first, second) {
  assert.equal(first.length, second.length);
  const delta = new Map();
  for (const [i, row] of first.entries()) {
    const { signatureJSON, bytes, ...fields } = row;
    const { signatureJSON: nextSize, bytes: nextBytes, ...next } = second[i];
    assert.deepEqual(fields, next, 'signed payload differs');
    assert.equal(fields.signatureBytes, 64);
    assert.equal(nextBytes - bytes, nextSize - signatureJSON);
    const key = fields.id + '/' + fields.n;
    assert(!delta.has(key));
    delta.set(key, nextBytes - bytes);
  }
  assert.equal(left.length, right.length);
  for (const [i, { sessions, ...request }] of left.entries()) {
    const { sessions: replay, ...same } = right[i];
    assert.deepEqual(request, same);
    assert.equal(sessions.length, replay.length);
    for (const [j, { bytes, ...work }] of sessions.entries()) {
      const { bytes: next, ...counters } = replay[j];
      assert.deepEqual(counters, work);
      // The failed caller query reads its pin for authorization, explicit
      // resolution, and the checked read. No final read after exhaustion.
      if (request.label === 'callers' && work.statements === 400) {
        const difference = delta.get(request.id + '/' + request.n);
        assert.equal(next - bytes, 3 * difference, 'unexplained transport byte difference');
      } else assert.equal(bytes, next);
    }
  }
}
function replicate(primary, secondary) {
  const read = (f) => fs.readFileSync(f, 'utf8').trim();
  const summary = (d) => JSON.parse(read(path.join(d, 'summary.json')));
  const data = (d) => stable(read(path.join(d, 'pins.jsonl')).split('\n').map(JSON.parse));
  const a = summary(primary),
    b = summary(secondary),
    rows = data(primary);
  assert.deepEqual(rows, data(secondary), 'non-timing observations differ');
  assert.deepEqual(a.repositories, b.repositories);
  assert.deepEqual(a.audit.inventory, b.audit.inventory);
  assert.equal(a.audit.pins, b.audit.pins);
  assert.equal(a.audit.scenes, b.audit.scenes);
  assert.equal(a.endpointRequests, b.endpointRequests);
  let transport;
  if (a.export || b.export) {
    assert.deepEqual(a.export, b.export);
    const frames = (d) => read(path.join(d, 'frames.jsonl')).split('\n').map(JSON.parse);
    const firstFrames = frames(primary),
      secondFrames = frames(secondary);
    assert.equal(firstFrames.length, rows.length);
    for (const [j, { id, n, revision }] of rows.entries()) {
      assert.equal(firstFrames[j].id, id);
      assert.equal(firstFrames[j].n, n);
      assert.equal(firstFrames[j].revision, revision);
    }
    compareTransport(a.refusals, b.refusals, firstFrames, secondFrames);
    transport = { frames: secondFrames, refusals: b.refusals };
    assert.equal(
      read(path.join(primary, 'bytes.jsonl')),
      read(path.join(secondary, 'bytes.jsonl')),
    );
    const windows = (d) =>
      read(path.join(d, 'windows.jsonl'))
        .split('\n')
        .map((line) => {
          const { id, rows, points, pages, staleRefs, staleCursors } = JSON.parse(line);
          const measured = ({ blocks, statements }) => ({ blocks, statements });
          return {
            id,
            rows: rows.map(({ prepareMs, ...row }) => row),
            points: measured(points),
            pages: measured(pages),
            staleRefs,
            staleCursors,
          };
        });
    const first = windows(primary);
    assert.equal(first.length, a.repositories.length);
    assert.deepEqual(first, windows(secondary));
  }
  assert.deepEqual(a.httpSource, b.httpSource);
  const withoutWal = ({ wal, ...checks }) => checks;
  assert.deepEqual(withoutWal(a.recoverability), withoutWal(b.recoverability));
  const rebuilt = (s) => s.rebuild.map(({ rebuildMs, ...rest }) => rest);
  assert.deepEqual(rebuilt(a), rebuilt(b));
  for (const trial of b.sessions) {
    assert.deepEqual(trial.catalog, a.sessions[0].catalog);
    assert.equal(trial.matched, a.sessions[0].matched);
    assert.equal(trial.refused, a.sessions[0].refused);
    assert.equal(trial.stale, a.sessions[0].stale);
  }
  return {
    pins: rows.length,
    transport,
    orderAndResults: hash('sha256', JSON.stringify(rows)),
    audit: b.audit,
    requests: b.endpointRequests,
    wal: b.storage.all.wal,
    rollbackWal: b.recoverability.wal,
    release: 'separate cluster, same inputs',
    sessions: b.sessions,
  };
}
module.exports = { stable, replicate, compareTransport };
if (require.main === module)
  console.log(JSON.stringify(replicate(...process.argv.slice(2)), null, 2));
