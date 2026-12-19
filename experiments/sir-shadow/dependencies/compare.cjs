'use strict';
// A separate invocation with a fresh compiler, unscoped Jena and ordinary
// retention supplies the truth for every generated edit.
const { worker, assert, log, TS, hash } = require('../qualification/reference/baseline/env.cjs');
const { acquired, fingerprint, series } = require('../qualification/reference/identity.cjs');
const { CanonicalExtractionComponents } = worker(
  './src/feature/architecture/infrastructure/analysis/canonical-extraction-components.ts',
);
const { SirSnapshot } = worker('@narys/semantic-model/domain/sir-snapshot');
const { RetainedSourceEvidence } = worker('@narys/semantic-model/domain/retained-source-evidence');
const { observe, fail } = require('../reuse/observe.cjs');
const { replay } = require('../reuse/audit.cjs');
const { settings, commit, lookup } = require('../reuse/study.cjs');
const { reuse } = require('../reuse/reuse.cjs');
const { cases } = require('./cases.cjs');
const { Session, bind } = require('./session.cjs');

async function independent(x) {
  const clean = new TS().extract(x);
  const c = await CanonicalExtractionComponents.load(process.cwd());
  const deps = c.admission({ jena: process.env.NARYS_JENA_BIN });
  const source = acquired(x);
  const primary = await SirSnapshot.admitNative(clean, clean.assembly.id, source, deps.ontology, {
    validate: (s) => deps.validate(s, clean),
    reproduce: () => {
      const d = new TS().extract(x);
      return { id: d.assembly.id, snapshotId: d.candidate().snapshotId };
    },
  });
  assert.equal(deps.ontology.checks.reused.length, 0);
  assert.equal(deps.ontology.shapeChecks.local, undefined);
  const s = primary.serialize(),
    p = s.provenance;
  const kept = new Map(
    RetainedSourceEvidence.capture(s, source.source)
      .entries()
      .map((v) => [v.spanId, v]),
  );
  const spans = series(),
    retained = series();
  for (const r of s.records) {
    if (r.kind !== 'SourceSpan') continue;
    const bytes = source.source.read(x.origin, r.path).subarray(r.startByte, r.endByteExclusive);
    const item = [r.id, r.revisionId, hash(bytes)];
    spans.add(item);
    const v = kept.get(r.id);
    if (v) {
      assert.deepEqual(v.origin, x.origin);
      assert.equal(v.revisionId, r.revisionId);
      assert(Buffer.from(v.bytes).equals(bytes));
      retained.add(item);
      kept.delete(r.id);
    }
  }
  assert.equal(kept.size, 0);
  const lanes = Object.fromEntries(
    Object.entries({
      records: s.records,
      associations: s.associations,
      contexts: s.contexts,
      coverage: s.coverage,
      runs: p.runs,
      links: p.associations,
      facts: p.facts,
    }).map(([k, a]) => [k, fingerprint(a)]),
  );
  const records = new Map(s.records.map((r) => [r.id, r]));
  const targets = s.records
    .filter((r) => r.kind === 'TargetBinding')
    .map((r) => records.get(records.get(r.callableId).evidenceIds[0]).path);
  return {
    assembly: primary.nativeId,
    snapshotId: s.snapshotId,
    lanes,
    spans: spans.finish(),
    kept: retained.finish(),
    targets,
  };
}
async function run() {
  const rows = cases();
  const options = bind(await settings(rows[0].x));
  const cache = reuse(options),
    session = new Session();
  try {
    for (const [index, { name, x }] of rows.entries()) {
      const { value: c, ms: controlMs } = await observe(() => independent(x));
      const { value, calls, ms } = await observe(() =>
        session.run(options, x, {
          lookup,
          index,
          authority: () => ({ id: c.assembly, snapshotId: c.snapshotId }),
        }),
      );
      const { selected, metrics } = value;
      assert.equal(selected.kind, 'full');
      const actual = cache.read(x, selected.receipt, (v) => replay(v, x));
      for (const field of ['assembly', 'snapshotId', 'lanes', 'spans', 'kept'])
        assert.deepEqual(actual[field], c[field], field);
      assert.equal(metrics.ranges.total, c.kept.n);
      assert.equal(calls.bodies, metrics.body.built);
      commit(index, selected);
      const uses = (path) => c.targets.filter((p) => p === path).length;
      log({
        name,
        index,
        ms,
        controlMs,
        calls,
        metrics,
        primary: c.snapshotId,
        ordered: actual.ordered,
        spans: c.spans.n,
        kept: c.kept.n,
        port: uses('port.ts'),
        other: uses('other.ts'),
        provider: uses('provider.ts'),
      });
    }
  } finally {
    session.close();
  }
}
run().catch(fail);
