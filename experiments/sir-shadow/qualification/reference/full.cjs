"use strict";
// This program runs in a separate process. Only this comparison program
// consults historical validation controls or constructs a public snapshot.
const {
  worker,
  app,
  TS,
  assert,
  fs,
  log,
  hash,
} = require("./baseline/env.cjs");
const { input, revisions } = require("./baseline/source.cjs");
const { SirSnapshot } = worker("@narys/semantic-model/domain/sir-snapshot");
const { RetainedSourceEvidence } = worker(
  "@narys/semantic-model/domain/retained-source-evidence",
);
const {
  acquired,
  alias,
  validators,
  operations,
  fingerprint,
} = require("./identity.cjs");
const { S, E } = process.env;
const i = Number(process.argv[2]);
async function comparison(x, d) {
  const { requests } = require("./fresh-requests.cjs");
  const { inspect } = require("./inspect.cjs");
  const { budget } = require("./requests.cjs");
  const { InMemoryStructureFacts } = app(
    "@narys/projection/in-memory-structure-facts",
  );
  const old = d.candidate(),
    snapshotId = alias(d.assembly.id);
  assert.notEqual(old.snapshotId, snapshotId);
  const snapshot = { ...old, snapshotId };
  await requests(snapshot, i);
  const cases = JSON.parse(fs.readFileSync(S + "/cases-" + i));
  const { source } = acquired(x);
  const kept = new Map(
    RetainedSourceEvidence.capture(old, source)
      .entries()
      .map((v) => [v.spanId, v]),
  );
  const retained = (scope, id) => {
    assert.equal(scope, snapshotId);
    return kept.get(id);
  };
  let active;
  const results = [];
  const oracle = new InMemoryStructureFacts(snapshot, {
    charge: (...args) => active.charge(...args),
  });
  for (const { q, status } of cases)
    if (
      status === "graph" &&
      (q.kind === "body" || q.kind === "architecture")
    ) {
      active = budget(q);
      results.push(
        ...(await inspect(oracle, active, q, {
          origin: x.origin,
          source,
          retained,
        })),
      );
    }
  return { cases: cases.length, retained: kept.size, results };
}
async function run() {
  const x = input(revisions[i]);
  const expected = fs.existsSync(E + "/previous-full.jsonl")
    ? JSON.parse(
        fs
          .readFileSync(E + "/previous-full.jsonl", "utf8")
          .trim()
          .split("\n")[i],
      )
    : null;
  const reproduce = () => {
    if (expected) {
      assert.equal(expected.revision, x.origin.revision);
      return { id: expected.assembly.id, snapshotId: expected.snapshotId };
    }
    const ref = new TS().extract(x);
    return { id: ref.assembly.id, snapshotId: ref.candidate().snapshotId };
  };
  const authority = reproduce();
  global.gc?.();
  const t = performance.now(),
    source = acquired(x),
    { deps, close } = await validators(x);
  const start = performance.now(),
    d = new TS().extract(x),
    s = d.candidate(),
    extracted = performance.now();
  let schemaMs = 0,
    ontologyMs = 0;
  const verifier = {
    async verifyGraph(graph) {
      const t = performance.now();
      await deps.ontology.verifyGraph(graph);
      ontologyMs = performance.now() - t;
    },
  };
  try {
    const grant = await SirSnapshot.admitNative(
      d,
      authority.id,
      source,
      verifier,
      {
        validate: (candidate) => {
          const t = performance.now();
          deps.validate(candidate, d);
          schemaMs = performance.now() - t;
        },
        reproduce: () => authority,
      },
    );
    assert(SirSnapshot.isAdmitted(grant));
    assert.equal(grant.nativeId, authority.id);
    const report = {
      index: i,
      revision: x.origin.revision,
      assembly: d.assembly.id,
      legacy: s.snapshotId,
      snapshotId: alias(d.assembly.id),
      ms: performance.now() - t,
      peakKiB: process.resourceUsage().maxRSS,
      extractMs: extracted - start,
      setupMs: start - t,
      schemaMs,
      ontologyMs,
      ontology: operations(deps.ontology),
    };
    close();
    const lanes = {
      records: fingerprint(s.records),
      associations: fingerprint(s.associations),
      contexts: fingerprint(s.contexts),
      coverage: fingerprint(s.coverage),
      runs: fingerprint(s.provenance.runs),
      links: fingerprint(s.provenance.associations),
      facts: fingerprint(s.provenance.facts),
    };
    if (expected)
      for (const [k, v] of Object.entries(lanes))
        assert.deepEqual(v, expected.stats[k]);
    log({ ...report, lanes, ...(await comparison(x, d)) });
  } finally {
    close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
