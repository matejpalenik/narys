// Offline observations for ../architectural-discovery.md. Includes negative
// controls for membership, unchecked contracts and misleading interpretations.
// Run via pnpm --filter @narys/app exec node --import tsx as documented.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const load = createRequire(resolve(repo, 'apps/narys/package.json'));
const { CanonicalIdentity: Id } = load('@narys/semantic-model/domain/canonical-identity');
const { EvidenceRevisions, PinnedEvidence } = load('@narys/semantic-model/domain/source-evidence');
const { CanonicalExtractionComponents } = load(
  '../worker/src/feature/architecture/infrastructure/analysis/canonical-extraction-components.ts',
);
const { CanonicalSemanticAdmission } = load(
  '../worker/src/feature/architecture/application/canonical-semantic-admission.ts',
);
const { FirstMapEligibility } = load(
  '../worker/src/feature/semantic-model/application/canonical-analysis-jobs.ts',
);
const { ExtractionRun } = load('../worker/src/feature/semantic-model/domain/extraction-run.ts');
const { SEMANTIC_FINDINGS_VERSION } = load(
  '../worker/src/feature/semantic-model/contract/semantic-findings-contract.ts',
);
const { SirWorkspaceReads } = load(
  './src/feature/semantic-model/application/projection/sir-workspace-reads.ts',
);
const { SirProjection, WorkflowAccess } = load('@narys/projection/engine');
const { SirInspector } = load('@narys/projection/inspector');
const { ScopedProjectionWire } = load('@narys/projection/scoped-wire');
const { ProjectionWire } = load('@narys/projection/wire');
const { InMemoryStructureFacts } = load('@narys/projection/in-memory-structure-facts');
const { StructureReadBudget, VerifiedStructureFacts } = load(
  '@narys/projection/structural-projection-read',
);
const pins = load('@narys/projection/scoped-policy-pins.json');
const wire = new ScopedProjectionWire();
const jena =
  process.env.NARYS_JENA_BIN ||
  parseEnv(readFileSync(resolve(repo, 'apps/narys/.env.local'), 'utf8')).NARYS_JENA_BIN;
assert(jena, 'Set NARYS_JENA_BIN to the configured Jena bin directory.');
const components = await CanonicalExtractionComponents.load(repo);
const startedAt = '2026-12-15T00:00:00Z';
const signal = new AbortController().signal;
const deps = components.admission({ jena, signal });
const admission = new CanonicalSemanticAdmission({
  ...deps,
  model: 'controlled-offline',
  artifacts: { write: async (bytes) => Id.sha256(bytes) },
});
const budget = () =>
  new StructureReadBudget({
    statements: 500,
    items: 60000,
    bytes: 10000000,
    timeoutMs: 10000,
    rows: 16000,
  });
const records = (s, kind) => s.records.filter((x) => x.kind === kind);
const named = (s, name) => {
  const hits = s.records.filter((x) => x.descriptiveName === name);
  assert.equal(hits.length, 1, name);
  return hits[0];
};

// Local byte inventory and authored proposal replace Git transport and hosted generation.
// Use the actual staging policy, typed binding, schema, Jena and re-derivation checks.
async function replay(name, files, findings) {
  const source = new Map(
    Object.entries(files)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([p, b]) => [p, Buffer.from(b)]),
  );
  const entries = [...source].map(([path, b]) => ({
    path,
    mode: '100644',
    objectId: createHash('sha1')
      .update('blob ' + b.length + '\0')
      .update(b)
      .digest('hex'),
  }));
  const inventory = Id.sha256(Id.serialize(entries));
  const origin = { repository: 'offline/' + name, revision: 'sha256:' + inventory };
  const runId = 'offline/' + name,
    workspaceId = 'offline';
  const run = {
    runId,
    workspaceId,
    source: { sourceCodeRepository: { id: origin.repository }, commit: origin.revision },
  };
  const prepared = await components
    .investigation({ readFile: async ({ path }) => source.get(path.value) })
    .prepare({ run, inventory, entries, signal });
  assert.equal(prepared.kind, 'ready');
  const extraction = ExtractionRun.start({
    runId,
    workspaceId,
    origin,
    publicationGeneration: null,
  });
  extraction.beginInventory();
  extraction.completeInventory(inventory);
  extraction.beginStructuralAnalysis();
  const draft = deps.structure(
    origin,
    prepared.source,
    startedAt,
    entries.map((e) => e.path),
    prepared.scope.planned,
  );
  const raw = draft.candidate();
  extraction.completeStructuralAnalysis(raw.snapshotId.split(':').at(-1));
  extraction.beginSemanticEnrichment();
  const bytes = Buffer.from(
    JSON.stringify({
      version: SEMANTIC_FINDINGS_VERSION,
      ...prepared.identity,
      ontologySelection: [],
      findings,
    }),
  );
  const rec = await admission.reconcile(
    { kind: 'completed', findings: bytes },
    prepared,
    draft,
    extraction,
    { origin, startedAt, fingerprint: Id.sha256(bytes) },
  );
  assert(rec.artifact, 'Envelope unexpectedly rejected');
  const sealed = await admission.admit(rec.draft, rec.reproduce, prepared, extraction, origin);
  const s = sealed.serialize();
  const eligible = FirstMapEligibility.eligible(s, {
    extraction: extraction.status(),
    evidence: {
      ...rec.evidence,
      plannedScopes: prepared.scope.planned,
      inventory: { digest: inventory, trackedEntries: entries.length },
    },
  });
  console.log(name, s.snapshotId, {
    eligible,
    scopes: rec.evidence.scopes,
    dispositions: rec.dispositions.map((x) => [x.id, x.status, x.reason]),
  });
  return {
    s,
    raw,
    eligible,
    prepared,
    origin,
    dispositions: rec.dispositions,
    scopes: rec.evidence.scopes,
  };
}

async function initial({ s, origin, prepared }) {
  const reads = new SirWorkspaceReads(
    new ProjectionWire(),
    { active: () => s, find: () => s, rememberScene: () => {}, sceneRequest: () => undefined },
    'offline',
    async () => ({ id: Id.sha256(origin.revision), trackedPaths: new Set(prepared.source.keys()) }),
  );
  const v = await reads.initial({
    workspaceId: 'offline',
    repositoryId: origin.repository,
    sessionId: 'offline',
    userId: 'offline',
    role: 'viewer',
    bootstrapMaintainer: false,
    repositoryVerifiedAt: 0,
    sessionExpiresAt: Number.MAX_SAFE_INTEGER,
  });
  console.log(
    'Complete workspace selection',
    v.request.scope.lens,
    v.nodes?.map((x) => x.label) ?? v.page.entries.map((x) => x.label),
  );
  return v;
}

// Compare the same scoped request on the full snapshot and bounded in-memory facts.
async function scene(s, anchor, lens = 'structure') {
  const request = wire.request({
    schemaVersion: pins.version,
    scope: {
      snapshotId: s.snapshotId,
      anchor: { kind: 'record', recordId: anchor.id },
      lens,
      perspective: lens === 'implementations' ? 'implementation' : 'architecture',
      context: { kind: 'contextless' },
      route: [],
      policyVersion: pins.version,
      policyDigest: pins.policyDigest,
    },
    mode: 'architecture',
    detail: 'overview',
    budget: { maxPrimary: 128, maxNodes: 256, maxEdges: 512 },
    expandedNodeIds: [],
  });
  const render = (input) =>
    wire.scene(SirProjection.forScopedRequest(input, request, 'fixture').scene(request));
  const full = render(s);
  const control = budget();
  const facts = await VerifiedStructureFacts.collect(
    new InMemoryStructureFacts(s, control),
    request,
    control,
  );
  assert.equal(facts.kind, 'ready', facts.reason);
  assert.deepEqual(render(facts.value), full);
  assert.equal(full.kind, 'graph');
  console.log(
    'Scoped',
    anchor.descriptiveName,
    lens,
    full.nodes.map((n) => [n.label, n.identity]),
    full.edges.map((e) => e.family),
  );
  return full;
}

const line = (path, startLine, endLine = startLine) => ({
  path,
  range: { kind: 'lines', startLine, endLine },
});
const ref = (id) => ({ kind: 'finding', id });
const anchor = (path, symbol, first, last = first) => ({
  ...line(path, first, last),
  kind: 'callable',
  qualifiedSymbol: symbol,
});
const moduleAt = (path, last) => ({ ...line(path, 1, last), kind: 'module' });
const common = (id, kind, name, evidence) => ({
  id,
  kind,
  name,
  purpose: name,
  evidence,
  basis: 'inferred',
});
const component = (id, name, evidence, members) => ({
  ...common(id, 'responsibility', name, evidence),
  scope: ref('root'),
  members,
});
const role = (anchor, role = 'owner') => ({ role, anchor });
const capability = (id, name, evidence, exposedBy, entries, implementations) => ({
  ...common(id, 'capability', name, evidence),
  exposedBy: ref(exposedBy),
  entries,
  implementations,
});

// The interpretation signal and source-byte verification answer different questions.
function inspect({ s, origin, prepared }, v, title) {
  const node = v.nodes.find((n) => n.label === title && n.identity === 'primary');
  const record = named(s, title);
  assert.equal(node.primaryId, record.id);
  const evidence = new PinnedEvidence(
    EvidenceRevisions.create(origin, []),
    CanonicalSemanticAdmission.reader(origin, prepared.source),
  );
  const inspector = new SirInspector(s, v, evidence);
  const params = {
    schemaVersion: v.schemaVersion,
    snapshotId: s.snapshotId,
    sceneId: v.sceneId,
    selection: { kind: 'node', id: node.id },
  };
  let meta;
  const checked = (result) =>
    wire.inspection({ ...result, resultId: 'result:' + Id.sha256(Id.serialize(v)) });
  checked(inspector.inspect({ ...params, section: 'overview' }, (x) => (meta = x)));
  assert(meta.interpretedLabel && meta.descriptionAssertionId);
  const request = {
    ...params,
    section: 'source',
    citation: { kind: 'record', recordId: record.id },
    evidenceId: record.evidenceIds[0],
  };
  const { data } = checked(inspector.inspect(request));
  assert.equal(data.status, 'verified');
  assert.throws(() => inspector.inspect({ ...request, sceneId: 'stale' }));
  console.log('Inferred', title, 'verified source', data.location.path, data.location.startLine);
}

// One shared participant, two owners of separate modules. Vary only the claims.
{
  const p = 'src/tariff.ts',
    q = 'src/report.ts',
    z = 'src/math.ts';
  const files = {
    [p]: "import { round } from './math'\nexport function quote(n:number){ return round(n * 2) }\n",
    [q]: "import { round } from './math'\nexport function report(n:number){ return round(n) }\n",
    [z]: 'export function round(n:number){ return Math.round(n) }\n',
  };
  const root = common('root', 'system-purpose', 'Rates', [line(p, 1, 2), line(q, 1, 2)]);
  const quote = anchor(p, 'quote', 2),
    reporting = anchor(q, 'report', 2),
    round = anchor(z, 'round', 1);
  const tariff = component(
    'tariff',
    'Pricing',
    [line(p, 1, 2)],
    [role(moduleAt(p, 2)), role(round, 'participant')],
  );
  const report = component(
    'report',
    'Reporting',
    [line(q, 1, 2)],
    [role(moduleAt(q, 2)), role(round, 'participant')],
  );
  const cap = capability('estimate', 'Estimate price', [line(p, 2)], 'tariff', [quote], [quote]);
  const claims = [root, tariff, report, cap];

  const normal = await replay('rates', files, claims);
  const shared = normal.s.associations.filter((x) => x.kind === 'ComponentParticipation');
  assert.equal(shared.length, 2);
  assert.equal(new Set(shared.map((x) => x.targetId)).size, 1);
  const structure = await scene(normal.s, named(normal.s, 'Pricing'));
  assert(!structure.nodes.some((node) => node.primaryId === shared[0].targetId));
  await scene(normal.s, named(normal.s, 'Estimate price'), 'implementations');
  const mis = {
    ...tariff,
    name: 'Email delivery',
    purpose: 'Delivers notifications to recipients.',
    evidence: [line(q, 1, 2)],
  };
  const invented = {
    ...cap,
    name: 'Charge a customer',
    purpose: 'Charges a card and commits a payment.',
    inputs: [line('missing.ts', 9)],
    outcomes: [line('missing.ts', 17)],
  };
  const misplaced = await replay('rates', files, [root, mis, report, invented]);
  assert(misplaced.eligible);
  assert.equal(
    misplaced.dispositions.find((x) => x.id === mis.id).reason,
    'responsibility-members-unconfirmed',
  );
  assert.equal(misplaced.dispositions.find((x) => x.id === cap.id).status, 'withheld');
  assert.deepEqual(
    records(misplaced.s, 'Component').map((item) => item.descriptiveName),
    [report.name],
  );
  assert.equal(records(misplaced.s, 'Operation').length, 0);
  assert.equal(
    records(misplaced.s, 'AnalysisGap').some(
      (gap) => gap.reason === 'responsibility-members-unconfirmed',
    ),
    true,
  );
  assert(
    !(await scene(misplaced.s, named(misplaced.s, 'Rates'))).nodes.some(
      (node) => node.label === mis.name,
    ),
  );

  // With valid member evidence the description is still an inference. It
  // cannot establish a contract or prove payment execution.
  const falseClaims = await replay('rates', files, [
    root,
    { ...mis, evidence: tariff.evidence },
    report,
    invented,
  ]);
  assert(falseClaims.eligible);
  assert.equal(named(falseClaims.s, invented.name).id, named(normal.s, cap.name).id);
  assert.equal(named(falseClaims.s, invented.name).semanticDescription, invented.purpose);
  assert(
    !falseClaims.s.associations.some((a) =>
      ['OperationHasInput', 'OperationHasOutcome'].includes(a.kind),
    ),
  );
  assert.deepEqual(
    records(falseClaims.s, 'AnalysisGap')
      .filter((gap) => gap.subjectId === named(falseClaims.s, invented.name).id)
      .map((gap) => gap.reason)
      .sort(),
    ['capability-input-unresolved', 'capability-outcome-unresolved'],
  );
  inspect(falseClaims, await scene(falseClaims.s, named(falseClaims.s, 'Rates')), mis.name);
  inspect(
    falseClaims,
    await scene(falseClaims.s, named(falseClaims.s, mis.name), 'capabilities'),
    invented.name,
  );
  const wrong = await replay('rates', files, [
    root,
    tariff,
    report,
    { ...cap, implementations: [reporting] },
  ]);
  assert.equal(records(wrong.s, 'Operation').length, 0);
  assert.equal(wrong.dispositions.find((x) => x.id === cap.id).status, 'withheld');
  const ownShared = (claim) => ({ ...claim, members: [claim.members[0], role(round)] });
  const conflict = await replay('rates', files, [root, ownShared(tariff), ownShared(report), cap]);
  assert.equal(
    conflict.dispositions.filter((x) => x.reason === 'conflicting-structural-ownership').length,
    2,
  );
  assert.equal(
    conflict.dispositions.find((x) => x.id === cap.id).reason,
    'dependent-finding-withheld',
  );
  const systems = await replay('rates', files, [
    root,
    { ...root, id: 'other', name: 'Payments', purpose: 'Charges invoices', evidence: [line(q, 2)] },
    tariff,
    report,
    cap,
  ]);
  assert.equal(records(systems.s, 'System').length, 1);
  assert(records(systems.s, 'AnalysisGap').some((x) => x.reason === 'conflicting-semantic-values'));
}

// A registered route and an inferred operation with a shared entry.
{
  const route = 'src/app/api/rates/route.ts',
    service = 'src/prices.ts';
  const ex = {
    [route]:
      "import { quote } from '../../../prices'\nexport async function GET(){ return Response.json(quote()) }\n",
    [service]: 'export function quote(){ return 12 }\n',
    'package.json': '{"name":"prices","dependencies":{"next":"16"}}',
  };
  const ctx = common('root', 'system-purpose', 'Catalog', [line(route, 1, 2), line(service, 1)]);
  const mod = component(
    'module',
    'Pricing',
    [line(route, 1, 2), line(service, 1)],
    [role(moduleAt(route, 2)), role(moduleAt(service, 1))],
  );
  const get = anchor(route, 'GET', 2),
    impl = anchor(service, 'quote', 1);
  const op = capability(
    'estimate',
    'Estimate price',
    [line(route, 2), line(service, 1)],
    'module',
    [get],
    [impl],
  );
  const batch = await replay('catalog', ex, [ctx, mod, op]);
  assert.equal(records(batch.raw, 'Operation').length, 1);
  assert.equal(records(batch.s, 'Operation').length, 2);
  const legacy = await initial(batch);
  const scoped = await scene(batch.s, named(batch.s, 'Catalog'));
  assert(legacy.nodes.some((n) => n.label === 'GET /api/rates'));
  assert(!scoped.nodes.some((n) => n.label === 'GET /api/rates'));
  await scene(batch.s, named(batch.s, 'GET /api/rates'), 'implementations');
  await scene(batch.s, named(batch.s, 'Estimate price'), 'implementations');
  const loose = await replay('catalog', ex, [ctx, { ...mod, scope: undefined }, op]);
  await initial(loose);
  assert.equal((await scene(loose.s, named(loose.s, 'Catalog'))).nodes.length, 1);
  const empty = await replay('catalog', ex, []);
  assert(!empty.eligible);
  assert.equal((await initial(empty)).request.scope.lens, 'capabilities');
}

// Equal method and address, distinct registrations. Only one project is cited.
{
  const apps = ['apps/catalog', 'apps/invoices'];
  const trees = Object.fromEntries(
    apps.flatMap((folder) => [
      [folder + '/package.json', '{"dependencies":{"next":"16"}}'],
      [
        folder + '/app/api/status/route.ts',
        'export async function GET(){return Response.json({ready:true})}\n',
      ],
    ]),
  );
  const first = 'apps/catalog/app/api/status/route.ts';
  const src = {
    ...trees,
    'narys.toml': 'projects = ["apps/catalog","apps/invoices"]',
    'other/index.ts': 'export const x = 1',
    '.narysignore': 'unused.txt',
    'unused.txt': 'excluded',
    'README.md': 'overview',
  };
  const root = common('root', 'system-purpose', 'Status tools', [line(first, 1)]);
  const batch = await replay('two-apps', src, [root]);
  assert(batch.eligible);
  assert.deepEqual(
    batch.scopes.map((item) => item.result),
    ['checked', 'gap'],
  );
  assert(!batch.prepared.source.has('other/index.ts') && !batch.prepared.source.has('unused.txt'));
  assert(batch.prepared.source.has('README.md'));
  assert.equal((await initial(batch)).request.scope.lens, 'workspace-index');
  const appsFound = records(batch.s, 'Application');
  assert.equal(appsFound.length, 2);
  const operations = new Set();
  for (const app of appsFound) {
    const view = await scene(batch.s, app, 'capabilities');
    const targets = view.nodes.filter(
      (n) => n.identity === 'primary' && n.label === 'GET /api/status',
    );
    assert.equal(targets.length, 1);
    const link = batch.s.associations.find(
      (a) => a.kind === 'ImplementedBy' && a.sourceId === targets[0].primaryId,
    );
    const callable = batch.s.records.find((r) => r.id === link.targetId);
    assert(
      batch.s.records.some(
        (r) =>
          callable.evidenceIds.includes(r.id) &&
          r.path === app.descriptiveName + '/app/api/status/route.ts',
      ),
    );
    operations.add(targets[0].primaryId);
  }
  assert.equal(operations.size, 2);
}

// Compare the entry and the deeper implementing callable in the existing SQL example.
{
  const folder = resolve(repo, 'apps/storybook/fixtures/warehouse/src');
  const files = Object.fromEntries(
    readdirSync(folder)
      .sort()
      .filter((f) => f.endsWith('.ts'))
      .map((f) => ['src/' + f, readFileSync(resolve(folder, f))]),
  );
  const main = 'src/reconcile.ts',
    access = 'src/stock.ts';
  const start = anchor(main, 'reconcile', 3, 7),
    target = anchor(access, 'recount', 11, 13);
  const citations = [line(main, 3, 7), line(access, 11, 13)];
  const system = common('root', 'system-purpose', 'Inventory', citations);
  const comp = component('inventory', 'Stock adjustments', citations, [
    role(start),
    role(target, 'participant'),
  ]);
  const cap = capability('adjust', 'Reconcile stock', citations, 'inventory', [start], [target]);
  const relation = {
    id: 'claimed',
    kind: 'qualified-relationship',
    basis: 'inferred',
    evidence: citations,
    relationship: {
      kind: 'data-write',
      subject: ref('adjust'),
      resource: line('src/store.ts', 5),
      operation: line(access, 12),
    },
  };
  const { s, dispositions } = await replay('warehouse', files, [system, comp, cap, relation]);
  assert.equal(
    dispositions.find((x) => x.id === relation.id).reason,
    'relationship-witness-not-established',
  );
  await scene(s, named(s, cap.name), 'implementations');
  for (const label of ['reconcile', cap.name]) {
    const q = {
      snapshotId: s.snapshotId,
      targetId: named(s, label).id,
      context: { kind: 'contextless' },
    };
    const full = WorkflowAccess.project(s, q);
    const work = budget();
    const read = await WorkflowAccess.read(new InMemoryStructureFacts(s, work), q, work);
    assert.equal(read.kind, 'ready', read.reason);
    assert.deepEqual(read.value, full);
    const entry = label === 'reconcile';
    const guards = full.writes.flatMap((w) => w.steps.flatMap((k) => k.guards));
    assert.equal(full.rootId, named(s, entry ? 'reconcile' : 'recount').id);
    assert.deepEqual(
      full.reads.map((r) => r.tableName),
      entry ? ['stock'] : [],
    );
    assert.deepEqual(
      full.writes.map((w) => [w.action, w.tableName]),
      [['update', 'stock']],
    );
    assert.equal(guards.length, entry ? 1 : 0);
    console.log(label, {
      reads: full.reads.length,
      writes: full.writes.length,
      guards: guards.length,
      incomplete: full.incomplete,
    });
  }
}
