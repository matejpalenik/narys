'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const assert = require('node:assert/strict');
const { hash } = require('node:crypto');
const { pins } = require('./worker.cjs');
const { diff } = require('./compare.cjs');
const lines = (file) =>
  fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
const total = (list, value) => list.reduce((n, x) => n + value(x), 0);
const ms = (n) => Math.round(n * 100) / 100;
function distribution(values) {
  const ordered = [...values].sort((a, b) => a - b);
  assert(ordered.length && ordered.every(Number.isFinite));
  const at = (p) => ms(ordered[Math.ceil(p * ordered.length) - 1]);
  return { n: ordered.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) };
}
function measure(control, candidate) {
  assert.equal(candidate.entries.length, control.entries.length, 'missing request');
  assert.equal(candidate.moduleCount, control.plan.modules.length, 'wrong module count');
  assert.equal(candidate.stale, Number(candidate.n > 0), 'stale cursor check');
  const sample = { served: 0, limit: 0, invalid: 0 };
  for (const [j, x] of control.entries.entries()) {
    const y = candidate.entries[j];
    assert.equal(y.label, x.label);
    if (x.hash && x.hash === y.hash && x.status === y.status && !y.error) {
      assert.match(y.hash, /^[a-f0-9]{64}$/);
      assert(y.stats && y.stats.missingLocator === 0, 'missing route');
      for (const [k, max] of Object.entries({
        statements: 400,
        rows: 24000,
        bytes: 24 * 1024 * 1024,
        items: 48000,
      }))
        assert(y.metrics[k] <= max, k + ' exceeded');
      sample.served++;
    } else if (!x.hash && !y.hash && x.error === 'reader-limit' && y.error === x.error)
      sample.limit++;
    else sample.invalid++;
  }
  assert.equal(candidate.errors.length, sample.limit + sample.invalid);
  assert.equal(control.errors.length, sample.limit);
  assert.equal(sample.invalid, 0, 'unequal responses');
  return sample;
}
function witness(entries) {
  return hash(
    'sha256',
    JSON.stringify(
      entries.map((x) => [x.label, x.hash ?? null, x.status ?? null, x.error ?? null]),
    ),
  );
}
const group = (entries, k) =>
  entries.reduce((a, x) => {
    const label = k(x);
    a[label] = (a[label] ?? 0) + 1;
    return a;
  }, {});
function report(lab, out) {
  const files = [],
    refusals = [];
  const read = (name) => lines(path.join(lab, name));
  const audit = read('audit.json')[0],
    failure = read('recovered.log')[0];
  const rebuild = read('rebuild.jsonl');
  assert.equal(rebuild.length, 2 * pins.length);
  assert(rebuild.every((v) => v.matched));
  const endpoints = read('endpoints.jsonl');
  const browser = fs.readFileSync(path.join(lab, 'browser2.log'), 'utf8').trim().split('\n');
  const web = read('web.log');
  assert.equal(endpoints.length, 50);
  assert.equal(browser.length, pins.length);
  const perPin = [],
    perRepo = [],
    timings = [[], []],
    attempts = [[], []];
  let rollbacks;
  for (const [id, pin] of pins.entries()) {
    assert.equal(browser[id], id + ' ' + pin.tip + ' opened paged selected references returned');
    const http = web.filter((x) => x.space === 'w' + id);
    assert(http.every((x) => x.status === 200 && x.revision === pin.tip));
    assert(http.some((x) => x.kind === 'references'));
    const dir = path.join('worker', String(id));
    const qualified = read(dir + '/qualified.json')[0];
    assert.equal(
      qualified.exporter,
      hash('sha256', fs.readFileSync(require.resolve('./draft4.cjs'))),
    );
    const input = read(dir + '/inputs.jsonl'),
      writer = read(dir + '/second-writer.jsonl'),
      validation = read(dir + '/second.jsonl'),
      wire = read(dir + '/wire.jsonl');
    const published = read('ingest-' + id + '.log');
    if (id === 0) {
      rollbacks = published.shift();
      assert(rollbacks.failures);
    }
    const control = read('oracle-' + id + '.jsonl');
    const repeats = ['session1', 'session2'].map((run, k) => {
      const r = read(run + '-' + id + '.jsonl');
      const verdict = diff(control, r);
      assert.deepEqual(verdict, read(run + '-' + id + '.diff')[0]);
      timings[k].push(...r.flatMap((x) => x.entries));
      attempts[k].push(...r);
      return r;
    });
    for (const a of [input, writer, validation, wire, published, control, ...repeats])
      assert.equal(a.length, 10);
    for (const [n, x] of input.entries()) {
      const api = endpoints[10 * id + n],
        canonical = control[n],
        p = published[n],
        w = writer[n],
        v = validation[n],
        witnesses = wire[n].proof;
      for (const row of [api, p, w, v, wire[n], canonical.plan])
        assert.equal(row.revision, x.revision);
      assert.equal(canonical.plan.snapshotId, witnesses.snapshotId);
      assert.equal(qualified.rawMismatches, 0);
      assert.equal(wire[n].encoded, canonical.original.encoded);
      for (const field of ['digest', 'original', 'readback'])
        assert.equal(wire[n][field], canonical.original.digest, 'different JSON bytes');
      files.push({
        id,
        n,
        revision: x.revision,
        assembly: witnesses.assembly,
        retained: wire[n].evidence.digest,
        encoded: wire[n].encoded,
        producer: canonical.original.digest,
        streamed: wire[n].digest,
        file: wire[n].original,
        readback: wire[n].readback,
        ms: ms(wire[n].ms),
      });
      assert.equal(api.status, canonical.entries.find((r) => r.label === 'node-source').status);
      assert.equal(p.written.added, w.payloadBytes);
      if (x.kind === 'unchanged')
        assert.equal(w.visited + w.programs + w.blocks + p.written.added, 0);
      const [a, b] = repeats.map((rows) => {
        assert.equal(rows[n].n, n);
        assert.equal(rows[n].id, id);
        const result = measure(canonical, rows[n]);
        assert.equal(witness(rows[n].entries), witness(canonical.entries));
        return result;
      });
      assert.deepEqual(a, b);
      for (const [j, ref] of canonical.entries.entries()) {
        if (ref.error !== 'reader-limit') continue;
        const { statements, rows, items, bytes } = ref.metrics;
        refusals.push({
          id,
          n,
          label: ref.label,
          control: { statements, rows, items, bytes },
          sessions: repeats.map((queries) => {
            const { statements, rows, items, bytes } = queries[n].entries[j].metrics;
            return { statements, rows, items, bytes };
          }),
        });
      }
      perPin.push({
        id,
        n,
        revision: x.revision,
        kind: x.kind,
        source: x.changedSources > 0,
        snapshot: witnesses.snapshotId,
        ordered: witnesses.ordered,
        evidence: witnesses.excerpts,
        verified: witnesses.verified,
        retained: witnesses.retained,
        programs: w.programs,
        bodies: w.visited,
        writerMs: ms(w.totalMs),
        validationMs: ms(v.ms),
        prepareMs: ms(p.prepareMs),
        publishMs: ms(p.publishMs),
        core: p.written.added,
        compatibility: p.aux.added,
        manifest: p.manifest,
        wal: p.wal,
        modules: canonical.moduleCount,
        answers: witness(canonical.entries),
        ...a,
      });
    }
    const rows = perPin.filter((r) => r.id === id);
    perRepo.push({
      repository: pin.repository,
      tip: pin.tip,
      archive: qualified.archive,
      unchanged: qualified.unchanged,
      core: total(rows, (r) => r.core),
      compatibility: total(rows, (r) => r.compatibility),
      served: total(rows, (r) => r.served),
      limits: total(rows, (r) => r.limit),
      stale: 9,
      http: 40,
      browser: true,
    });
  }
  const storage = {};
  for (const kind of ['seed', 'unchanged', 'changed', 'all']) {
    const list = perPin.filter(
      (x) =>
        kind === 'all' ||
        (kind === 'changed' ? !['seed', 'unchanged'].includes(x.kind) : x.kind === kind),
    );
    storage[kind] = {
      n: list.length,
      ...Object.fromEntries(
        ['core', 'compatibility', 'manifest', 'wal', 'verified', 'retained'].map((k) => [
          k,
          total(list, (x) => x[k]),
        ]),
      ),
      ...Object.fromEntries(
        ['writerMs', 'validationMs', 'prepareMs', 'publishMs'].map((k) => [
          k,
          distribution(list.map((x) => x[k])),
        ]),
      ),
    };
  }
  assert.equal(storage.all.core, audit.inventory.block.bytes);
  assert.equal(storage.all.compatibility, audit.inventory.compat.bytes);
  assert.equal(audit.pins, perPin.length);
  const sessions = timings.map((rows, i) => {
    const ok = rows.filter((x) => x.hash),
      opens = attempts[i].filter((r) => r.n === 0).map((r) => r.entries[0]);
    const pages = ok.filter((x) => x.label === 'modules');
    return {
      catalog: group(rows, (r) => r.label + '/' + (r.status ?? r.error)),
      requests: rows.length,
      matched: ok.length,
      refused: rows.length - ok.length,
      stale: total(attempts[i], (r) => r.stale),
      latencyMs: distribution(ok.map((r) => r.ms)),
      firstOverviewMs: distribution(opens.map((x) => x.ms)),
      modulesMs: distribution(pages.map((r) => r.ms)),
      blocks: distribution(ok.map((r) => r.stats.blocks)),
      statements: distribution(ok.map((r) => r.metrics.statements)),
    };
  });
  const summary = {
    qualification: 'NO-GO',
    refusals,
    export: {
      exporter: hash('sha256', fs.readFileSync(require.resolve('./draft4.cjs'))),
      files: files.length,
      encoded: total(files, (r) => r.encoded),
      exportMs: distribution(files.map((r) => r.ms)),
    },
    repositories: perRepo,
    storage,
    audit,
    sessions,
    endpointRequests: total(endpoints, (x) => x.requests),
    httpSource: group(endpoints, (r) => r.status),
    recoverability: { ...failure, ...rollbacks },
    rebuild,
  };
  fs.mkdirSync(out, { recursive: true });
  for (const [name, v] of [
    ['summary.json', JSON.stringify(summary, null, 2)],
    ['bytes.jsonl', files.map((r) => JSON.stringify(r)).join('\n')],
    ['pins.jsonl', perPin.map((r) => JSON.stringify(r)).join('\n')],
  ]) {
    fs.writeFileSync(path.join(out, name), v + '\n', { flag: 'wx' });
  }
}
module.exports = { report, measure, distribution, witness };
if (require.main === module) report(...process.argv.slice(2));
