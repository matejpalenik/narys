import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { describe, expect, it } from 'vitest';
import type { ProjectionScene } from '../../../../docs/design/projection/contract/generated/model';
import { SirWorkspaceReads } from '../../src/feature/semantic-model/application/projection/sir-workspace-reads';
import { CanonicalIdentity } from '../../src/feature/semantic-model/domain/canonical-identity';
import { SirDraft } from '../../src/feature/semantic-model/domain/sir-draft';
import { SirRdfStatements } from '../../src/feature/semantic-model/domain/sir-rdf-statements';
import { SirSnapshot } from '../../src/feature/semantic-model/domain/sir-snapshot';
import { JenaSirOntology } from '../../src/feature/semantic-model/infrastructure/ontology/jena-sir-ontology';
import { PinnedOntologyRelease } from '../../src/feature/semantic-model/infrastructure/ontology/pinned-ontology-release';
import { TypeScriptSirAnalysis } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { SqliteSirStore } from '../../src/feature/semantic-model/infrastructure/persistence/sqlite-sir-store';
import { ProjectionWire } from '../../src/feature/semantic-model/infrastructure/serialization/projection-wire';
import { SirSnapshotSchema } from '../../src/feature/semantic-model/infrastructure/serialization/sir-snapshot-schema';

const { NARYS_JENA_BIN, NARYS_SIR_ONTOLOGY_DIR } = process.env;
const golden = new URL(
  '../../../../docs/sir/executable/generated/bank-account.sir.json',
  import.meta.url,
);
const fixture = new SirSnapshotSchema().decode(readFileSync(golden, 'utf8'));
const software = {
  graph: {
    path: 'software/ontology.ttl',
    sha256: 'e85a7a8e575f4fd0f2a29b00b3bb73210e7828fba33c9db18bebf8e41263fdcc',
  },
  shapes: {
    path: 'software/shapes.ttl',
    sha256: 'c4ce6f1300d35ade6ed6db906bc770923d5ad65f911bbfea9ee90c4de83d4278',
  },
  integrity: [
    {
      path: 'software/queries/relationship-integrity-violations.rq',
      sha256: 'beca4111bb02ed22b9a483d5da7bc79d742083176ae0c98c9f4cc7e75629295c',
    },
  ],
};

describe.skipIf(!NARYS_JENA_BIN || !NARYS_SIR_ONTOLOGY_DIR)('Jena SIR ontology admission', () => {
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
    const ontology = new JenaSirOntology(NARYS_JENA_BIN, NARYS_SIR_ONTOLOGY_DIR, {
      software: {
        graph: {
          path: 'software/ontology.ttl',
          sha256: 'e85a7a8e575f4fd0f2a29b00b3bb73210e7828fba33c9db18bebf8e41263fdcc',
        },
        shapes: {
          path: 'software/shapes.ttl',
          sha256: 'c4ce6f1300d35ade6ed6db906bc770923d5ad65f911bbfea9ee90c4de83d4278',
        },
        integrity: [
          {
            path: 'software/queries/relationship-integrity-violations.rq',
            sha256: 'beca4111bb02ed22b9a483d5da7bc79d742083176ae0c98c9f4cc7e75629295c',
          },
        ],
      },
    });
    const origin = fixture.records.find((record) => record.id === fixture.sourceRevisionId);
    if (origin?.kind !== 'SourceRevision') throw new Error('Missing fixture origin');
    const sourceFile = new URL('../fixtures/bank-account.ts', golden);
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
    const span = fixture.records.find((record) => record.kind === 'SourceSpan');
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
      new JenaSirOntology(NARYS_JENA_BIN, NARYS_SIR_ONTOLOGY_DIR, { software }),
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
        record.kind === 'ControlFlowTransition' && record.transitionKind === 'finally-resume'
          ? [record.cleanup?.completionKind]
          : [],
      );
    expect(resumes.sort()).toEqual(['return', 'throw']);
  }, 30_000);

  it('admits a partial snapshot extracted from bank-account.ts and retrieves the exact save citation', async () => {
    if (!NARYS_JENA_BIN || !NARYS_SIR_ONTOLOGY_DIR)
      throw new Error('Missing Jena verification paths');
    const bytes = readFileSync(new URL('../fixtures/bank-account.ts', golden));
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
    const ontology = new JenaSirOntology(NARYS_JENA_BIN, NARYS_SIR_ONTOLOGY_DIR, { software });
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
        record.kind === 'CallSite' &&
        data.records.some(
          (reference) =>
            reference.kind === 'WrittenCallTargetReference' &&
            reference.id === record.targetReferenceId &&
            reference.writtenReferenceText === 'this.repository.save',
        ),
    );
    if (
      call?.kind !== 'CallSite' ||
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
        new URL(
          '../../../../docs/design/projection/contract/fixtures/save-await.scene.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ) as ProjectionScene;
    const database = new Database(':memory:');
    try {
      database.exec(
        'CREATE TABLE architecture_workspace (id TEXT PRIMARY KEY, repository_id TEXT NOT NULL) STRICT',
      );
      database
        .prepare('INSERT INTO architecture_workspace VALUES (?, ?)')
        .run('bank-workspace', primary.repository);
      const migration = readFileSync(
        new URL(
          '../../src/feature/architecture/infrastructure/migrations/sqlite/0001_canonical_semantic_model.sql',
          import.meta.url,
        ),
        'utf8',
      );
      database.exec('PRAGMA foreign_keys = ON; PRAGMA recursive_triggers = ON;');
      database.exec(migration);
      const store = new SqliteSirStore(drizzle(database), schema);
      store.publish(store.request('bank-workspace', primary), snapshot);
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
      database.close();
    }
  }, 30_000);
});
