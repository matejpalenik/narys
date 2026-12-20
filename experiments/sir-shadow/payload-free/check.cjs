'use strict';
// Recompute normalized answer commitments independently from the frozen
// comparison. Only raw record and provenance sets have unordered semantics.
const { hash } = require('node:crypto');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { pins } = require('../independent/worker.cjs');
const dir = process.argv[2] ?? __dirname + '/results';
const prev = __dirname + '/../native-worker/results';
const read = (folder, file) =>
  fs
    .readFileSync(folder + '/' + file, 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
const prior = read(prev, 'pins.jsonl'),
  controls = read(prev, 'controls.jsonl'),
  receipts = read(prev, 'publications.jsonl');
const count = pins.length,
  rounds = count * 10;
function verify(records, checks) {
  assert.equal(records.length, rounds);
  assert.equal(prior.length, rounds);
  assert.equal(receipts.length, count + rounds);
  assert.equal(checks.httpPerReader, rounds);
  assert.equal(checks.browserPerReader, 3 * count);
  const samples = { primary: [], shadow: [] };
  const reordered = { primary: 0, shadow: 0 };
  let differentOrder = 0;
  let questions = 0,
    unserved = 0,
    retained = 0,
    windows = 0,
    pages = 0,
    sites = 0,
    evidence = 0;
  function validate(measurement, ref, app, worker, positive) {
    const { id, n, revision } = ref;
    questions += app.questions.length;
    unserved += app.questions.filter((q) => q[1] === 'unserved').length;
    const sets = app.questions.filter((q) => ['records', 'provenance'].includes(q[0]));
    for (const [i, q] of sets.entries()) {
      for (const [arm, column] of [
        ['primary', 3],
        ['shadow', 8],
      ]) {
        const fingerprint = measurement[arm].unordered[i];
        assert.match(fingerprint, /^[0-9a-f]{64}$/);
        if (fingerprint !== q[column]) reordered[arm]++;
      }
      if (measurement.primary.unordered[i] !== measurement.shadow.unordered[i]) differentOrder++;
    }
    for (const [name, index] of [
      ['primary', 2],
      ['shadow', 7],
    ]) {
      const m = measurement[name];
      assert.equal(m.unordered.length, sets.length);
      assert.equal(m.ms.length, app.questions.length);
      const observed = app.questions.map((q, i) => {
        const label = q[0],
          value = q[index],
          ms = m.ms[i];
        assert(Number.isFinite(ms) && ms >= 0);
        if (q[1] === 'unserved') {
          assert.equal(label, 'callers');
          assert.equal(m.limit.error, value);
          assert.equal(m.limit.result, 'reader-limit');
          assert.equal(m.limit.separate, true);
        } else samples[name].push(ms);
        return [label, value, q[index + (['records', 'provenance'].includes(label) ? 2 : 1)]];
      });
      const sequence = [
        String(id),
        n,
        revision,
        app.snapshot,
        worker,
        positive,
        app.current,
        app.stale,
        app.http,
        app.live,
        app.gaps?.[0],
        observed,
      ];
      assert.equal(m.result, hash('sha256', JSON.stringify(sequence)), name + ' answers');
    }
  }
  for (const [i, row] of records.entries()) {
    const ref = prior[i],
      { id, n, inventory } = row;
    assert.deepEqual([id, n, inventory.id, inventory.n], [ref.id, ref.n, ref.id, ref.n]);
    assert.deepEqual(row.source, ref.source);
    assert.equal(inventory.digest, ref.structural.digest);
    assert.equal(inventory.workers.length, n === 0 ? 2 : 1);
    for (const [k, item] of inventory.workers.entries()) {
      const p = receipts.find((x) => x.id === id && x.n === n && x.positive === (k === 1));
      assert.deepEqual(item, { positive: p.positive, snapshotId: p.snapshot, proof: p.retained });
      retained += item.proof.n;
    }
    validate(row.structural, ref, ref.structural.app, false, false);
    validate(row.worker, ref, ref.worker.app, true, false);
    if (n === 0) validate(row.eligible, ref, controls[id].positive.app, true, true);
    else assert(!row.eligible);
    assert.equal(!!row.window, !!ref.window);
    if (row.window) {
      const w = row.window;
      for (const k of [
        'id',
        'n',
        'snapshot',
        'response',
        'sites',
        'callers',
        'candidates',
        'order',
        'evidence',
        'citations',
        'pages',
      ])
        assert.equal(w[k], ref.window[k]);
      assert(w.revokedDenied && w.expiredDenied);
      windows++;
      pages += w.pages;
      sites += w.sites;
      evidence += w.evidence;
    }
  }
  const { exact, 'set-equal': sets } = checks.compare;
  assert.equal(checks.compare.unserved, unserved);
  assert.equal(questions, exact + sets + unserved);
  assert.equal(differentOrder, sets);
  const latency = {};
  for (const [arm, values] of Object.entries(samples)) {
    values.sort((a, b) => a - b);
    assert.equal(values.length, questions - unserved);
    const quantile = (q) => values[Math.ceil(q * values.length) - 1];
    latency[arm] = {
      n: values.length,
      p50: quantile(0.5),
      p95: quantile(0.95),
      p99: quantile(0.99),
    };
  }
  return {
    structural: rounds,
    worker: receipts.length,
    retained,
    questions,
    exact,
    sets,
    reordered,
    unserved,
    windows,
    pages,
    sites,
    evidence,
    latency,
  };
}
module.exports = { verify, read, prior, controls, receipts, count, rounds };
if (require.main === module) {
  const records = read(dir, 'snapshots.jsonl'),
    [checks] = read(dir, 'checks.json');
  assert.deepEqual(checks.provision, {
    keys: 2 * rounds + count,
    statuses: rounds + count,
    authorityTables: 6,
  });
  assert.deepEqual(checks.colocate, {
    pins: rounds,
    readers: count,
    scenes: 0,
    deliveryForeignKey: true,
  });
  assert.equal(checks.activation.length, count);
  assert.equal(checks.recovery.length, count);
  for (const [i, x] of [checks.before, checks.separate, checks.after].entries()) {
    assert.deepEqual(x.absent, checks.before.absent);
    assert.equal(new Set(x.absent).size, 27);
    for (const table of [
      'sir_worker_job',
      'sir_record',
      'sir_assertion',
      'sir_retained_excerpt',
      'sir_resolved_record',
    ])
      assert(x.absent.includes(table));
    assert.equal(x.clients, 2 + 2 * count);
    assert.equal(x.denied, x.clients * x.absent.length);
    assert.equal(x.disconnected, x.clients + count);
    assert.equal(x.archivedScenesDenied, count);
    assert(x.broadDenied && x.legacyDenied);
    assert(i ? x.scenes > 0 : x.scenes === 0);
  }
  for (const id of pins.keys()) {
    assert.deepEqual(checks.recovery[id], {
      id,
      history: {
        generations: 10,
        rollback: true,
        stale: 10,
        wrong: 10,
        retries: 10,
        historical: 10,
        missingPin: { headerAccepted: true, committed: false, guardRefused: true },
        revoked: true,
      },
      crossWorkspaceDenied: true,
      signedDelivery: { revoked: true, corrupt: 503, recovered: true, withheld: 409 },
    });
    assert.deepEqual(checks.activation[id], {
      id,
      activations: 10,
      historical: 10,
      worker: 10,
      eligible: true,
      withheld: true,
      corruptionRefused: true,
      behindRefused: true,
      concurrentBlocked: true,
      rollback: true,
      released: true,
    });
  }
  console.log(JSON.stringify(verify(records, checks)));
}
