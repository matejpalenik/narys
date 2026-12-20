'use strict';
// A single authorized history. SQLite is writer scratch. Only a staged packet
// from this run can enter the job's transaction.
const path = require('node:path');
const { fs, dir, assert, hash } = require('../publication/common.cjs');
const { Builder } = require('../assembly/build.cjs');
const { release } = require('../reuse/scope.cjs');
const { Blocks } = require('../qualification/reference/blocks.cjs');
const { open } = require('../qualification/reference/reader.cjs');
const { lanes } = require('../qualification/reference/lanes.cjs');
const { reduce } = require('../qualification/reference/reduce.cjs');
const { readNative } = require('../qualification/reference/receipt.cjs');
const { binding } = require('../qualification/reference/binding.cjs');
const { scope, stamp } = require('../qualification/reference/identity.cjs');
const { packBase } = require('../independent/bundle.cjs');
const { key } = require('../independent/publication.cjs');
const { seal, decode } = require('../independent/database.cjs');
const { excerpts } = require('../native-worker/base.cjs');
const { retainedProof } = require('../native-worker/delta.cjs');
const signer = path.join(dir, '../signer');
const elapsed = (start) => Math.round(performance.now() - start);

// Capture only successful inserts. A builder rollback also rolls back the
// journal. No per-revision comparison against every existing block.
function beginDelta(archive, n) {
  const db = new Blocks(archive, true);
  try {
    if (!n)
      db.db.exec(`create table emitted(k blob not null);
   create trigger emit after insert on blocks begin insert into emitted(k) values(new.k); end`);
    else db.db.exec('delete from emitted');
  } finally {
    db.close();
  }
}
function keysFor(db) {
  return Buffer.concat(
    db
      .prepare('select k from emitted order by rowid')
      .all()
      .map((row) => row.k),
  );
}

function buildPacket({ builder, work, id, environment }, x, n, parent) {
  const start = performance.now();
  beginDelta(builder.dir, n);
  const row = builder.add(x);
  assert.equal(row.index, n);
  assert.equal(row.revision, x.origin.revision);
  const view = open(builder.dir, n, { privateView: true, maxMemo: 32768 });
  let packet;
  try {
    const native = readNative(view.db, n);
    const { root, revision, indexRoot, run, m } = native;
    assert.equal(root, row.root);
    assert.equal(indexRoot, row.indexRoot);
    assert(!m.contexts, 'unsupported structural context');
    const { meta, source: origin } = lanes(view, x);
    assert.equal(origin.kind, 'SourceRevision');
    assert.equal(origin.repositoryIdentifier, x.origin.repository);
    assert.equal(origin.revisionIdentifier, revision);
    const { run: observed, ...header } = meta;
    assert.deepEqual(run, observed);
    // Preserve the draft.4 identity from the closed compact content. The
    // reducer streams the seven ordered collections and checks source bytes.
    const proofStart = performance.now();
    const scratch = fs.mkdtempSync(work + '/proof-');
    let proof;
    try {
      proof = reduce(x, scratch, view);
    } finally {
      fs.rmSync(scratch, { recursive: true });
    }
    const { stats, assembly, sortBytes } = proof;
    const { records, associations, contexts, coverage, runs, links, facts } = stats;
    const ordered = stamp(header, {
      records,
      associations,
      contexts,
      coverage,
      runs,
      links,
      facts,
    });
    const retained = retainedProof(excerpts(view));
    assert.equal(proof.retained.n, retained.n);
    const input = scope(x),
      bound = binding(native, n);
    const proofMs = elapsed(proofStart);
    const identity = { space: 'w' + id, n, revision, snapshot: stats.snapshotId, parent };
    const policy = 'source-worker/1';
    const fields = {
      format: 1,
      root,
      indexRoot,
      run,
      origin,
      version: m.schemaVersion,
      release: environment.code,
      input,
      binding: bound,
      assembly: assembly.id,
      ordered,
      evidence: stats.excerpts,
      policy,
      receipt: hash(
        JSON.stringify([policy, environment, input, bound, ordered, retained, assembly.id]),
      ),
    };
    packet = packBase({
      view,
      identity,
      keys: keysFor(view.db.db),
      row,
      cacheDir: work + '/index-' + n,
      signer,
      start: performance.now(),
      fields,
      entryCount: records.n + associations.n,
    });
    const pin = decode(key(dir), { ...identity, ...packet.signed });
    const stage = { version: 'prepared-base/1', pin, binding: hash(packet.signed.body), retained };
    const metrics = {
      id,
      n,
      revision,
      snapshot: pin.snapshot,
      root,
      indexRoot,
      ordered,
      input,
      blocks: row.blocks,
      payloadBytes: row.payloadBytes,
      reuse: row.reuse,
      programs: row.programs,
      visited: row.visited,
      built: row.built,
      skipped: row.skipped,
      archiveBytes: row.archiveBytes,
      sortBytes,
      analysisMs: Math.round(row.ms),
      proofMs,
      indexMs: Math.round(packet.metrics.prepareMs),
      indexEntries: packet.metrics.compatEntries,
      sourceMs: elapsed(start),
      peakKiB: process.resourceUsage().maxRSS,
    };
    return { stage, packet, metrics };
  } catch (e) {
    if (packet) packet.close();
    else view.db.close();
    throw e;
  }
}
async function producer(id, repository, revisions) {
  const start = performance.now();
  const environment = await release();
  const work = fs.mkdtempSync(dir + '/worker/' + id + '/build-');
  const builder = new Builder(work, {
    environment,
    workspace: 'w' + id,
    generation: '1',
    authorize: (o) => o.repository === repository && revisions.includes(o.revision),
  });
  const setupMs = elapsed(start);
  return {
    produce(data, n) {
      assert.equal(data.origin.repository, repository);
      assert.equal(data.origin.revision, revisions[n]);
      const item = buildPacket(
        { builder, work, id, environment },
        data,
        n,
        n ? revisions[n - 1] : null,
      );
      item.metrics.setupMs = n ? 0 : setupMs;
      return item;
    },
    close() {
      builder.close();
    },
  };
}
// Retain a signed commitment for the eligible repeat and post-commit audit.
// It is created only after the actual publication has completed.
function record(id, stage, metrics) {
  const { body, signature } = seal(signer, stage);
  fs.writeFileSync(
    dir + '/base-' + id + '-' + stage.pin.n + '.json',
    JSON.stringify({ body, signature: signature.toString('base64') }),
    { flag: 'wx', mode: 0o600 },
  );
  fs.appendFileSync(dir + '/source-' + id + '.jsonl', JSON.stringify(metrics) + '\n', {
    mode: 0o600,
  });
}
module.exports = { producer, record, beginDelta, keysFor };
