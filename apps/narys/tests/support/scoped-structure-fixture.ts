import { sql } from 'drizzle-orm';
import type { ProjectionRequest } from '@narys/projection/model';
import pins from '@narys/projection/policy-pins.json';
import { StructureReadBudget } from '@narys/projection/structural-projection-read';
import { ProjectionWire } from '@narys/projection/wire';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import type { RetainedSourceEvidence } from '@narys/semantic-model/domain/retained-source-evidence';
import { SirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import type { NarysDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresSirStore } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-store';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { JenaSirOntology } from '../../../worker/src/feature/semantic-model/infrastructure/ontology/jena-sir-ontology';
import { PinnedOntologyRelease } from '../../../worker/src/feature/semantic-model/infrastructure/ontology/pinned-ontology-release';

/** Reproduces deterministic source admission for protected structure tests. */
export class ScopedStructureFixture {
  public static readonly workspaceId = 'scope-fixture' as const;
  public static readonly origin: SourceOrigin = {
    repository: 'sample/projection',
    revision: '9'.repeat(40),
  };
  public static readonly path: string = 'types.ts';
  public static readonly paging: { workspaceId: string; cursorSecret: string } = {
    workspaceId: this.workspaceId,
    cursorSecret: 'projection-test-cursor',
  };

  public static budget(rows = 24_000, requestSignal?: AbortSignal): StructureReadBudget {
    return new StructureReadBudget(
      {
        statements: 400,
        bytes: 24_000_000,
        items: 48_000,
        timeoutMs: 5000,
        rows,
      },
      requestSignal,
    );
  }

  public static async admitted(
    files: ReadonlyMap<string, Uint8Array>,
    origin = this.origin,
    reconcile?: (structure: SirDraft) => SirDraft,
  ): Promise<SirSnapshot> {
    const { NARYS_JENA_BIN, NARYS_SIR_ONTOLOGY_DIR } = process.env;
    if (!NARYS_JENA_BIN || !NARYS_SIR_ONTOLOGY_DIR)
      throw new Error('Missing Jena verification paths.');
    const analysis = new TypeScriptSirAnalysis();
    const input = {
      origin,
      files: [...files].map(([path, bytes]) => ({ path, bytes })),
      startedAt: '2026-12-05T00:00:00.000Z',
    };
    const ontology = new JenaSirOntology(
      NARYS_JENA_BIN,
      NARYS_SIR_ONTOLOGY_DIR,
      (await PinnedOntologyRelease.load(NARYS_SIR_ONTOLOGY_DIR)).admission,
    );
    const build = () => {
      const structure = analysis.extract(input);
      return (reconcile?.(structure) ?? structure).candidate();
    };
    const canonical = build();
    return await SirSnapshot.admit(
      SirDraft.reconstruct(new SirSnapshotSchema().decode(CanonicalIdentity.serialize(canonical))),
      {
        primary: origin,
        dependencies: [],
        source: { read: (_origin, path) => files.get(path) },
      },
      ontology,
      {
        verify: (candidate) => {
          if (candidate.snapshotId !== build().snapshotId)
            throw new Error('The compiler produced a different canonical snapshot.');
          return Promise.resolve();
        },
      },
    );
  }

  public static async publish(
    db: NarysDatabase,
    snapshot: SirSnapshot,
    retained?: RetainedSourceEvidence,
  ): Promise<PostgresSirStore> {
    const revision = snapshot.record(snapshot.serialize().sourceRevisionId);
    if (revision?.kind !== RecordKinds.SourceRevision) throw new Error('Missing fixture revision.');
    const origin = {
      repository: revision.repositoryIdentifier,
      revision: revision.revisionIdentifier,
    };
    const [owner, name, extra] = origin.repository.split('/');
    if (!owner || !name || extra !== undefined) throw new Error('Invalid fixture repository.');
    await db.execute(sql`
      INSERT INTO architecture_workspace
        (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
         tracked_branch, initial_revision, configured_by, created_at)
      VALUES (${this.workspaceId}, ${origin.repository}, ${owner}, ${name},
              ${'https://github.com/' + origin.repository}, '.', 'main', ${origin.revision}, 'owner', 1)`);
    const store = new PostgresSirStore(db, new SirSnapshotSchema());
    await store.publish(
      await store.request(this.workspaceId, origin),
      snapshot,
      undefined,
      retained,
    );
    return store;
  }

  public static request(
    snapshot: SirSnapshot,
    mode: 'architecture' | 'membership',
  ): ProjectionRequest {
    const { snapshotId, records } = snapshot.serialize();
    const anchor = records.find(
      (record) =>
        record.kind === RecordKinds.SourceModule &&
        record.identity.key === CanonicalIdentity.sourceModuleKey(this.path).key,
    );
    if (anchor === undefined) throw new Error('Missing the scoped test module.');
    return new ProjectionWire().projectionRequest({
      schemaVersion: '0.1.0-draft.2',
      scope: {
        snapshotId,
        anchor: { kind: 'record', recordId: anchor.id },
        lens: 'structure',
        perspective: 'implementation',
        context: { kind: 'contextless' },
        route: [],
        policyDigest: pins.policyDigest,
        policyVersion: '0.1.0-draft.2',
      },
      detail: 'overview',
      mode,
      budget: { maxPrimary: 24, maxNodes: 48, maxEdges: 96 },
      expandedNodeIds: [],
    });
  }
}
