'use strict';
// A separate positive control. Rebuild the proposal from the worker's saved
// artifacts and a newly decoded compact base. Never sign a changed base.
const { worker, assert, dir, hash, web, log, fail } = require('../publication/common.cjs');
const { sirPins } = worker('@narys/semantic-model/domain/generated/sir-pins');
const { SirDraft } = require('../qualification/reference/baseline/env.cjs');
const { connect, config, decode } = require('../independent/database.cjs');
const { key } = require('../independent/publication.cjs');
const { open, transport } = require('../independent/reader.cjs');
const { restore } = require('../qualification/reference/reader.cjs');
const { acquired, validators } = require('../qualification/reference/identity.cjs');
const { lines } = require('./control.cjs');
const { inputs, resolved, install } = require('./bind.cjs');
const { inventory } = require('./inventory.cjs');
const { excerpts } = require('./evidence.cjs');
const { LocalExtractionArtifacts } = worker(
  '@narys/shared/architecture/infrastructure/analysis/local-extraction-artifacts',
);
const { SemanticBindingService, SemanticFindingsContract } = worker(
  './src/feature/semantic-model/index.ts',
);
const { RetainedSourceEvidence } = worker('@narys/semantic-model/domain/retained-source-evidence');

async function contribution(view, runs, job, workspace) {
  const { input } = require('../qualification/reference/git-input.cjs');
  const data = input(job.revision);
  const { source } = acquired(data);
  const { tsRun, extra } = runs;
  const structural = SirDraft.deterministic(restore({ ...view, run: tsRun }).body).candidate();
  assert.equal(structural.snapshotId, job.structural);
  const artifacts = new LocalExtractionArtifacts(dir + '/artifacts');
  assert.equal(job.artifactsChecked.length, 5);
  const raw = await artifacts.read(job.artifactsChecked[3]);
  const runId = workspace + '/' + job.revision;
  const { deps, close } = await validators(data);
  try {
    const identity = { runId, federationSha256: sirPins.federationSha256 };
    const artifact = SemanticFindingsContract.decode(raw, identity);
    const binder = new SemanticBindingService({
      origin: view.origin,
      source,
      structure: structural,
      producer: extra,
      investigable: deps.investigable,
      workflowEvidence: deps.workflowEvidence(view.origin, source),
    });
    const bound = binder.bind(artifact);
    const dispositions = JSON.parse(await artifacts.read(job.artifactsChecked[4]));
    assert.equal(dispositions.findingsDigest, job.artifactsChecked[3]);
    assert.deepEqual(JSON.parse(JSON.stringify(bound.dispositions)), dispositions.dispositions);
    const candidate = bound.draft.candidate();
    assert.equal(candidate.snapshotId, job.snapshot, 'replayed worker snapshot');
    assert.deepEqual(inventory(candidate), job.lanes);
    const prior = new Set(structural.records.map((r) => r.id));
    const records = candidate.records.filter((r) => !prior.has(r.id));
    assert(records.some((r) => r.kind === 'System'));
    assert(records.every((r) => ['System', 'SourceSpan', 'AnalysisGap'].includes(r.kind)));
    const added = new Set(records.map((r) => r.id));
    const coverage = candidate.coverage.filter((c) => c.analysis === 'semantics');
    const facts = candidate.provenance.facts.filter((f) => added.has(f.subjectId));
    const originals = candidate.provenance.facts.filter((f) => !added.has(f.subjectId));
    // Reconciliation emits the single-valued predicates last. Compare every
    // original assertion including its ordered supports, retaining duplicates.
    const sorted = (xs) => xs.map((row) => hash(JSON.stringify(row))).sort();
    assert.deepEqual(sorted(originals), sorted(structural.provenance.facts));
    // Neither a new link nor an edit to a base assertion can enter this reader.
    const original = inventory({
      ...candidate,
      records: candidate.records.filter((r) => prior.has(r.id)),
      coverage: candidate.coverage.filter((c) => c.analysis !== 'semantics'),
      provenance: {
        ...candidate.provenance,
        runs: structural.provenance.runs,
        facts: structural.provenance.facts,
      },
    });
    assert.deepEqual(original, inventory(structural));
    assert.deepEqual(candidate.ontology, structural.ontology);
    const cited = RetainedSourceEvidence.capture(candidate, source)
      .entries()
      .filter((x) => added.has(x.spanId));
    const extraBytes = cited.map(({ spanId, bytes, excerptSha256 }) => ({
      spanId,
      data: Buffer.from(bytes).toString('base64'),
      excerptSha256,
    }));
    assert.equal(extraBytes.length, records.filter((r) => r.kind === 'SourceSpan').length);
    return { runs: candidate.provenance.runs, gaps: [], records, coverage, facts, extraBytes };
  } finally {
    close();
  }
}

function extended(view, p) {
  const spans = new Map(p.records.filter((r) => r.kind === 'SourceSpan').map((r) => [r.id, r]));
  const additions = new Map(p.extraBytes.map((x) => [x.spanId, Buffer.from(x.data, 'base64')]));
  return {
    origin: view.origin,
    *kept() {
      yield* view.kept();
      yield* spans.keys();
    },
    decode: { record: (k) => spans.get(k) ?? view.decode.record(k) },
    excerpt: (k) => additions.get(k) ?? view.excerpt(k),
  };
}
async function run(id, accept = install) {
  const space = 'w' + id,
    workspace = 'active' + id;
  const [job] = lines(dir + '/active-' + id + '.jsonl');
  const db = await connect(config(dir)),
    app = await web(),
    authority = key(dir);
  try {
    const pin = decode(
      authority,
      (await db.query('select * from compact.pin where n=$1 and space=$2', [job.n, space])).rows[0],
    );
    assert.equal(pin.revision, job.revision);
    const blocks = new Map(
      (
        await db.query('select key,v,first_n from compact.block where space=$1 and first_n<=$2', [
          space,
          job.n,
        ])
      ).rows.map((b) => [b.key.toString('hex'), b]),
    );
    const view = open(
      transport(
        {
          get: (_p, k, aux) => {
            assert(!aux);
            return blocks.get(k.toString('hex'));
          },
        },
        pin,
      ),
      job.n,
      { maxMemo: 32768 },
    );
    const target = await resolved(app, workspace, job.snapshot);
    assert.deepEqual(target.origins, [pin.origin]);
    await assert.rejects(inputs(app, target, pin.run), { name: 'AssertionError' });
    const extra = await contribution(
      view,
      await inputs(app, target, pin.run, 'codex'),
      job,
      workspace,
    );
    const proof = await excerpts(app.pool, target.seal, extended(view, extra));
    assert.equal(proof.count, job.retained);
    const bytes = await accept(
      db,
      {
        version: 1,
        space,
        workspace,
        snapshot: job.snapshot,
        base: pin.snapshot,
        target,
        root: pin.root,
        revision: pin.revision,
        originalRun: pin.run.id,
        ...extra,
      },
      authority,
      view,
      job,
    );
    log({
      id,
      revision: job.revision,
      snapshot: job.snapshot,
      base: pin.snapshot,
      proof,
      bytes,
      gapOnly: 'rejected',
      added: extra.records.map((r) => r.kind),
      extraEvidence: extra.extraBytes.map((x) => x.excerptSha256),
    });
  } finally {
    await app.connection.close();
    await db.end();
  }
}
module.exports = { run };
if (require.main === module)
  run(process.argv[2]).catch((e) => {
    fail(e);
    console.error(e.message.slice(0, 255));
  });
