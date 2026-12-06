import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import type { Snapshot } from '@narys/sir';
import type { PinnedSourceCodeRepositorySource } from '@narys/workspace/architecture/application/pinned-repository-source';
import type { SourceOrigin } from '@narys/workspace/semantic-model/domain/canonical-identity';
import type { PinnedSourceReader } from '@narys/workspace/semantic-model/domain/source-evidence';
import { SirSnapshotSchema } from '@narys/workspace/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { TypeScriptSirAnalysis } from '../../../semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { TypeScriptSqlHandoffs } from '../../../semantic-model/infrastructure/analysis/typescript-sql-handoffs';
import { JenaSirOntology } from '../../../semantic-model/infrastructure/ontology/jena-sir-ontology';
import { PinnedOntologyRelease } from '../../../semantic-model/infrastructure/ontology/pinned-ontology-release';
import { PinnedRepositoryInvestigation } from './pinned-repository-investigation';

/** Composes the same pinned preparation, compiler and admission dependencies for both callers. */
export class CanonicalExtractionComponents {
  private constructor(
    private readonly root: string,
    private readonly ontologyRoot: string,
    private readonly release: PinnedOntologyRelease,
  ) {}

  static async load(root: string): Promise<CanonicalExtractionComponents> {
    const ontologyRoot = dirname(
      createRequire(import.meta.url).resolve('@narys/ontology/federation.json'),
    );
    return new CanonicalExtractionComponents(
      root,
      ontologyRoot,
      await PinnedOntologyRelease.load(ontologyRoot),
    );
  }

  investigation(source: PinnedSourceCodeRepositorySource, skill?: ReadonlyMap<string, Uint8Array>) {
    return new PinnedRepositoryInvestigation(this.root, source, this.release, skill);
  }

  admission(options: {
    readonly jena: string;
    readonly signal?: AbortSignal;
    readonly schema?: SirSnapshotSchema;
  }) {
    const schema = options.schema ?? new SirSnapshotSchema();
    return {
      investigable: this.release.investigation,
      structure: (
        origin: SourceOrigin,
        files: ReadonlyMap<string, Uint8Array>,
        startedAt: string,
        inventoryPaths: readonly string[],
      ) =>
        new TypeScriptSirAnalysis().extract({
          origin,
          startedAt,
          inventoryPaths,
          files: [...files].map(([path, bytes]) => ({ path, bytes })),
        }),
      workflowEvidence: (origin: SourceOrigin, source: PinnedSourceReader) =>
        new TypeScriptSqlHandoffs(origin, source),
      validate: (candidate: Snapshot) => {
        schema.payload(candidate);
      },
      ontology: new JenaSirOntology(
        options.jena,
        this.ontologyRoot,
        this.release.admission,
        options.signal,
      ),
    };
  }
}
