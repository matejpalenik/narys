import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const root = resolve(process.argv[2] ?? process.cwd());
const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(process.argv[3] ?? join(here, '..'));
const failure = JSON.parse(await readFile(join(here, '../artifacts/failed-run.json'), 'utf8'));
const { revision, repository, branch, workspace } = failure;
const modelRoot = 'apps/narys/src/feature/semantic-model';
const architecture = 'apps/narys/src/feature/architecture';
const load = (path) => import(pathToFileURL(join(root, path)).href);
const [
  { CanonicalAnalysisRunner },
  { GitTreePath },
  { ManagedSirSession },
  { PinnedOntologyRelease },
  { SirSemanticBoundaries },
  { SirFactProposalSchema },
  { SirSnapshotSchema },
  { CanonicalIdentity },
  { SirProjection },
  { ProjectionWire },
] = await Promise.all([
  load(`${architecture}/infrastructure/runtime/canonical-analysis-runner.ts`),
  load(`${architecture}/domain/git-tree-path.ts`),
  load(`${modelRoot}/infrastructure/inference/managed-sir-session.ts`),
  load(`${modelRoot}/infrastructure/ontology/pinned-ontology-release.ts`),
  load(`${modelRoot}/domain/sir-semantic-boundaries.ts`),
  load(`${modelRoot}/infrastructure/serialization/sir-fact-proposal-schema.ts`),
  load(`${modelRoot}/infrastructure/serialization/sir-snapshot-schema.ts`),
  load(`${modelRoot}/domain/canonical-identity.ts`),
  load(`${modelRoot}/application/projection/sir-projection.ts`),
  load(`${modelRoot}/infrastructure/serialization/projection-wire.ts`),
]);

const exportJson = async (path, value) => {
  const file = join(out, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(value, null, 2) + '\n');
};
const git = (...args) => execFileSync('git', ['-C', root, ...args]);
const tree = git('ls-tree', '-r', '-t', '--full-tree', '-z', revision);
const entries = [];
const byPath = new Map();
for (let start = 0; start < tree.length;) {
  const end = tree.indexOf(0, start);
  const entry = tree.subarray(start, end);
  const separator = entry.indexOf(9);
  const [mode, , objectId] = entry.subarray(0, separator).toString('ascii').split(' ');
  const path = GitTreePath.fromBytes(entry.subarray(separator + 1));
  entries.push({ path, mode, objectId });
  byPath.set(path, objectId);
  start = end + 1;
}
const [owner, name] = repository.split('/');
const run = {
  workspaceId: workspace,
  runId: `${workspace}/${revision}`,
  source: { sourceCodeRepository: { id: repository, owner, name, url: `https://github.com/${repository}` }, branch, commit: revision },
};
const job = { workspaceId: workspace, revision, createdAt: failure.createdAtMs, receipt: null, submission: null, generation: 1 };
const signal = new AbortController().signal;
const readFileFromGit = async ({ path }) => {
  const object = byPath.get(path.value);
  return object === undefined ? undefined : git('cat-file', 'blob', object);
};
const source = { inventory: async () => '0'.repeat(64), readInventory: async () => entries, readFile: readFileFromGit };
const release = await PinnedOntologyRelease.load(join(root, 'docs/ontology'));
const staging = {};
const stopped = new Error('Review replay stopped at the local provider double');
let inputFiles;
const localProviderDouble = {
  beta: { agents: { sessions: { async *list() {}, async create() { throw stopped; } } } },
  files: { async create({ file }) {
    const path = file.path;
    file.destroy();
    staging.tarBytes = (await stat(path)).size;
    const gzip = spawn('gzip', ['-6', '-c', path], { stdio: ['ignore', 'pipe', 'inherit'] });
    const exit = once(gzip, 'exit');
    let bytes = 0;
    for await (const chunk of gzip.stdout) bytes += chunk.length;
    assert.equal((await exit)[0], 0);
    staging.gzipBytes = bytes;
    return { id: 'local-review-double', bytes: staging.tarBytes };
  } },
};
const model = failure.declaredModel;
const transport = new ManagedSirSession(localProviderDouble, { model, spendLimitCents: failure.spendLimitUsdCents });
const runner = new CanonicalAnalysisRunner({
  root, release, model, source, authorize: async () => {},
  jobs: { submitting(_job, fingerprint) { staging.submissionDigest = fingerprint; } },
  sessions: { async start(input, requestSignal) {
    inputFiles = input.files;
    return transport.start(input, requestSignal);
  } },
});
const started = performance.now();
await assert.rejects(() => runner.advance(job, run, signal), (error) => error === stopped);
assert(inputFiles);
const stagingElapsedMs = Math.round(performance.now() - started);
const decodeStarted = performance.now();
const schema = new SirSnapshotSchema();
const candidate = schema.decode(Buffer.from(inputFiles.get('inputs/structural-sir/snapshot.json')).toString());
const schemaDecodeMs = Math.round(performance.now() - decodeStarted);
const archiveMatches = staging.tarBytes === failure.observedUploadedTarBytes;
const fingerprintMatches = staging.submissionDigest === failure.submissionDigest;
const majorBytes = (array) => array.reduce((sum, item) => sum + Buffer.byteLength(JSON.stringify(item)), Math.max(0, array.length - 1) + 2);
const increment = (map, key, value = 1) => { map[key] = (map[key] ?? 0) + value; };
const recordKinds = {};
const associationKinds = {};
const predicateCounts = {};
const factsBySubjectKind = {};
const byId = new Map(candidate.records.map((record) => [record.id, record]));
let supports = 0;
let supportEvidenceReferences = 0;
const factFieldBytes = { subjectIds: 0, predicates: 0, objects: 0, supports: 0 };
for (const record of candidate.records) increment(recordKinds, record.kind);
for (const association of candidate.associations) increment(associationKinds, association.kind);
for (const fact of candidate.provenance.facts) {
  increment(predicateCounts, fact.predicateIri);
  const kind = byId.get(fact.subjectId)?.kind ?? 'unknown';
  const current = factsBySubjectKind[kind] ??= { count: 0, memberBytesPlusSeparator: 0 };
  current.count++;
  current.memberBytesPlusSeparator += 1 + Buffer.byteLength(JSON.stringify(fact));
  factFieldBytes.subjectIds += Buffer.byteLength(fact.subjectId);
  factFieldBytes.predicates += Buffer.byteLength(fact.predicateIri);
  factFieldBytes.objects += Buffer.byteLength(JSON.stringify(fact.object));
  factFieldBytes.supports += Buffer.byteLength(JSON.stringify(fact.supports));
}
for (const witness of [...candidate.provenance.facts, ...candidate.provenance.associations]) {
  supports += witness.supports.length;
  for (const support of witness.supports) supportEvidenceReferences += support.evidenceIds.length;
}
const majorSections = Object.fromEntries(Object.entries(candidate).map(([field, value]) => [
  field, Array.isArray(value) ? { count: value.length, bytes: majorBytes(value) }
    : field === 'provenance' ? { bytes: majorBytes(value.runs) + majorBytes(value.facts) + majorBytes(value.associations) + Buffer.byteLength('{"runs":,"facts":,"associations":}'),
      runs: value.runs.length, assertions: value.facts.length, associationWitnesses: value.associations.length,
      factsBytes: majorBytes(value.facts), associationWitnessesBytes: majorBytes(value.associations), supports, supportEvidenceReferences }
      : { bytes: Buffer.byteLength(JSON.stringify(value)) },
]));
const packageGroups = {};
const generatedInputBytes = {};
for (const [path, bytes] of inputFiles) {
  const category = path.startsWith('source/') ? 'repositorySource'
    : path.startsWith('inputs/structural-sir/') ? 'structuralSIR'
    : path.startsWith('inputs/tasks/') ? 'taskAndSchema'
    : path.startsWith('inputs/ontology/') ? 'ontologyAndMappings'
    : path.startsWith('capabilities/') ? 'extractionSkill' : 'inventoryAndRun';
  const group = packageGroups[category] ??= { files: 0, bytes: 0 };
  group.files++;
  group.bytes += bytes.byteLength;
  if (category !== 'repositorySource') generatedInputBytes[path] = bytes.byteLength;
}
await exportJson('measurements/structural-replay.json', {
  evidence: 'Current production classes with pinned local Git source and an in-process OpenAI transport double. No network or publication.',
  analyzedRevision: revision, structuralSnapshotId: candidate.snapshotId, staging, archiveMatches, fingerprintMatches,
  stagingElapsedMs, schemaDecodeMs, packageGroups, generatedInputBytes, structuralSIRBytes: inputFiles.get('inputs/structural-sir/snapshot.json').byteLength,
  majorSections, recordKinds, associationKinds, predicateCounts, factsBySubjectKind, factFieldBytes,
  nodeVersion: process.version,
});
const readInput = (path) => JSON.parse(Buffer.from(inputFiles.get(path)).toString());
await exportJson('artifacts/repository-inventory.json', readInput('inputs/inventory.json'));
await exportJson('artifacts/run-manifest.json', readInput('inputs/run.json'));
const taskFromArchive = readInput('inputs/tasks/describeSoftware.json');
const { handles, ...taskGrant } = taskFromArchive;
await exportJson('artifacts/describeSoftware.task-grant.json', taskGrant);
await exportJson('artifacts/describeSoftware.proposal.schema.json', readInput('inputs/tasks/describeSoftware.schema.json'));

const workerPath = 'apps/narys/src/feature/architecture/infrastructure/runtime/analysis-worker-runtime.ts';
const evidence = (record) => record?.evidenceIds?.map((id) => byId.get(id)).find((item) => item?.kind === 'SourceSpan');
const worker = candidate.records.find((row) => row.kind === 'Callable' && row.callableName === 'runWorkspaceWorkerOnce' && evidence(row)?.path === workerPath);
const call = candidate.records.find((row) => row.kind === 'CallSite' && evidence(row)?.path === workerPath &&
  byId.get(row.targetReferenceId)?.writtenReferenceText === 'WorkerEnvironmentParser.parse');
assert(worker && call);
const ref = byId.get(call.targetReferenceId);
const binding = candidate.records.find((row) => row.kind === 'TargetBinding' && row.referenceId === ref.id);
assert(binding);
const callee = byId.get(binding.callableId);
const structuralRoot = candidate.records.find((row) => row.kind === 'Sequence' && row.placement?.kind === 'root' && row.ownerId === worker.id);
const stageCandidates = candidate.records.filter((row) => row.kind === 'Callable' && [
  'submit', 'POST', 'create', 'setup', 'upsert', 'claim', 'runWorkspaceWorkerOnce', 'target',
].includes(row.callableName) && /workspaces.*setup|workspace-setup|workspace-configuration|analysis-worker|managed-codex/.test(evidence(row)?.path ?? ''));
const sample = new Map();
for (const row of [worker, call, ref, binding, callee, structuralRoot, ...stageCandidates]) {
  if (!row) continue;
  sample.set(row.id, row);
  for (const id of row.evidenceIds) if (byId.has(id)) sample.set(id, byId.get(id));
}
sample.set(candidate.sourceRevisionId, byId.get(candidate.sourceRevisionId));
const facts = candidate.provenance.facts.filter((fact) => sample.has(fact.subjectId));
const associations = candidate.associations.filter((association) => sample.has(association.sourceId) || sample.has(association.targetId));
const associationIds = new Set(associations.map((association) => association.id));
const witnesses = candidate.provenance.associations.filter((entry) => associationIds.has(entry.associationId));
const detached = new Set();
const addReference = (value) => {
  if (typeof value === 'string') {
    if (byId.has(value) && !sample.has(value)) detached.add(value);
  } else if (Array.isArray(value)) {
    for (const item of value) addReference(item);
  } else if (value !== null && typeof value === 'object') {
    for (const nested of Object.values(value)) addReference(nested);
  }
};
addReference([...sample.values()]);
addReference(facts);
addReference(associations);
addReference(witnesses);
const snippets = [];
for (const row of sample.values()) {
  if (row?.kind !== 'SourceSpan') continue;
  const bytes = Buffer.from(inputFiles.get(`source/${row.path}`));
  const excerpt = bytes.subarray(row.startByte, row.endByteExclusive);
  if (excerpt.length <= 2048) snippets.push({ evidenceId: row.id, excerptSha256: CanonicalIdentity.sha256(excerpt), excerpt: excerpt.toString('utf8') });
  const destination = join(out, 'artifacts/pinned-source', row.path);
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, bytes);
}
await exportJson('artifacts/narys-structural-slice.json', {
  evidence: 'Read-only excerpts of a deterministic structural snapshot. The slice is not a standalone admissible Snapshot.',
  schemaVersion: candidate.schemaVersion, snapshotId: candidate.snapshotId, sourceRevisionId: candidate.sourceRevisionId, ontology: candidate.ontology,
  records: [...sample.values()], associations, provenance: { runs: candidate.provenance.runs, assertions: facts, associationWitnesses: witnesses },
  coverage: candidate.coverage.filter((item) => sample.has(item.subjectId)),
  externalReferenceIndex: [...detached].sort().map((id) => { const row = byId.get(id); return { id, kind: row.kind, label: row.descriptiveName, evidence: evidence(row)?.id }; }),
  snippets,
});
const allowedRecords = handles.records.filter((record) => sample.has(record.recordId));
const allowedEvidence = new Set(allowedRecords.flatMap((record) => record.evidenceHandles));
await exportJson('artifacts/selected-handles.json', {
  evidence: 'Excerpt of the exact task handle maps. The task grant and generated schema are provided in full.',
  records: allowedRecords,
  evidenceByHandle: Object.fromEntries(Object.entries(handles.evidence).filter(([id]) => allowedEvidence.has(id))),
});
const workerGrant = allowedRecords.find((row) => row.recordId === worker.id);
assert(workerGrant && workerGrant.evidenceHandles.length > 0);
const accepted = {
  taskId: taskGrant.taskId,
  proposals: [{ kind: 'assertLiteral', subjectHandle: workerGrant.handle, predicateIri: taskGrant.literals[0].iri,
    value: worker.descriptiveName, contextHandle: null, evidenceHandles: [workerGrant.evidenceHandles[0]] }],
};
const rejected = { ...accepted, proposals: [{ kind: 'assertAssociation', associationKind: 'DependsOn',
  sourceHandle: workerGrant.handle, targetHandle: workerGrant.handle, contextHandle: null,
  evidenceHandles: [workerGrant.evidenceHandles[0]] }] };
const proposalDecoder = new SirFactProposalSchema();
const decoded = proposalDecoder.decode(taskGrant, accepted);
let schemaRejection;
try { proposalDecoder.decode(taskGrant, rejected); } catch (error) {
  schemaRejection = { name: error.name, message: error.message, violatedKeywords: [...new Set(error.violations?.map((entry) => entry.keyword))] };
}
assert(schemaRejection);
const operationSlot = taskGrant.slots.find(({ anchor, kinds }) => anchor === workerGrant.handle && kinds.includes('Operation'));
const otherGrant = allowedRecords.find((row) => row.recordId === callee.id);
assert(operationSlot && otherGrant && otherGrant.evidenceHandles.length > 0);
const allocationProbe = {
  kind: 'proposeRecord', handle: operationSlot.handle, recordKind: 'Operation', anchorHandle: operationSlot.anchor,
  contextHandle: null, evidenceHandles: [workerGrant.evidenceHandles[0]],
};
const wrongWitness = { ...allocationProbe, evidenceHandles: [otherGrant.evidenceHandles[0]] };
proposalDecoder.decode(taskGrant, { taskId: taskGrant.taskId, proposals: [allocationProbe, wrongWitness] });
const boundaries = new SirSemanticBoundaries(candidate, new Map(handles.records.map(({ handle, recordId }) => [handle, byId.get(recordId)])));
const witnessIds = (proposal) => proposal.evidenceHandles.map((handle) => handles.evidence[handle]);
const allocation = boundaries.allocate(allocationProbe, witnessIds(allocationProbe));
let witnessRejection;
try { boundaries.allocate(wrongWitness, witnessIds(wrongWitness)); } catch (error) {
  witnessRejection = { name: error.name, message: error.message };
}
assert(witnessRejection);
await exportJson('artifacts/proposals.probes.json', {
  evidence: 'Locally authored probes against the exact generated production grant and domain allocation using real pinned subject/evidence handles. No Codex output and no snapshot admission claim.',
  schemaAccepted: decoded, schemaRejected: { proposal: rejected, diagnostic: schemaRejection },
  domainAllocationAccepted: { proposal: allocationProbe, record: allocation.record, derivedImplementation: boundaries.implementation(allocation) },
  schemaValidDomainAllocationRejected: { proposal: wrongWitness, diagnostic: witnessRejection },
});
const sceneFixture = JSON.parse(await readFile(join(root, 'docs/design/projection/contract/fixtures/service-capabilities.scene.json'), 'utf8'));
const result = new ProjectionWire().scene(new SirProjection(candidate, 'fixture').scene({
  ...sceneFixture.request,
  mode: 'control-flow',
  scope: { ...sceneFixture.request.scope, snapshotId: candidate.snapshotId, anchor: { kind: 'record', recordId: binding.callableId },
    lens: 'referenced-target', perspective: 'behaviour',
    route: [{ kind: 'referenced-target', fromId: call.id, toId: binding.callableId, supportIds: [binding.id] }] },
}));
await exportJson('projection-analysis/local-replay-reference.scene.json', result);
console.log(JSON.stringify({ archiveMatches, fingerprintMatches, stagingElapsedMs, schemaDecodeMs, recordCount: candidate.records.length, projectionKind: result.kind, sliceRecords: sample.size }));
