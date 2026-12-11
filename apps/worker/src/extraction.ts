/** Programmatic extraction surface for internal tooling. Importing it starts no worker. */
export { CanonicalExtractionComponents } from './feature/architecture/infrastructure/analysis/canonical-extraction-components';
export {
  ExtractionMode,
  IsolatedExtraction,
  type IsolatedExtractionResult,
  type LocalAdmission,
} from './feature/architecture/infrastructure/analysis/isolated-extraction';
export { PinnedGitSource } from './feature/architecture/infrastructure/analysis/pinned-git-source';
export { PinnedRepositoryInvestigation } from './feature/architecture/infrastructure/analysis/pinned-repository-investigation';
export { ManagedSemanticSession } from './feature/semantic-model/infrastructure/inference/managed-semantic-session';
export {
  managedReasoningEfforts,
  type IsolatedManagedSemanticDiscovery,
  type ManagedReasoningEffort,
} from './feature/semantic-model/application/managed-semantic-discovery';
