import { CommitSha, RepositoryPath } from './identity';
import {
  ObservationStatus,
  type ArchitectureElement,
  type ArchitectureRelationship,
  type ArchitectureScope,
  type Observation,
  type StartingMap,
} from './observations';

export const WorkspaceMapStatus = Object.freeze({
  building: 'building',
  published: 'published',
} as const);
export type WorkspaceMapStatus = (typeof WorkspaceMapStatus)[keyof typeof WorkspaceMapStatus];

export interface ConfigureWorkspaceState {
  readonly id: string;
  readonly repositoryId: string;
  readonly repositoryOwner: string;
  readonly repositoryName: string;
  readonly repositoryUrl: string;
  readonly path: string;
  readonly initialRevision: string;
  readonly configuredBy: string;
}

export interface PublishStartingMapInput {
  readonly revision: string;
  readonly observations: readonly Observation[];
  readonly elements: readonly ArchitectureElement[];
  readonly relationships: readonly ArchitectureRelationship[];
}

function isNonEmpty(value: string): boolean {
  return value.trim().length > 0;
}

/** Owns repository-area setup and rejects maps whose claims or graph context are incomplete. */
export class ArchitectureWorkspace {
  private constructor(
    readonly state: ConfigureWorkspaceState,
    readonly currentMap: StartingMap | undefined,
  ) {}

  /** Creates the aggregate from checked repository and path identities. */
  static configure(input: ConfigureWorkspaceState): ArchitectureWorkspace | undefined {
    const path = RepositoryPath.decode(input.path);
    const revision = CommitSha.decode(input.initialRevision);
    const validRepository =
      isNonEmpty(input.id) &&
      isNonEmpty(input.repositoryId) &&
      /^[a-z0-9-]+$/i.test(input.repositoryOwner) &&
      /^[a-z0-9_.-]+$/i.test(input.repositoryName) &&
      input.repositoryUrl ===
        `https://github.com/${input.repositoryOwner}/${input.repositoryName}` &&
      isNonEmpty(input.configuredBy);
    if (!validRepository || path === undefined || revision === undefined) return undefined;
    return new ArchitectureWorkspace(
      { ...input, path: path.value, initialRevision: revision.value },
      undefined,
    );
  }

  /** Reconstitutes persisted state only when its map belongs to this aggregate. */
  static restore(
    input: ConfigureWorkspaceState,
    map: StartingMap | undefined,
  ): ArchitectureWorkspace | undefined {
    const aggregate = ArchitectureWorkspace.configure(input);
    if (aggregate === undefined || map === undefined) return aggregate;
    if (map.workspaceId !== input.id || map.repositoryId !== input.repositoryId) return undefined;
    const restored = aggregate.publishStartingMap({
      revision: map.commit,
      observations: map.observations,
      elements: map.elements,
      relationships: map.relationships,
    });
    return restored === undefined
      ? undefined
      : new ArchitectureWorkspace(aggregate.state, restored);
  }

  /** Accepts only a complete starting map whose claims, scopes, and relationship endpoints agree. */
  publishStartingMap(input: PublishStartingMapInput): StartingMap | undefined {
    const revision = CommitSha.decode(input.revision);
    if (revision === undefined || revision.value !== this.state.initialRevision) return undefined;
    const scopes: readonly ArchitectureScope[] = [
      { id: 'root', parentId: null, label: this.state.path },
    ];
    const scopeIds = new Set(scopes.map((scope) => scope.id));
    const observations = [...input.observations];
    const observationIds = new Set(observations.map((observation) => observation.id));
    const validObservations =
      observationIds.size === observations.length &&
      observations.every((observation) => {
        if (
          !scopeIds.has(observation.scopeId) ||
          !isNonEmpty(observation.title) ||
          !isNonEmpty(observation.description)
        )
          return false;
        if (observation.status === ObservationStatus.unconfirmed) return true;
        const evidence = observation.evidence;
        const source = RepositoryPath.decode(evidence?.path);
        return (
          evidence !== undefined &&
          evidence.workspaceId === this.state.id &&
          evidence.scopeId === observation.scopeId &&
          evidence.claimId === observation.id &&
          evidence.revision === revision.value &&
          source !== undefined &&
          RepositoryPath.decode(this.state.path)?.contains(source.value) === true &&
          evidence.startLine > 0 &&
          evidence.endLine >= evidence.startLine &&
          evidence.endLine - evidence.startLine < 40 &&
          evidence.excerpt.length > 0 &&
          evidence.url ===
            source.linkToGitHub({
              repositoryUrl: this.state.repositoryUrl,
              revision: revision.value,
              startLine: evidence.startLine,
              endLine: evidence.endLine,
            })
        );
      });
    const elements = [...input.elements];
    const elementIds = new Set(elements.map((element) => element.id));
    const validElements =
      elementIds.size === elements.length &&
      elements.every(
        (element) =>
          scopeIds.has(element.scopeId) &&
          isNonEmpty(element.name) &&
          isNonEmpty(element.responsibility) &&
          observations.some(
            (observation) =>
              observation.id === element.evidenceClaimId &&
              observation.status === ObservationStatus.supported,
          ),
      );
    const relationships = [...input.relationships];
    const relationshipIds = new Set(relationships.map((relationship) => relationship.id));
    const validRelationships =
      relationshipIds.size === relationships.length &&
      relationships.every(
        (relationship) =>
          scopeIds.has(relationship.scopeId) &&
          elementIds.has(relationship.sourceElementId) &&
          elementIds.has(relationship.targetElementId) &&
          relationship.sourceElementId !== relationship.targetElementId &&
          isNonEmpty(relationship.kind) &&
          observations.some(
            (observation) =>
              observation.id === relationship.evidenceClaimId &&
              observation.status === ObservationStatus.supported,
          ),
      );
    if (
      !validObservations ||
      !validElements ||
      !validRelationships ||
      elements.length === 0 ||
      relationships.length === 0
    )
      return undefined;
    return {
      workspaceId: this.state.id,
      repositoryId: this.state.repositoryId,
      path: this.state.path,
      commit: revision.value,
      scopes,
      elements,
      relationships,
      observations,
    };
  }
}
