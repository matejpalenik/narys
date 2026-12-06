import { dirname, join } from 'node:path';
import { SqliteDatabase } from '@narys/workspace/architecture/infrastructure/adapters/sqlite/database-sqlite';
import { LocalExtractionArtifacts } from '@narys/workspace/architecture/infrastructure/analysis/local-extraction-artifacts';
import { SqliteIntegrationDiscoveryStore } from '@narys/workspace/architecture/infrastructure/stores/integration-discovery-sqlite';
import { SirRevisionDeclarations } from '../../../worker/src/feature/semantic-model/domain/sir-revision-declarations';
import { SirSnapshot } from '@narys/workspace/semantic-model/domain/sir-snapshot';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { SqliteSirJobs } from '../../../worker/src/feature/semantic-model/infrastructure/persistence/sqlite-sir-jobs';
import { SqliteSirStore } from '@narys/workspace/semantic-model/infrastructure/persistence/sqlite-sir-store';
import { SirSnapshotSchema } from '@narys/workspace/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { CanonicalPublicationFixture } from '../support/canonical-publication-fixture';
import { browserWorkspace } from './workspace-data';

/** Publishes compiler-generated browser fixtures through the real canonical job and snapshot stores. */
export async function publishBrowserWorkspace(path: string, merge: boolean): Promise<void> {
  const fixture = browserWorkspace;
  const database = SqliteDatabase.open(path);
  try {
    const now = Date.now();
    const store = new SqliteSirStore(database.db, new SirSnapshotSchema());
    const jobs = new SqliteSirJobs(database.db, store);
    const origin = {
      repository: fixture.repository,
      revision: merge ? fixture.mergeRevision : fixture.initialRevision,
    };
    if (merge) {
      const discovery = new SqliteIntegrationDiscoveryStore(database.db);
      const lease = discovery.claimScan(fixture.id, now);
      if (lease === undefined) throw new Error('Expected to claim the fixture branch frontier.');
      const complete = discovery.finishScan(
        lease,
        {
          frontier: fixture.mergeRevision,
          integrations: [
            {
              revisions: { before: fixture.initialRevision, after: fixture.mergeRevision },
              attribution: { kind: 'branch', reason: 'No attributed pull request in the fixture.' },
              branch: 'main',
              records: [],
              committedAt: '2026-12-05T00:00:00.000Z',
            },
          ],
        },
        now,
      );
      if (!complete) throw new Error('Unable to verify the fixture merge.');
    }
    jobs.synchronize(
      { id: fixture.id, repository: fixture.repository, revision: fixture.initialRevision },
      now,
    );
    const job = jobs.claim(fixture.id, now);
    if (job?.revision !== origin.revision) throw new Error('Unexpected canonical browser job.');
    const bytes = Buffer.from(merge ? fixture.changedSource : fixture.source);
    const artifacts = new LocalExtractionArtifacts(join(dirname(path), 'repository-artifacts'));
    const binding = {
      workspaceId: fixture.id,
      repositoryId: fixture.repository,
      commit: origin.revision,
    };
    const inventory = await artifacts.write(
      Buffer.from(
        JSON.stringify({
          ...binding,
          pathEncoding: 1,
          runId: `${fixture.id}/${origin.revision}`,
          entries: [
            { path: fixture.path, mode: '100644', objectId: '1'.repeat(40) },
            {
              path: merge ? 'existing.md' : 'removed.md',
              mode: '100644',
              objectId: '2'.repeat(40),
            },
          ],
        }),
      ),
    );
    await artifacts.pinInventory(binding, inventory);
    const input = {
      origin,
      files: [{ path: fixture.path, bytes }],
      startedAt: '2026-12-05T00:00:00Z',
    };
    const analysis = new TypeScriptSirAnalysis();
    const assemble = () =>
      CanonicalPublicationFixture.withArchitecture(
        analysis.extract(input),
        origin,
        fixture.path,
        bytes,
      );
    const draft = assemble();
    // Ontology conformance is exercised against Jena in the integration suite.
    const snapshot = await SirSnapshot.admit(
      draft,
      { primary: origin, dependencies: [], source: { read: () => bytes } },
      { verify: () => Promise.resolve() },
      {
        verify: (candidate) => {
          if (candidate.snapshotId !== assemble().candidate().snapshotId)
            throw new Error('Fixture admission changed the reconstructed source findings.');
          return Promise.resolve();
        },
      },
    );
    const { extraction, evidence } = CanonicalPublicationFixture.admitted(
      job,
      snapshot,
      inventory,
      2,
    );
    jobs.publish(
      job,
      snapshot,
      SirRevisionDeclarations.collect(snapshot.serialize(), new Map([[fixture.path, bytes]])),
      Date.now(),
      extraction,
      evidence,
    );
    if (merge && !jobs.compareNext(fixture.id))
      throw new Error('Fixture comparison was not published.');
  } finally {
    database.close();
  }
}
