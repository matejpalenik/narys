import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import type { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import type { Snapshot } from '@narys/semantic-model';
import type { PinnedSourceCodeRepositorySource } from '@narys/shared/architecture';
import type { SourceOrigin } from '@narys/semantic-model/domain/canonical-identity';
import type { PinnedSourceReader } from '@narys/semantic-model/domain/source-evidence';
import { SirDraftSchema } from '@narys/semantic-model/infrastructure/serialization/sir-draft-schema';
import type { TypeScriptBodyCache } from '../../../semantic-model/infrastructure/analysis/typescript-body-cache';
import { TypeScriptSirAnalysis } from '../../../semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { TypeScriptSqlHandoffs } from '../../../semantic-model/infrastructure/analysis/typescript-sql-handoffs';
import {
  JenaSirOntology,
  type JenaValidationScope,
} from '../../../semantic-model/infrastructure/ontology/jena-sir-ontology';
import { PinnedOntologyRelease } from '../../../semantic-model/infrastructure/ontology/pinned-ontology-release';
import { PinnedRepositoryInvestigation } from './pinned-repository-investigation';

/** Composes the same pinned preparation, compiler and admission dependencies for both callers. */
export class CanonicalExtractionComponents {
  readonly #root: string;
  readonly #ontologyRoot: string;
  readonly #release: PinnedOntologyRelease;

  private constructor(root: string, ontologyRoot: string, release: PinnedOntologyRelease) {
    this.#root = root;
    this.#ontologyRoot = ontologyRoot;
    this.#release = release;
  }

  public static async load(root: string): Promise<CanonicalExtractionComponents> {
    const ontologyRoot = dirname(
      createRequire(import.meta.url).resolve('@narys/ontology/federation.json'),
    );
    return new CanonicalExtractionComponents(
      root,
      ontologyRoot,
      await PinnedOntologyRelease.load(ontologyRoot),
    );
  }

  public investigation(
    source: PinnedSourceCodeRepositorySource,
    skill?: ReadonlyMap<string, Uint8Array>,
  ): PinnedRepositoryInvestigation {
    return new PinnedRepositoryInvestigation(this.#root, source, this.#release, skill);
  }

  public admission(options: {
    readonly jena: string;
    readonly signal?: AbortSignal;
    readonly schema?: SirDraftSchema;
    readonly validationScope?: JenaValidationScope;
    readonly bodyCache?: TypeScriptBodyCache;
  }) {
    const schema = options.schema ?? new SirDraftSchema();
    return {
      investigable: this.#release.investigation,
      structure: (
        origin: SourceOrigin,
        files: ReadonlyMap<string, Uint8Array>,
        startedAt: string,
        inventoryPaths: readonly string[],
        workspaceRoots: readonly string[],
      ) =>
        new TypeScriptSirAnalysis(options.bodyCache).extract({
          origin,
          startedAt,
          inventoryPaths,
          workspaceRoots,
          files: [...files].map(([path, bytes]) => ({ path, bytes })),
        }),
      workflowEvidence: (origin: SourceOrigin, source: PinnedSourceReader) =>
        new TypeScriptSqlHandoffs(origin, source),
      validate: (candidate: Snapshot, draft?: SirDraft) => {
        if (draft && draft.candidate() === candidate) schema.validateDraft(draft);
        else schema.payload(candidate);
      },
      ontology: new JenaSirOntology(
        options.jena,
        this.#ontologyRoot,
        this.#release.admission,
        options.signal,
        options.validationScope,
      ),
    };
  }
}
