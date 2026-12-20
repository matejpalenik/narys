'use strict';
const { worker, assert, log, hash, dir, fs, budget, fail } = require('../publication/common.cjs');
const { history, workspace } = require('./control.cjs');
const { mirror } = require('./source.cjs');
const { CanonicalAnalysisRunner } = worker(
  './src/feature/architecture/application/canonical-analysis-runner.ts',
);
const { PostgresSirJobs } = worker(
  './src/feature/semantic-model/infrastructure/persistence/postgres-sir-jobs.ts',
);
const { CanonicalExtractionComponents } = worker(
  './src/feature/architecture/infrastructure/analysis/canonical-extraction-components.ts',
);
const { LocalExtractionArtifacts } = worker(
  '@narys/shared/architecture/infrastructure/analysis/local-extraction-artifacts',
);
const { ManagedSemanticFailure } = worker(
  './src/feature/semantic-model/application/managed-semantic-discovery.ts',
);
const { revisions } = require('../qualification/reference/git-input.cjs');
const { execFileSync } = require('node:child_process');

const { inventory } = require('./inventory.cjs');

const positive = process.argv[3] === 'positive';
async function workerJob({ id, n, row, data, db, writer, store, deps, source: base }, publication) {
  const started = performance.now();
  const pg = writer.db.$client;
  const space = (positive ? 'active' : 'job') + id;
  const { repository, revision } = data.origin;
  const [owner, name] = repository.split('/');
  const { repo } = JSON.parse(fs.readFileSync(process.env.STUDY_TARGET, 'utf8'));
  if (!n) await workspace(pg, space, data.origin);
  else
    assert.equal(
      execFileSync(
        'git',
        ['--no-replace-objects', '--no-lazy-fetch', '-C', repo, 'rev-parse', revision + '^1'],
        { encoding: 'utf8' },
      ).trim(),
      revisions[n - 1],
    );
  // Feed only checked first-parent frontiers at the upstream scan boundary.
  await pg.query(
    `insert into merge_scan(workspace_id,frontier,next_scan_at) values ($1,$2,0)
 on conflict (workspace_id) do update set frontier=excluded.frontier`,
    [space, revision],
  );
  const shadow = publication?.({ id, n, workspace: space, store, writer, base });
  const jobs = new PostgresSirJobs(writer.db, shadow?.store ?? store);
  await jobs.synchronize(
    { id: space, repository, revision: revisions[0] },
    Date.parse(data.startedAt),
  );
  const current = await jobs.claim(space, Date.now());
  assert.equal(current?.revision, revision);
  assert.equal(await jobs.claim(space, Date.now()), undefined);
  const run = {
    workspaceId: space,
    runId: space + '/' + revision,
    source: {
      branch: 'main',
      commit: revision,
      sourceCodeRepository: {
        id: repository,
        owner,
        name,
        url: 'https://github.com/' + repository,
      },
    },
  };
  const artifacts = new LocalExtractionArtifacts(dir + '/artifacts');
  const source = mirror(run, artifacts);
  const components = await CanonicalExtractionComponents.load(process.cwd());
  let structural,
    acceptedStructure,
    accepted,
    authorizations = 0,
    files,
    publicationError;
  const authorize = async (r, signal) => {
    signal.throwIfAborted();
    assert.deepEqual(r, run);
    const query = await pg.query(
      'select 1 from architecture_workspace where id=$1 and repository_id=$2 and tracked_branch=$3',
      [space, repository, r.source.branch],
    );
    assert.equal(query.rowCount, 1);
    authorizations++;
  };
  const runner = new CanonicalAnalysisRunner({
    ...deps,
    structure(...args) {
      const draft = deps.structure(...args);
      files = args[1].size;
      structural = draft.candidate().snapshotId;
      if (shadow) acceptedStructure = draft.candidate();
      return draft;
    },
    source,
    investigation: components.investigation(source),
    artifacts,
    authorize,
    model: positive ? 'offline-manifest-control' : 'offline',
    sessions: positive
      ? require('./session.cjs').offline()
      : {
          async start() {
            throw new ManagedSemanticFailure({
              operation: 'session-creation',
              certainty: 'rejected',
              code: 'offline-qualification',
            });
          },
        },
    jobs: {
      submitting: jobs.submitting.bind(jobs),
      renew: jobs.renew.bind(jobs),
      fail: jobs.fail.bind(jobs),
      defer: jobs.defer.bind(jobs),
      async publish(...args) {
        try {
          if (shadow) await shadow.publish(jobs, args, acceptedStructure);
          else await jobs.publish(...args);
        } catch (e) {
          publicationError = e;
          throw e;
        }
        const s = args[1].serialize();
        accepted = {
          snapshot: s.snapshotId,
          lanes: inventory(s),
          retained: args[6].entries().length,
        };
      },
    },
  });
  await runner.advance(current, run, new AbortController().signal);
  if (positive) {
    assert.equal((await db.store.activeSnapshotId(space, budget({}))).kind, 'failed');
    assert.equal(await jobs.claim(space, Date.now()), undefined);
    await new Promise((resolve) => setTimeout(resolve, 5100));
    const resumed = await jobs.claim(space, Date.now());
    assert(resumed?.receipt && resumed.submission, 'no durable receipt');
    assert.equal(resumed.revision, revision);
    assert.notEqual(current.token, resumed.token);
    assert.equal(await jobs.renew(current, Date.now()), false);
    await runner.advance(resumed, run, new AbortController().signal);
  }
  if (publicationError) throw publicationError;
  const result = (
    await pg.query(
      `select state,snapshot_id,failure,outcome_json from sir_worker_job where workspace_id=$1 and revision_identifier=$2`,
      [space, revision],
    )
  ).rows[0];
  const active = await db.store.activeSnapshotId(space, budget({}));
  const output = {
    id,
    n,
    revision,
    state: result.state,
    failure: result.failure,
    files,
    authorizations,
    structural,
    structuralMatches: structural === (base?.stage.pin.snapshot ?? row.proof.snapshotId),
    active: active.kind,
    ms: Math.round(performance.now() - started),
  };
  if (result.state !== 'complete') {
    log(output);
    throw Error('worker did not complete');
  }
  assert.equal(result.snapshot_id, accepted.snapshot);
  const { eligibility, evidence, extraction } = result.outcome_json;
  if (positive) {
    assert.equal(evidence.findings?.bound, 1, 'expected a bound proposal');
    assert.equal(eligibility, 'eligible');
    assert.deepEqual(active, { kind: 'ready', value: accepted.snapshot });
  } else {
    assert.equal(evidence.provider.code, 'offline-qualification');
    assert.equal(eligibility, 'withheld');
    assert.equal(active.kind, 'failed');
  }
  assert(authorizations >= 2);
  const artifactsChecked = [];
  for (const digest of [
    evidence.inventory.digest,
    evidence.sourceScope.digest,
    evidence.coverageDigest,
    evidence.findings?.digest,
    evidence.findings?.bindingDigest,
  ]) {
    if (!digest) continue;
    await artifacts.read(digest);
    artifactsChecked.push(digest);
  }
  const readable = await db.store.resolve(space, accepted.snapshot, budget({}));
  assert.equal(readable.kind, 'ready');
  log({
    ...output,
    ...accepted,
    ...(shadow && { native: shadow.observations() }),
    eligibility,
    phase: extraction.phase,
    artifactsChecked,
    historical: readable.kind,
  });
}
function execute(publication, ports) {
  return history(
    process.argv[2],
    (context) => workerJob(context, publication),
    positive ? 1 : undefined,
    ports,
  );
}
if (require.main === module) execute().catch(fail);
module.exports = { execute };
