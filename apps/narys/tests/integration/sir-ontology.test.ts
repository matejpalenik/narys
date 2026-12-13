import { PostgresTestDatabase } from '../support/postgres-test-database';
import { sql } from 'drizzle-orm';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ProjectionScene } from '@narys/projection/model';
import { SirWorkspaceReads } from '../../src/feature/semantic-model/application/projection/sir-workspace-reads';
import { SemanticBindingService } from '../../../worker/src/feature/semantic-model/application/semantic-binding';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { SirRdfStatements } from '@narys/semantic-model/domain/sir-rdf-statements';
import { SirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import { JenaSirOntology } from '../../../worker/src/feature/semantic-model/infrastructure/ontology/jena-sir-ontology';
import { PinnedOntologyRelease } from '../../../worker/src/feature/semantic-model/infrastructure/ontology/pinned-ontology-release';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { TypeScriptSqlHandoffs } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sql-handoffs';
import { PostgresSirStore } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-store';
import { ProjectionWire } from '@narys/projection/wire';
import { SemanticFindingsContract } from '../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { AssociationKinds, ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';
import { WorkHandoffFixture } from '../support/work-handoff-fixture';

const { NARYS_JENA_BIN, NARYS_SIR_ONTOLOGY_DIR } = process.env;
const golden = new URL(import.meta.resolve('@narys/semantic-model/fixtures/bank-account.sir.json'));
const fixture = new SirSnapshotSchema().decode(readFileSync(golden, 'utf8'));
describe.skipIf(!NARYS_JENA_BIN || !NARYS_SIR_ONTOLOGY_DIR)('Jena SIR ontology admission', () => {
  it('admits a browser action, mutation dispatch and receiving registration in one source-backed snapshot', async () => {
    if (!NARYS_JENA_BIN || !NARYS_SIR_ONTOLOGY_DIR)
      throw new Error('Missing Jena verification paths');
    const files = new Map([
      [
        'package.json',
        Buffer.from('{"dependencies":{"next":"16.0.0","@tanstack/react-query":"5.108.4"}}'),
      ],
      [
        'app/page.tsx',
        Buffer.from(
          [
            '"use client";',
            'import { useMutation } from "@tanstack/react-query";',
            'export default function Page() {',
            '  const command = useMutation({ mutationFn: () => fetch("/api/jobs", { method: "POST" }) });',
            '  return <Panel confirm={() => { command.mutate(); }} />;',
            '}',
            'function Panel({ confirm }: { confirm: () => void }) {',
            '  return <Frame tone="quiet"><form onSubmit={(event) => {',
            '    event.preventDefault();',
            '    confirm();',
            '  }} /></Frame>;',
            '}',
            'function Frame({ tone, ...props }: { tone: string; children?: unknown }) {',
            '  return <article data-tone={tone} {...props} />;',
            '}',
          ].join('\n'),
        ),
      ],
      [
        'app/api/jobs/route.ts',
        Buffer.from('export function POST() { return Response.json({ accepted: true }); }'),
      ],
    ]);
    const origin = {
      repository: 'sample/admission-browser-request',
      revision: CanonicalIdentity.sha256(
        CanonicalIdentity.serialize(
          [...files].map(([path, bytes]) => [path, CanonicalIdentity.sha256(bytes)]),
        ),
      ),
    };
    const compile = (inputs: Iterable<[string, Buffer]>) =>
      new TypeScriptSirAnalysis().extract({
        origin,
        startedAt: '2026-12-05T00:00:00Z',
        files: [...inputs].map(([path, bytes]) => ({ path, bytes })),
      });
    const release = await PinnedOntologyRelease.load(NARYS_SIR_ONTOLOGY_DIR);
    const admitted = await SirSnapshot.admit(
      compile(files),
      { primary: origin, dependencies: [], source: { read: (_origin, path) => files.get(path) } },
      new JenaSirOntology(NARYS_JENA_BIN, NARYS_SIR_ONTOLOGY_DIR, release.admission),
      {
        verify: (candidate) => {
          expect(compile([...files].reverse()).candidate().snapshotId).toBe(candidate.snapshotId);
          return Promise.resolve();
        },
      },
    );
    const snapshot = new SirSnapshotSchema().payload(admitted.serialize());
    const receiver = snapshot.records.find(
      (record) => record.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment,
    );
    const operation = snapshot.records.find((record) => record.kind === RecordKinds.Operation);
    expect(receiver?.extensions).toMatchObject({
      'frontend_backend_bridge.receiverResolution': ['resolved'],
      'frontend_backend_bridge.receivingOperation': [operation?.id],
    });
    expect(snapshot.coverage).toContainEqual({
      subjectId: receiver?.id,
      analysis: 'frontend_backend_bridge',
      status: 'complete',
      gapIds: [],
    });
    const firstId =
      receiver?.extensions?.[ExtensionFields.FrontendBackendBridge.SelectedBrowserPath]?.[0];
    const first = snapshot.records.find((record) => record.id === firstId);
    if (first?.kind !== RecordKinds.BehaviorPath) throw new Error('Missing admitted callback path');
    expect(first.selectedBindingIds).toEqual([]);
    const mutation = snapshot.records.find((record) => record.id === first.nextPathId);
    if (mutation?.kind !== RecordKinds.BehaviorPath)
      throw new Error('Missing admitted mutation path');
    expect(mutation.selectedBindingIds).toEqual([]);
    expect(mutation.nextPathId).toBeDefined();
  }, 30_000);

  it('admits a route registration that uses the pinned application and compiler-established handlers', async () => {
    if (!NARYS_JENA_BIN || !NARYS_SIR_ONTOLOGY_DIR)
      throw new Error('Missing Jena verification paths');
    const files = new Map([
      ['package.json', Buffer.from('{"dependencies":{"next":"16.0.0"}}')],
      ['next.config.ts', Buffer.from('export default { basePath: "/service" };\n')],
      [
        'app/tasks/[taskId]/route.ts',
        Buffer.from(
          [
            'export function GET() { return Response.json({}); }',
            'export function POST() { return Response.json({}); }',
            'const patch = () => Response.json({});',
            'export { patch as PATCH };',
          ].join('\n'),
        ),
      ],
    ]);
    const origin = {
      repository: 'sample/admission-next-route',
      revision: CanonicalIdentity.sha256(
        CanonicalIdentity.serialize(
          [...files].map(([path, bytes]) => [path, CanonicalIdentity.sha256(bytes)]),
        ),
      ),
    };
    const compile = (paths: Iterable<[string, Buffer]>) =>
      new TypeScriptSirAnalysis().extract({
        origin,
        startedAt: '2026-12-05T00:00:00Z',
        files: [...paths].map(([path, bytes]) => ({ path, bytes })),
      });
    const release = await PinnedOntologyRelease.load(NARYS_SIR_ONTOLOGY_DIR);
    const admitted = await SirSnapshot.admit(
      compile(files),
      { primary: origin, dependencies: [], source: { read: (_origin, path) => files.get(path) } },
      new JenaSirOntology(NARYS_JENA_BIN, NARYS_SIR_ONTOLOGY_DIR, release.admission),
      {
        verify: (snapshot) => {
          expect(compile([...files].reverse()).candidate().snapshotId).toBe(snapshot.snapshotId);
          return Promise.resolve();
        },
      },
    );
    const snapshot = new SirSnapshotSchema().payload(admitted.serialize());
    const operations = snapshot.records.filter(({ kind }) => kind === RecordKinds.Operation);
    const registration = snapshot.records.find(
      ({ kind }) => kind === RecordKinds.Backend.RouteRegistration,
    );
    expect(operations.map(({ descriptiveName }) => descriptiveName).sort()).toEqual([
      'GET /service/tasks/{taskId}',
      'POST /service/tasks/{taskId}',
    ]);
    expect(
      snapshot.associations.filter(
        ({ kind, sourceId }) =>
          kind === AssociationKinds.Backend.ExposesHttpOperation && sourceId === registration?.id,
      ),
    ).toHaveLength(2);
    const coverage = snapshot.coverage.filter(({ analysis }) => analysis === 'nextjs_app_router');
    expect(
      new Set(
        coverage.filter(({ status }) => status === 'complete').map(({ subjectId }) => subjectId),
      ),
    ).toEqual(new Set(operations.map(({ id }) => id)));
    const gap = coverage.find(({ status }) => status === 'partial');
    const routeModule = snapshot.records.find(
      (record) =>
        record.kind === RecordKinds.SourceModule &&
        record.descriptiveName === 'app/tasks/[taskId]/route.ts',
    );
    expect(gap?.subjectId).toBe(routeModule?.id);
    expect(gap?.gapIds).toHaveLength(1);
  }, 30_000);

  it('admits independently authored source findings against real compilation and pinned source', async () => {
    if (!NARYS_JENA_BIN || !NARYS_SIR_ONTOLOGY_DIR)
      throw new Error('Missing Jena verification paths');
    const bytes = Buffer.from(
      'export function put() {\n  const attempts = 0;\n  return attempts;\n}\n',
    );
    const entryBytes = Buffer.from(
      'import { put } from "./queue.js";\nexport function submit() { return put(); }\n',
    );
    const files = new Map([
      ['queue.ts', bytes],
      ['submit.ts', entryBytes],
    ]);
    const revision = CanonicalIdentity.sha256(
      CanonicalIdentity.jsonBytes(
        [...files].map(([path, content]) => [path, CanonicalIdentity.sha256(content)]),
      ),
    );
    const origin = { repository: 'sample/admission-binding', revision: `sha256:${revision}` };
    const startedAt = '2026-12-05T00:00:00Z';
    const path = 'queue.ts';
    const input = {
      origin,
      files: [...files].map(([path, bytes]) => ({ path, bytes })),
      startedAt,
    };
    const structure = new TypeScriptSirAnalysis().extract(input).candidate();
    const lookup = {
      read: (_origin: typeof origin, filename: string) => files.get(filename),
    };
    const ref = {
      path,
      kind: 'callable',
      range: { kind: 'lines', startLine: 1, endLine: 4 },
      qualifiedSymbol: 'put',
    };
    const evidence = [{ path, range: { kind: 'lines', startLine: 2, endLine: 2 } }];
    const entry = {
      path: 'submit.ts',
      kind: 'callable',
      range: { kind: 'lines', startLine: 2, endLine: 2 },
      qualifiedSymbol: 'submit',
    };
    const identity = {
      runId: 'offline/admission',
      federationSha256: structure.ontology.federationSha256,
    };
    const raw = Buffer.from(
      JSON.stringify({
        ...identity,
        version: 'narys-semantic-findings/v1',
        ontologySelection: [{ module: 'software', applicability: 'applicable', evidence }],
        findings: [
          {
            id: 'component',
            kind: 'responsibility',
            name: 'Queue jobs',
            purpose: 'Accept work',
            basis: 'source-supported',
            evidence,
            members: [
              { role: 'owner', anchor: ref },
              { role: 'owner', anchor: entry },
            ],
          },
          {
            id: 'create',
            kind: 'capability',
            name: 'Enqueue',
            purpose: 'Submit a job',
            basis: 'source-supported',
            evidence: [...evidence, { path: entry.path, range: entry.range }],
            exposedBy: { kind: 'finding', id: 'component' },
            entries: [entry],
            implementations: [ref, entry],
          },
          {
            id: 'role',
            kind: 'interpretation',
            subject: { kind: 'source', anchor: ref },
            description: 'Store a pending job',
            role: 'urn:uuid:2bfe3822-856c-5f84-966c-8e7e5b7948e2',
            basis: 'inferred',
            evidence,
          },
        ],
      }),
    );
    const artifact = SemanticFindingsContract.decode(raw, identity);
    const producer = {
      id: 'offline-admission',
      producer: 'codex',
      producerVersion: 'offline-fixture',
      startedAt,
      inputSha256: CanonicalIdentity.sha256(raw),
    };
    const binder = new SemanticBindingService({ origin, structure, source: lookup, producer });
    const result = binder.bind(artifact);
    const checked = SirDraft.reconstruct(new SirSnapshotSchema().payload(result.draft.candidate()));
    const release = await PinnedOntologyRelease.load(NARYS_SIR_ONTOLOGY_DIR);
    const ontology = new JenaSirOntology(NARYS_JENA_BIN, NARYS_SIR_ONTOLOGY_DIR, release.admission);
    const admitted = await SirSnapshot.admit(
      checked,
      { primary: origin, dependencies: [], source: lookup },
      ontology,
      {
        verify: (candidate) => {
          expect(candidate.snapshotId).toBe(binder.bind(artifact).draft.candidate().snapshotId);
          return Promise.resolve();
        },
      },
    );
    expect(admitted.serialize().records.map(({ kind }) => kind)).toEqual(
      expect.arrayContaining(['Component', 'Operation', 'SemanticRoleClaim']),
    );
    expect(result.dispositions.every(({ status }) => status === 'bound')).toBe(true);
  }, 30_000);

  it('admits a conditional durable handoff and reloads the exact qualified workflow from PostgreSQL', async () => {
    if (!NARYS_JENA_BIN || !NARYS_SIR_ONTOLOGY_DIR)
      throw new Error('Missing Jena verification paths');
    const path = WorkHandoffFixture.path;
    const bytes = Buffer.from(WorkHandoffFixture.source());
    const primary = { repository: 'sample/jobs', revision: CanonicalIdentity.sha256(bytes) };
    const source = {
      read: (_origin: typeof primary, requested: string) =>
        requested === path ? bytes : undefined,
    };
    const startedAt = '2026-12-05T00:00:00Z';
    const structure = new TypeScriptSirAnalysis()
      .extract({ origin: primary, files: [{ path, bytes }], startedAt })
      .candidate();
    const identity = {
      runId: 'offline/durable-work',
      federationSha256: structure.ontology.federationSha256,
    };
    const artifactBytes = Buffer.from(
      JSON.stringify({
        ...identity,
        version: 'narys-semantic-findings/v1',
        ontologySelection: ['software', 'background_work_and_events', 'sql_database'].map(
          (module) => ({
            module,
            applicability: 'applicable',
            evidence: [{ path, range: { kind: 'lines', startLine: 1, endLine: 1 } }],
          }),
        ),
        findings: WorkHandoffFixture.findings(),
      }),
    );
    const artifact = SemanticFindingsContract.decode(artifactBytes, identity);
    const schema = new SirSnapshotSchema();
    const binder = new SemanticBindingService({
      origin: primary,
      structure,
      source,
      workflowEvidence: new TypeScriptSqlHandoffs(primary, source),
      producer: {
        id: 'offline-durable-work',
        producer: 'codex',
        producerVersion: 'recorded',
        inputSha256: CanonicalIdentity.sha256(artifactBytes),
        startedAt,
      },
    });
    const candidate = binder.bind(artifact).draft.candidate();
    const release = await PinnedOntologyRelease.load(NARYS_SIR_ONTOLOGY_DIR);
    const ontology = new JenaSirOntology(NARYS_JENA_BIN, NARYS_SIR_ONTOLOGY_DIR, release.admission);
    const admitted = await SirSnapshot.admit(
      SirDraft.reconstruct(schema.payload(candidate)),
      { primary, dependencies: [], source },
      ontology,
      {
        verify: (snapshot) => {
          expect(snapshot.snapshotId).toBe(binder.bind(artifact).draft.candidate().snapshotId);
          return Promise.resolve();
        },
      },
    );
    const transition = admitted
      .serialize()
      .records.find((record) => record.kind === RecordKinds.WorkflowTransition);
    expect(transition).toMatchObject({ progressionKind: 'handoff', basis: 'inferred' });
    if (transition?.kind !== RecordKinds.WorkflowTransition)
      throw new Error('Workflow was not admitted');
    expect(transition.conditionEvidenceIds.length).toBeGreaterThan(0);
    const handoff = admitted.record(transition.witnessId);
    expect(handoff?.kind).toBe('background_work_and_events.StaticWorkHandoff');

    const database = await PostgresTestDatabase.create();
    try {
      await database.db.execute(sql`INSERT INTO architecture_workspace
        (id, repository_id, repository_owner, repository_name, repository_url, selected_path, initial_revision, configured_by, created_at)
        VALUES ('jobs', ${primary.repository}, 'sample', 'repository',
          'https://github.com/sample/repository', '.', ${primary.revision}, 'owner', 1)`);
      const store = new PostgresSirStore(database.db, schema);
      await store.publish(await store.request('jobs', primary), admitted);
      const reloaded = await store.active('jobs');
      expect(CanonicalIdentity.serialize(reloaded)).toBe(
        CanonicalIdentity.serialize(admitted.serialize()),
      );
      expect(await store.record('jobs', candidate.snapshotId, transition.witnessId)).toEqual(
        handoff,
      );
      expect(reloaded?.coverage).toContainEqual({
        subjectId: transition.witnessId,
        analysis: 'background_work_and_events',
        status: 'complete',
        gapIds: [],
      });
      expect(
        reloaded?.provenance.facts.some(
          ({ subjectId, supports }) =>
            subjectId === transition.id &&
            supports.some(({ evidenceIds }) =>
              transition.conditionEvidenceIds.every((id) => evidenceIds.includes(id)),
            ),
        ),
      ).toBe(true);
    } finally {
      await database.close();
    }
  }, 30_000);

  it('resolves and executes specialist checks from the authored federation release', async () => {
    if (!NARYS_JENA_BIN || !NARYS_SIR_ONTOLOGY_DIR)
      throw new Error('Missing Jena verification paths');
    const release = await PinnedOntologyRelease.load(NARYS_SIR_ONTOLOGY_DIR);
    expect(release.investigation).toContain('nextjs_app_router');
    expect(release.admission.backend?.integrity.map((asset) => asset.path)).toEqual([
      'backend/queries/relationship-integrity-violations.rq',
    ]);
    const ontology = new JenaSirOntology(NARYS_JENA_BIN, NARYS_SIR_ONTOLOGY_DIR, release.admission);
    await expect(
      ontology.verify({ ...fixture.ontology, modules: ['software', 'backend'] }, []),
    ).resolves.toBeUndefined();
  }, 30_000);
  it('validates the bank-account candidate and rejects an RDF graph that lost its evidence', async () => {
    if (!NARYS_JENA_BIN || !NARYS_SIR_ONTOLOGY_DIR)
      throw new Error('Missing Jena verification paths');
    const release = await PinnedOntologyRelease.load(NARYS_SIR_ONTOLOGY_DIR);
    const ontology = new JenaSirOntology(NARYS_JENA_BIN, NARYS_SIR_ONTOLOGY_DIR, release.admission);
    const origin = fixture.records.find((record) => record.id === fixture.sourceRevisionId);
    if (origin?.kind !== RecordKinds.SourceRevision) throw new Error('Missing fixture origin');
    const sourceFile = new URL(
      import.meta.resolve('@narys/semantic-model/fixtures/bank-account.ts'),
    );
    const acquired = {
      primary: { repository: origin.repositoryIdentifier, revision: origin.revisionIdentifier },
      dependencies: [],
      source: { read: () => readFileSync(sourceFile) },
    };
    const statements = SirRdfStatements.assertedBy(fixture);
    const draft = SirDraft.reconstruct(fixture);
    await expect(SirSnapshot.verifyFixture(draft, acquired, ontology)).resolves.toEqual(fixture);
    await expect(
      SirSnapshot.admit(draft, acquired, ontology, { verify: () => Promise.resolve() }),
    ).rejects.toThrow(/fixture/i);
    const span = fixture.records.find((record) => record.kind === RecordKinds.SourceSpan);
    const unsupported = statements.filter((statement) => statement.subject !== span?.id);
    await expect(ontology.verify(fixture.ontology, unsupported)).rejects.toThrow(/SHACL/);
  }, 30_000);

  it('rejects altered, missing or unpinned ontology input', async () => {
    if (!NARYS_JENA_BIN || !NARYS_SIR_ONTOLOGY_DIR)
      throw new Error('Missing Jena verification paths');
    const ontology = new JenaSirOntology(NARYS_JENA_BIN, NARYS_SIR_ONTOLOGY_DIR, {
      software: {
        graph: { path: 'software/ontology.ttl', sha256: '0'.repeat(64) },
        shapes: { path: 'software/shapes.ttl', sha256: '0'.repeat(64) },
        integrity: [],
      },
    });
    await expect(ontology.verify(fixture.ontology, [])).rejects.toThrow(/digest|pin/i);
  });

  it('admits distinct pending completions through a checked cleanup block', async () => {
    if (!NARYS_JENA_BIN || !NARYS_SIR_ONTOLOGY_DIR)
      throw new Error('Missing Jena verification paths');
    const bytes = Buffer.from(
      'export function execute(flag: boolean) { try { if (flag) return 1; throw 2; } finally {} }',
    );
    const primary = {
      repository: 'sample/cleanup',
      revision: CanonicalIdentity.sha256(bytes).slice(0, 40),
    };
    const input = {
      origin: primary,
      files: [{ path: 'cleanup.ts', bytes }],
      startedAt: '2026-12-05T00:00:00Z',
    };
    const analysis = new TypeScriptSirAnalysis();
    const schema = new SirSnapshotSchema();
    const checked = SirDraft.reconstruct(schema.payload(analysis.extract(input).candidate()));
    const snapshot = await SirSnapshot.admit(
      checked,
      { primary, dependencies: [], source: { read: () => bytes } },
      new JenaSirOntology(
        NARYS_JENA_BIN,
        NARYS_SIR_ONTOLOGY_DIR,
        (await PinnedOntologyRelease.load(NARYS_SIR_ONTOLOGY_DIR)).admission,
      ),
      {
        verify: (candidate) => {
          expect(candidate.snapshotId).toBe(analysis.extract(input).candidate().snapshotId);
          return Promise.resolve();
        },
      },
    );
    const resumes = snapshot
      .serialize()
      .records.flatMap((record) =>
        record.kind === RecordKinds.ControlFlowTransition &&
        record.transitionKind === 'finally-resume'
          ? [record.cleanup?.completionKind]
          : [],
      );
    expect(resumes.sort()).toEqual(['return', 'throw']);
  }, 30_000);

  it('admits a partial snapshot extracted from bank-account.ts and retrieves the exact save citation', async () => {
    if (!NARYS_JENA_BIN || !NARYS_SIR_ONTOLOGY_DIR)
      throw new Error('Missing Jena verification paths');
    const bytes = readFileSync(
      new URL(import.meta.resolve('@narys/semantic-model/fixtures/bank-account.ts')),
    );
    const primary = {
      repository: 'sample/bank-account',
      revision: `sha256:${CanonicalIdentity.sha256(bytes)}`,
    };
    const input = {
      origin: primary,
      files: [{ path: 'bank-account.ts', bytes }],
      startedAt: '2026-12-05T00:00:00Z',
    };
    const analysis = new TypeScriptSirAnalysis();
    const ontology = new JenaSirOntology(
      NARYS_JENA_BIN,
      NARYS_SIR_ONTOLOGY_DIR,
      (await PinnedOntologyRelease.load(NARYS_SIR_ONTOLOGY_DIR)).admission,
    );
    const schema = new SirSnapshotSchema();
    const draft = SirDraft.reconstruct(
      schema.decode(JSON.stringify(analysis.extract(input).candidate())),
    );
    const snapshot = await SirSnapshot.admit(
      draft,
      { primary, dependencies: [], source: { read: () => bytes } },
      ontology,
      {
        verify: (candidate) => {
          expect(candidate.snapshotId).toBe(analysis.extract(input).candidate().snapshotId);
          return Promise.resolve();
        },
      },
    );
    const data = snapshot.serialize();
    const call = data.records.find(
      (record) =>
        record.kind === RecordKinds.CallSite &&
        data.records.some(
          (reference) =>
            reference.kind === RecordKinds.WrittenCallTargetReference &&
            reference.id === record.targetReferenceId &&
            reference.writtenReferenceText === 'this.repository.save',
        ),
    );
    if (
      call?.kind !== RecordKinds.CallSite ||
      call.placement?.kind !== 'child' ||
      call.evidenceIds[0] === undefined
    ) {
      throw new Error('Expected the checked save invocation with source evidence');
    }
    expect(
      data.coverage.some((entry) => entry.analysis === 'behavior' && entry.status === 'partial'),
    ).toBe(true);
    const template = JSON.parse(
      readFileSync(
        new URL(import.meta.resolve('@narys/projection/fixtures/contract/save-await.scene.json')),
        'utf8',
      ),
    ) as ProjectionScene;
    const database = await PostgresTestDatabase.create();
    try {
      await database.db.execute(sql`INSERT INTO architecture_workspace
        (id, repository_id, repository_owner, repository_name, repository_url, selected_path, initial_revision, configured_by, created_at)
        VALUES ('bank-workspace', ${primary.repository}, 'sample', 'repository',
          'https://github.com/sample/repository', '.', ${primary.revision}, 'owner', 1)`);
      const store = new PostgresSirStore(database.db, schema);
      await store.publish(await store.request('bank-workspace', primary), snapshot);
      const reads = new SirWorkspaceReads(new ProjectionWire(), store);
      const access = {
        workspaceId: 'bank-workspace',
        repositoryId: primary.repository,
        sessionId: 'test-session',
        userId: 'test-user',
        bootstrapMaintainer: false,
        role: 'viewer' as const,
        repositoryVerifiedAt: 0,
        sessionExpiresAt: Number.MAX_SAFE_INTEGER,
      };
      const projection = await reads.project(access, {
        ...template.request,
        scope: {
          ...template.request.scope,
          snapshotId: data.snapshotId,
          anchor: { kind: 'record', recordId: call.placement.parentId },
        },
      });
      const node =
        projection?.kind === 'graph'
          ? projection.nodes.find(
              (node) => node.identity === 'primary' && node.primaryId === call.id,
            )
          : undefined;
      if (projection === undefined || node === undefined)
        throw new Error('Expected the save invocation projection');
      const answer = await reads.inspect(
        access,
        {
          schemaVersion: projection.schemaVersion,
          snapshotId: data.snapshotId,
          sceneId: projection.sceneId,
          selection: { kind: 'node', id: node.id },
          section: 'source',
          citation: { kind: 'record', recordId: call.id },
          evidenceId: call.evidenceIds[0],
        },
        () => Promise.resolve(bytes),
      );
      expect(answer).toMatchObject({
        sourceStatus: 'admitted',
        section: 'source',
        data: { status: 'verified', excerpt: 'this.repository.save(account)' },
      });
    } finally {
      await database.close();
    }
  }, 30_000);
});
