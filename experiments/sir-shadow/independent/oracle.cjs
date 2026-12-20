'use strict';
// Separate process. No compact code, repository-specific paths, scene IDs or
// live server capabilities. Cold published witnesses bind this fresh replay.
const { app, worker, assert, TS, fs } = require('../qualification/reference/baseline/env.cjs');
const { randomBytes, hash } = require('node:crypto');
const { acquired } = require('../qualification/reference/identity.cjs');
const {
  RecordKinds: { SqlDatabase },
} = worker('@narys/semantic-model/vocabulary');
const { budget } = require('../qualification/reference/requests.cjs');
const { input, revisions } = require('../qualification/reference/git-input.cjs');
const { oracle } = require('../replica/oracle.cjs');
const { journey } = require('./journey.cjs');
const { SirWorkspaceReads } = app(
  './src/feature/semantic-model/application/projection/sir-workspace-reads.ts',
);
const { ProjectionWire } = app('@narys/projection/wire');
const ready = (value) => ({ kind: 'ready', value });
const failed = { kind: 'failed', reason: 'unavailable' };
function workload(s, revision) {
  const { snapshotId, records, associations } = s;
  const modules = records
    .filter((r) => r.kind === 'SourceModule')
    .map((r) => r.id)
    .sort();
  const owners = new Map(),
    roots = new Set(),
    bindings = new Map();
  for (const r of records) {
    if (r.kind === 'TargetBinding') bindings.set(r.id, r);
    if (!r.ownerId) continue;
    if (r.placement?.kind === 'root') roots.add(r.ownerId);
    const v = owners.get(r.ownerId) ?? { n: 0 };
    v.n++;
    if (r.kind === 'Decision') v.branch ??= r.id;
    if (r.kind === 'MultiWaySelection') v.selection ??= r.id;
    owners.set(r.ownerId, v);
  }
  const calls = new Map();
  for (const c of records)
    if (c.kind === 'CallSite')
      for (const id of c.applicableBindingIds) {
        const b = bindings.get(id);
        if (b?.referenceId === c.targetReferenceId)
          calls.set(b.callableId, (calls.get(b.callableId) ?? 0) + 1);
      }
  const options = records
    .filter((r) => r.kind === 'Callable' && roots.has(r.id))
    .map((r) => r.id)
    .sort((a, b) => owners.get(a).n - owners.get(b).n || a.localeCompare(b));
  const decisions = options.filter((id) => owners.get(id).branch);
  const pick = decisions.length ? decisions : options;
  const body = pick[Math.floor(pick.length / 2)];
  assert(body);
  const branch = owners.get(body).branch;
  const selection = records.find((r) => r.kind === 'MultiWaySelection')?.id;
  const callee = [...calls].sort((a, b) => b[1] - a[1])[0]?.[0] ?? body;
  const choice = (items) =>
    [
      0,
      Math.floor(items.length / 2),
      items.length - 1,
      Number.parseInt(revision.slice(-8), 16) % items.length,
    ]
      .map((i) => items[i]?.id)
      .filter(Boolean);
  const sql = records.find((r) =>
    [SqlDatabase.Table, SqlDatabase.NamedRelation, SqlDatabase.View].includes(r.kind),
  )?.id;
  return {
    sql,
    snapshotId,
    revision,
    modules,
    body,
    branch,
    selection,
    callee,
    samples: [...new Set([...choice(records), body, modules[0], modules.at(-1)])].filter(Boolean),
    links: choice(associations),
  };
}
function memory(s, source, space) {
  const scenes = new Map(),
    reader = oracle({ serialize: () => s }, source);
  const { snapshotId, schemaVersion, sourceRevisionId } = s;
  const origins = s.records.filter((r) => r.kind === 'SourceRevision');
  const t = {
    snapshot: { snapshotId, schemaVersion, sourceRevisionId },
    origins,
    seal: { snapshotId, workspaceId: space, payloadVersion: '1', headerDigest: '0'.repeat(64) },
  };
  const access = {
    workspaceId: space,
    repositoryId: origins[0].repositoryIdentifier,
    userId: 'reference',
    sessionId: 'private',
    role: 'viewer',
  };
  const db = {
    activeSnapshotId: async () => ready(snapshotId),
    resolve: async (w, id) => (w === space && id === snapshotId ? ready(t) : failed),
    read: async (_, c, fn) => reader(c, fn),
    retainedExcerpt: async (_, span, c) =>
      reader(c, (_r, _c, get) => ready(get(snapshotId, span.id))),
    rememberIssued: async (_, { sceneId, request }) => {
      scenes.set(sceneId, request);
      return ready();
    },
    issuedRequest: async (w, id, scene) =>
      w === space && id === snapshotId && scenes.has(scene) ? ready(scenes.get(scene)) : failed,
  };
  const api = new SirWorkspaceReads(
    new ProjectionWire(),
    {},
    randomBytes(32).toString('hex'),
    undefined,
    db,
  );
  return {
    api,
    db,
    access,
    permission: (control = budget({})) => ({
      control,
      now: Date.now,
      authorize: async () => Date.now() + 60000,
    }),
  };
}
// The independent control alone has the complete candidate. Direct stringify
// is a third check on the frozen row-at-a-time producer for this sized corpus.
function originalBytes(snapshot) {
  const original = JSON.stringify(snapshot);
  return { digest: hash('sha256', original), encoded: Buffer.byteLength(original) };
}
async function run(id, index) {
  const cold = fs
    .readFileSync(__dirname + '/../cross-repository/results/' + id + '/cold.jsonl', 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
  for (const [n, revision] of revisions.entries()) {
    if (index !== undefined && n !== Number(index)) continue;
    global.gc?.();
    const x = input(revision);
    const { proof } = cold[n];
    assert.equal(cold[n].revision, revision);
    const draft = new TS().extract(x),
      s = draft.candidate();
    assert.equal(draft.assembly.id, proof.assembly);
    assert.equal(s.snapshotId, proof.snapshotId);
    const original = originalBytes(s);
    assert.equal(original.digest, cold[n].digest);
    assert.equal(original.encoded, cold[n].encoded);
    const source = acquired(x).source;
    const plan = workload(s, revision);
    const run = await journey(memory(s, source, 'w' + id), plan, source);
    const { first, ...data } = run;
    const stable = await require('./windows.cjs').control(s, x.origin.repository, source);
    const direct =
      process.env.NARYS_SHADOW_CALLERS === '1'
        ? require('../callers/control.cjs').control(
            s,
            source,
            plan,
            data.entries.find((e) => e.label === 'callers'),
          )
        : undefined;
    console.log(JSON.stringify({ id, n, plan, original, stable, direct, ...data }));
  }
}
run(...process.argv.slice(2)).catch((e) => {
  console.error(
    e.message.slice(0, 200),
    e.stack
      .split('\n')
      .filter((l) => l.trim().startsWith('at '))
      .slice(0, 4),
  );
  process.exitCode = 1;
});
