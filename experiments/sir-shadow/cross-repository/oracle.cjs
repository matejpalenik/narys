'use strict';
// A fresh process for one revision. No shadow archive, expected identities
// or incremental receipts enter this process.
const { worker, assert, hash, log } = require('../qualification/reference/baseline/env.cjs');
const { createHash } = require('node:crypto');
const { fingerprint, stamp, series } = require('../qualification/reference/identity.cjs');
const { full } = require('../replica/oracle.cjs');
const { input, revisions } = require('../qualification/reference/git-input.cjs');
const { observe, fail } = require('../reuse/observe.cjs');
const { inventoryOf } = require('./inputs.cjs');
const { RetainedSourceEvidence } = worker('@narys/semantic-model/domain/retained-source-evidence');
const { TypeScriptProjects } = worker(
  './src/feature/semantic-model/infrastructure/analysis/typescript-projects.ts',
);

// Hash the producer's JSON in its original key order, one row at a time.
// The wire may exceed the size of one V8 string.
function wire(snapshot) {
  const h = createHash('sha256');
  let encoded = 0;
  const put = (text) => {
    h.update(text);
    encoded += Buffer.byteLength(text);
  };
  function object(body) {
    put('{');
    let first = true;
    for (const [name, value] of Object.entries(body)) {
      if (!first) put(',');
      first = false;
      put(JSON.stringify(name) + ':');
      if (name === 'provenance') object(value);
      else if (Array.isArray(value)) {
        put('[');
        for (const [i, row] of value.entries()) {
          if (i) put(',');
          put(JSON.stringify(row));
        }
        put(']');
      } else put(JSON.stringify(value));
    }
    put('}');
  }
  object(snapshot);
  return { digest: h.digest('hex'), encoded };
}
async function run(index) {
  const start = performance.now(),
    x = input(revisions[index]),
    acquisitionMs = performance.now() - start;
  const { problem } = inventoryOf(x);
  const select = TypeScriptProjects.select;
  let programs = 0;
  // The pinned producer constructs one program for each selected project.
  TypeScriptProjects.select = function (...args) {
    const selected = Reflect.apply(select, this, args);
    programs += selected.projects.length;
    return selected;
  };
  const measured = await observe(() => full(x)).finally(() => {
    TypeScriptProjects.select = select;
  });
  const {
    calls,
    ms,
    cpuMs,
    value: { primary, source, inputScope },
  } = measured;
  assert.equal(calls.analyses, 2);
  assert.equal(calls.admissions, 1);
  assert.equal(calls.jena, 1);
  assert(calls.schemas > 0 && calls.evidence > 0);
  const audit = performance.now(),
    peakKiB = process.resourceUsage().maxRSS;
  const snapshot = primary.serialize();
  const { snapshotId, records, associations, contexts, coverage, provenance, ...header } = snapshot;
  const parts = {
    records,
    associations,
    contexts,
    coverage,
    runs: provenance.runs,
    links: provenance.associations,
    facts: provenance.facts,
  };
  const lanes = Object.fromEntries(
    Object.entries(parts).map(([k, rows]) => [k, fingerprint(rows)]),
  );
  const retained = new Map(
    RetainedSourceEvidence.capture(snapshot, source)
      .entries()
      .map((r) => [r.spanId, r]),
  );
  const files = new Map(x.files.map((f) => [f.path, f.bytes]));
  const excerpts = createHash('sha256'),
    kept = series();
  let verified = 0,
    gaps = 0,
    modules = 0;
  for (const r of records) {
    if (r.kind === 'SourceModule') modules++;
    if (r.kind === 'AnalysisGap') gaps++;
    if (r.kind !== 'SourceSpan') continue;
    const exact = files.get(r.path).subarray(r.startByte, r.endByteExclusive);
    const digest = hash(exact);
    verified++;
    excerpts.update(r.id);
    excerpts.update(digest);
    if (retained.has(r.id)) {
      const item = retained.get(r.id);
      assert.deepEqual(item.origin, x.origin);
      assert.equal(item.revisionId, r.revisionId);
      assert(Buffer.from(item.bytes).equals(exact));
      kept.add([r.id, r.revisionId, digest]);
      retained.delete(r.id);
    }
  }
  assert.equal(retained.size, 0);
  const evidence = kept.finish();
  const proof = {
    assembly: primary.nativeId,
    snapshotId,
    lanes,
    ordered: stamp(header, lanes),
    verified,
    retained: evidence.n,
    excerpts: excerpts.digest('hex'),
  };
  const bytes = wire(snapshot);
  if (bytes.encoded < 32 * 1024 * 1024) assert.equal(bytes.digest, hash(JSON.stringify(snapshot)));
  log({
    index,
    revision: x.origin.revision,
    inputScope,
    problem,
    modules,
    gaps,
    programs,
    calls,
    ms,
    cpuMs,
    peakKiB,
    acquisitionMs,
    proof,
    evidence,
    ...bytes,
    auditMs: performance.now() - audit,
  });
}
run(Number(process.argv[2])).catch(fail);
