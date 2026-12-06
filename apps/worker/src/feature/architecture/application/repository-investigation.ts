import type { SemanticFindingsIdentity } from '../../semantic-model/contract/semantic-findings-contract';
import type { TrackedRepositoryEntry } from '@narys/workspace/architecture/domain/repository-analysis';
import type {
  AnalysisRunReference,
  ArtifactDigest,
} from '@narys/workspace/architecture/application/repository-analysis-contract';

/** Source selected for the investigation and the reasons that other tracked paths were omitted. */
export interface InvestigationScope {
  readonly planned: readonly string[];
  readonly configurationBlob: string | null;
  readonly ignoreBlob: string | null;
  readonly included: readonly {
    readonly path: string;
    readonly objectId: string;
    readonly sha256: string;
    readonly bytes: number;
  }[];
  readonly excluded: readonly {
    readonly inventoryPath: string;
    readonly reason: 'non-regular-entry' | 'unsupported-path' | 'ignored' | 'outside-projects';
  }[];
}

/** Authorized files for one repository-only semantic discovery session. */
export interface PreparedSemanticInvestigation {
  readonly kind: 'ready';
  readonly identity: SemanticFindingsIdentity;
  readonly files: ReadonlyMap<string, Uint8Array>;
  readonly source: ReadonlyMap<string, Uint8Array>;
  readonly scope: InvestigationScope;
}

export type InvestigationPreparation =
  | PreparedSemanticInvestigation
  | {
      readonly kind: 'unavailable';
      readonly reason:
        'repository-policy-invalid' | 'empty-configured-scope' | 'no-eligible-source';
      readonly scope?: InvestigationScope;
    };

/** Builds the semantic investigation from the approved immutable inventory. */
export interface RepositoryInvestigation {
  prepare(input: {
    readonly run: AnalysisRunReference;
    readonly inventory: ArtifactDigest;
    readonly entries: readonly TrackedRepositoryEntry[];
    readonly signal: AbortSignal;
  }): Promise<InvestigationPreparation>;
}
