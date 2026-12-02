import {
  ArchitectureChangeKind,
  type AcceptedIntegration,
  type IntegrationRevisions,
  type IntegrationSourceComparison,
} from './integration';
import { CommitSha, RepositoryPath } from './identity';
import { TrackedBranch } from './repository-analysis';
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
  readonly trackedBranch?: string;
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
    const path =
      input.trackedBranch === undefined
        ? RepositoryPath.decode(input.path)?.value
        : input.path === '.' && TrackedBranch.decode(input.trackedBranch) !== undefined
          ? input.path
          : undefined;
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
      { ...input, path, initialRevision: revision.value },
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
    return aggregate.validMap(
      map,
      aggregate.state.trackedBranch === undefined && map.commit === aggregate.state.initialRevision,
    )
      ? new ArchitectureWorkspace(aggregate.state, map)
      : undefined;
  }

  /** Accepts only a complete starting map whose claims, scopes, and relationship endpoints agree. */
  publishStartingMap(input: PublishStartingMapInput): StartingMap | undefined {
    if (input.revision !== this.state.initialRevision || input.observations.length === 0)
      return undefined;
    const scopes: readonly ArchitectureScope[] = [
      { id: 'root', parentId: null, label: this.state.path },
    ];
    const map: StartingMap = {
      workspaceId: this.state.id,
      repositoryId: this.state.repositoryId,
      path: this.state.path,
      commit: input.revision,
      scopes,
      elements: [...input.elements],
      relationships: [...input.relationships],
      observations: [...input.observations],
    };
    return this.validMap(map, true) ? map : undefined;
  }

  /** Accepts independent comparisons even when a gap prevents advancing the current map. */
  acceptIntegration(
    revisions: IntegrationRevisions,
    analysis: IntegrationSourceComparison,
  ): AcceptedIntegration | undefined {
    if (
      revisions.before === revisions.after ||
      analysis.before.commit !== revisions.before ||
      analysis.after.commit !== revisions.after ||
      !this.validMap(analysis.before) ||
      !this.validMap(analysis.after) ||
      (analysis.areaAfter !== undefined &&
        (analysis.areaAfter.commit !== revisions.after || !this.validMap(analysis.areaAfter)))
    )
      return undefined;
    const hasClaim = (map: StartingMap, claimId: string) =>
      map.observations.some(
        (claim) => claim.id === claimId && claim.status === ObservationStatus.supported,
      );
    const changesValid = analysis.changes.every((change) => {
      const map = change.kind === ArchitectureChangeKind.removed ? analysis.before : analysis.after;
      return (
        hasClaim(map, change.claimId) &&
        (map.elements.some(({ id }) => id === change.subjectId) ||
          map.relationships.some(({ id }) => id === change.subjectId))
      );
    });
    if (
      !changesValid ||
      !analysis.responsibilityChanges.every(
        ({ before, after }) =>
          hasClaim(analysis.before, before.claimId) && hasClaim(analysis.after, after.claimId),
      ) ||
      !analysis.affectedBehavior.every(({ scopeId, claimId }) =>
        analysis.after.observations.some(
          (claim) => claim.id === claimId && claim.scopeId === scopeId,
        ),
      )
    )
      return undefined;
    return { revisions, analysis, advancesMap: analysis.complete };
  }

  /** A complete after map can replace only its own immediate, currently displayed before revision. */
  advanceIntegration(accepted: AcceptedIntegration): StartingMap | undefined {
    if (!accepted.advancesMap || this.currentMap?.commit !== accepted.revisions.before)
      return undefined;
    return accepted.analysis.areaAfter ?? accepted.analysis.after;
  }

  private validMap(map: StartingMap, requireAreaEvidence = false): boolean {
    if (
      map.workspaceId !== this.state.id ||
      map.repositoryId !== this.state.repositoryId ||
      map.path !== this.state.path ||
      CommitSha.decode(map.commit)?.value !== map.commit ||
      !this.validScopes(map.scopes)
    )
      return false;
    const { scopes, observations, elements, relationships } = map;
    const scopeIds = new Set(scopes.map((scope) => scope.id));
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
        if (
          observation.subjectId !== undefined &&
          (observation.status !== ObservationStatus.unconfirmed ||
            !elements.some(
              ({ id, scopeId }) => id === observation.subjectId && scopeId === observation.scopeId,
            ))
        )
          return false;
        if (
          observation.status === ObservationStatus.unconfirmed &&
          observation.evidence === undefined
        )
          return observation.targetEvidence === undefined;
        const evidence = observation.evidence;
        if (evidence === undefined) return false;
        const evidenceSpans = observation.targetEvidence
          ? [evidence, observation.targetEvidence]
          : [evidence];
        return evidenceSpans.every((span) => {
          const source = RepositoryPath.decode(span.path);
          return (
            span.workspaceId === this.state.id &&
            span.scopeId === observation.scopeId &&
            span.claimId === observation.id &&
            span.revision === map.commit &&
            source !== undefined &&
            (!requireAreaEvidence ||
              RepositoryPath.decode(this.state.path)?.contains(source.value) === true) &&
            span.startLine > 0 &&
            span.endLine >= span.startLine &&
            span.endLine - span.startLine < 40 &&
            span.excerpt.length > 0 &&
            span.url ===
              source.linkToGitHub({
                repositoryUrl: this.state.repositoryUrl,
                revision: map.commit,
                startLine: span.startLine,
                endLine: span.endLine,
              })
          );
        });
      });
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
              observation.scopeId === element.scopeId &&
              observation.status === ObservationStatus.supported,
          ),
      );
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
              observation.scopeId === relationship.scopeId &&
              observation.status === ObservationStatus.supported,
          ),
      );
    return validObservations && validElements && validRelationships;
  }

  private validScopes(scopes: readonly ArchitectureScope[]): boolean {
    const byId = new Map(scopes.map((scope) => [scope.id, scope]));
    const root = byId.get('root');
    if (byId.size !== scopes.length || root === undefined || root.parentId !== null) return false;
    return scopes.every((scope) => {
      const visited = new Set([scope.id]);
      let parent = scope.parentId;
      while (parent !== null) {
        const next = byId.get(parent);
        if (next === undefined || visited.has(parent)) return false;
        visited.add(parent);
        parent = next.parentId;
      }
      return visited.has(root.id);
    });
  }
}
