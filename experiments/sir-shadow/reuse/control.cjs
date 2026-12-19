'use strict';
// Deliberately isolated. The candidate cannot import this controller.
const { worker, assert, hash, fs, log } = require('../qualification/reference/baseline/env.cjs');
const { fingerprint, stamp, series } = require('../qualification/reference/identity.cjs');
const { full } = require('../replica/oracle.cjs');
const { RetainedSourceEvidence } = worker('@narys/semantic-model/domain/retained-source-evidence');
const { SirSnapshot } = worker('@narys/semantic-model/domain/sir-snapshot');
const { sample } = require('../replica/input.cjs');
const { observe, fail } = require('./observe.cjs');

async function control(index) {
  const start = performance.now();
  const generated = process.env.PROFILE === 'check';
  const { input, revisions } = generated
    ? {}
    : require('../qualification/reference/baseline/source.cjs');
  const x = generated ? sample(index) : input(revisions[index]);
  const acquisitionMs = performance.now() - start;
  const revision = x.origin.revision;
  let expected;
  if (!generated) {
    const row = JSON.parse(
      fs
        .readFileSync(process.env.E + '/previous-full.jsonl', 'utf8')
        .trim()
        .split('\n')[index],
    );
    assert.equal(row.revision, revision);
    expected = { id: row.assembly.id, snapshotId: row.snapshotId };
  }
  const measured = await observe(() => full(x, expected));
  const { primary, source, inputScope } = measured.value;
  assert(SirSnapshot.isAdmitted(primary));
  const { calls, ms, cpuMs } = measured;
  for (const n of Object.values(calls)) assert(n > 0);
  const startAudit = performance.now();
  const snapshot = primary.serialize();
  const { snapshotId, records, associations, contexts, coverage, provenance, ...header } = snapshot;
  const lanes = Object.fromEntries(
    Object.entries({
      records,
      associations,
      contexts,
      coverage,
      runs: provenance.runs,
      links: provenance.associations,
      facts: provenance.facts,
    }).map(([k, a]) => [k, fingerprint(a)]),
  );
  const ordered = stamp(header, lanes);
  const files = new Map(x.files.map((f) => [f.path, f.bytes]));
  const evidence = new Map(
    RetainedSourceEvidence.capture(snapshot, source)
      .entries()
      .map((e) => [e.spanId, e]),
  );
  const spans = series(),
    kept = series();
  const multi = {};
  for (const r of records) {
    if (r.evidenceIds?.length > 1) multi[r.kind] = (multi[r.kind] ?? 0) + 1;
    if (r.kind !== 'SourceSpan') continue;
    const exact = files.get(r.path).subarray(r.startByte, r.endByteExclusive);
    const item = [r.id, r.revisionId, hash(exact)];
    spans.add(item);
    if (evidence.has(r.id)) {
      const proof = evidence.get(r.id);
      assert.deepEqual(proof.origin, x.origin);
      assert.equal(proof.revisionId, r.revisionId);
      assert(Buffer.from(proof.bytes).equals(exact));
      kept.add(item);
      evidence.delete(r.id);
    }
  }
  assert.equal(evidence.size, 0);
  log({
    index,
    revision,
    snapshotId,
    assembly: primary.nativeId,
    inputScope,
    ordered,
    lanes,
    spans: spans.finish(),
    kept: kept.finish(),
    multi,
    acquisitionMs,
    ms,
    cpuMs,
    calls,
    auditMs: performance.now() - startAudit,
    peakKiB: process.resourceUsage().maxRSS,
  });
}
control(Number(process.argv[2])).catch(fail);
