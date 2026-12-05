import { z } from 'zod';
import type {
  CheckExtractionCandidate,
  ComposedExtraction,
  CrossProjectEvidence,
  CrossProjectRecord,
  ExtractionAdmissionResult,
  ExtractionArtifacts,
  ExtractionPathCoverage,
  ExtractionProtocol,
  ExtractionScope,
  InvestigationFollowUp,
  ResolvedBinding,
  SingleSessionDecisions,
  TaskAttempt,
} from './extraction-ports';
import type { ArtifactDigest, IndexedRevision } from './repository-analysis';
import type { Observation, SourceEvidence, StartingMap } from '../domain/observations';
import { AnalysisPhase, AnalysisScopeStatus } from '../domain/repository-analysis';

/** The trusted bundle can validate published transport schemas without attaching provider types. */
export interface ExtractionAdmissionInputs {
  readonly singleSessionProofProfile?: ArtifactDigest | undefined;
  readonly batchedInvestigations?: true;
  readonly discover?: ExtractionProtocol['discover'];
  plan(
    indexed: IndexedRevision,
    signal: AbortSignal,
    investigations?: boolean,
  ): Promise<readonly ExtractionScope[]>;
  reconcilePlan?: NonNullable<ExtractionProtocol['reconcilePlan']>;
  joinCrossProjectCalls?(
    indexed: IndexedRevision,
    records: readonly CrossProjectRecord[],
    signal?: AbortSignal,
  ): Promise<{
    readonly map: StartingMap | null;
    readonly resolvedBindings: readonly (ResolvedBinding & { readonly relationshipId: string })[];
  }>;
  joinTargets?: NonNullable<ExtractionProtocol['joinTargets']>;
  prepare(...input: Parameters<ExtractionProtocol['prepare']>): Promise<TaskAttempt>;
  expirePreparation?: NonNullable<ExtractionProtocol['expirePreparation']>;
  continueInvestigation?: NonNullable<ExtractionProtocol['continueInvestigation']>;
  followBindings?(
    input: CheckExtractionCandidate,
    evidence: readonly CrossProjectEvidence[],
    signal: AbortSignal,
  ): Promise<readonly InvestigationFollowUp[]>;
}

/** A checked fragment uses the existing map and evidence vocabulary. */
const admittedFragmentSchema = z.custom<
  StartingMap & { readonly crossProjectEvidence?: readonly CrossProjectEvidence[] }
>(
  (value) =>
    typeof value === 'object' &&
    value !== null &&
    'observations' in value &&
    Array.isArray(value.observations),
);

function evidencePreview(evidence: SourceEvidence): SourceEvidence {
  if (evidence.excerpt.length <= 8_000) return evidence;
  return {
    ...evidence,
    excerpt: evidence.excerpt.slice(0, 7_999).replace(/[\uD800-\uDBFF]$/, '') + '…',
  };
}

/** Bounds display text while retaining the complete original evidence coordinates. */
export function checkedObservationPreview(item: Observation): Observation {
  return {
    ...item,
    ...(item.evidence && { evidence: evidencePreview(item.evidence) }),
    ...(item.targetEvidence && { targetEvidence: evidencePreview(item.targetEvidence) }),
    ...(item.additionalEvidence && {
      additionalEvidence: item.additionalEvidence.map(evidencePreview),
    }),
  };
}

/** Coordinates independent checking and composes only checked fragment records. */
export class ExtractionAdmission implements ExtractionProtocol {
  readonly requiresInvestigationPlan = true;

  get singleSessionProofProfile(): ArtifactDigest | undefined {
    return this.deps.inputs.singleSessionProofProfile;
  }

  get requiresSealedPreparation(): true | undefined {
    return this.deps.inputs.expirePreparation ? true : undefined;
  }

  get requiresPagedPlan(): true | undefined {
    return this.deps.inputs.continueInvestigation ? true : undefined;
  }

  get requiresBatchedPlan(): true | undefined {
    return this.deps.inputs.batchedInvestigations;
  }

  readonly discover: ExtractionProtocol['discover'];

  constructor(
    private readonly deps: {
      readonly inputs: ExtractionAdmissionInputs;
      readonly artifacts: ExtractionArtifacts;
      readonly verifySelection: (
        input: CheckExtractionCandidate,
        signal: AbortSignal,
      ) => Promise<boolean>;
      readonly verifyFragment: (
        input: CheckExtractionCandidate,
        signal: AbortSignal,
      ) => Promise<
        | {
            readonly map: StartingMap;
            readonly complete: boolean;
            readonly unexamined: boolean;
            readonly pathCoverage?: readonly ExtractionPathCoverage[];
            readonly crossProjectEvidence?: readonly CrossProjectEvidence[];
            readonly resolvedBindings?: readonly ResolvedBinding[];
            readonly continuationPaths?: readonly string[];
            readonly dispositions?: NonNullable<ExtractionScope['dispositions']>;
            readonly decisions?: SingleSessionDecisions;
          }
        | undefined
      >;
    },
  ) {
    const discover = deps.inputs.discover?.bind(deps.inputs);
    if (discover)
      this.discover = async (indexed, cursor, signal) => {
        const page = await discover(indexed, cursor, signal);
        return page.scope ? { ...page, scope: this.plannedScope(page.scope) } : page;
      };
  }

  /** Plans work from the sealed index and makes missing project scopes explicit. */
  async plan(indexed: IndexedRevision, signal: AbortSignal): Promise<readonly ExtractionScope[]> {
    const scopes = await this.deps.inputs.plan(indexed, signal, true);
    return scopes.map((scope) => this.plannedScope(scope));
  }

  private plannedScope(scope: ExtractionScope): ExtractionScope {
    return scope.status === AnalysisScopeStatus.Queued
      ? {
          ...scope,
          reason: null,
          phase: AnalysisPhase.Selection,
          investigationProgress: scope.investigationProgress ?? {
            ordinal: 0,
            sourceOffset: 0,
            firstGap: scope.reason,
          },
        }
      : scope;
  }

  /** Rechecks work saved before the worker recorded pinned scope policy. */
  reconcilePlan(
    ...input: Parameters<NonNullable<ExtractionProtocol['reconcilePlan']>>
  ): Promise<readonly ExtractionScope[]> {
    return this.deps.inputs.reconcilePlan?.(...input) ?? Promise.resolve(input[1]);
  }

  /** Retains the exact prepared task for independent comparison with the result. */
  prepare(...input: Parameters<ExtractionProtocol['prepare']>): Promise<TaskAttempt> {
    return this.deps.inputs.prepare(...input);
  }

  /** Locates an expired preparation without reading repository blobs. */
  expirePreparation(...input: Parameters<NonNullable<ExtractionProtocol['expirePreparation']>>) {
    return this.deps.inputs.expirePreparation?.(...input) ?? Promise.resolve(undefined);
  }

  /** Derives the next assignments from caller-owned source and work identities. */
  continueInvestigation(
    ...input: Parameters<NonNullable<ExtractionProtocol['continueInvestigation']>>
  ) {
    return this.deps.inputs.continueInvestigation?.(...input) ?? Promise.resolve([]);
  }

  /** Checks the selection against the same source, scope and catalog as the task. */
  acceptSelection(input: CheckExtractionCandidate, signal: AbortSignal): Promise<boolean> {
    return this.deps.verifySelection(input, signal);
  }

  /** Returns only independently supported records and a separate coverage outcome. */
  async check(
    input: CheckExtractionCandidate,
    signal: AbortSignal,
  ): Promise<ExtractionAdmissionResult> {
    const result = await this.deps.verifyFragment(input, signal);
    if (!result) return { kind: 'rejected', reasonCode: 'fragment-rejected' };
    const records = await this.deps.artifacts.write(
      new TextEncoder().encode(
        JSON.stringify({
          ...result.map,
          ...(result.crossProjectEvidence?.length && {
            crossProjectEvidence: result.crossProjectEvidence,
          }),
        }),
      ),
    );
    const coverage = await this.deps.artifacts.write(
      new TextEncoder().encode(
        JSON.stringify(
          result.complete
            ? AnalysisScopeStatus.Checked
            : result.unexamined
              ? AnalysisScopeStatus.Unexamined
              : AnalysisScopeStatus.Unresolved,
        ),
      ),
    );
    const decisionArtifact =
      result.decisions &&
      (await this.deps.artifacts.write(
        new TextEncoder().encode(
          JSON.stringify({
            runId: input.attempt.run.runId,
            projectScopeId: input.attempt.investigation?.projectScopeId,
            revision: input.attempt.run.source.commit,
            taskId: input.attempt.taskId,
            turn: input.turn,
            proofProfile: input.attempt.proofProfile,
            ...result.decisions,
          }),
        ),
      ));
    return {
      kind: 'admitted',
      records,
      ...(result.crossProjectEvidence?.length &&
        this.deps.inputs.followBindings && {
          bindingInvestigations: await this.deps.inputs.followBindings(
            input,
            result.crossProjectEvidence,
            signal,
          ),
        }),
      coverage,
      ...(result.pathCoverage && { pathCoverage: result.pathCoverage }),
      ...(result.resolvedBindings && { resolvedBindings: result.resolvedBindings }),
      ...(result.continuationPaths && { continuationPaths: result.continuationPaths }),
      ...(result.dispositions && { dispositions: result.dispositions }),
      ...(decisionArtifact && {
        decisionArtifact,
        missingEvidence:
          result.decisions?.declined.flatMap(({ missingEvidence }) => missingEvidence ?? []) ?? [],
        resolvedCandidateKeys: result.decisions?.resolvedCandidateKeys ?? [],
        ...(result.decisions?.seedProgress && { seedProgress: result.decisions.seedProgress }),
      }),
    };
  }

  /** Reuses checked records only at their original workspace and source revision. */
  async restoreComposed(graph: ArtifactDigest): Promise<StartingMap> {
    return admittedFragmentSchema.parse(
      JSON.parse(new TextDecoder().decode(await this.deps.artifacts.read(graph))),
    );
  }

  /** Loads just one admitted fragment and checks its pinned identity before composition. */
  async readFragment(indexed: IndexedRevision, records: ArtifactDigest) {
    const map = admittedFragmentSchema.parse(
      JSON.parse(new TextDecoder().decode(await this.deps.artifacts.read(records))),
    );
    const { run } = indexed;
    if (
      map.commit !== run.source.commit ||
      map.workspaceId !== run.workspaceId ||
      map.repositoryId !== run.source.sourceCodeRepository.id
    )
      throw new Error('Checked fragment belongs to another workspace or revision.');
    return map;
  }

  /** Supplies candidate declarations from the caller's pinned compiler context. */
  joinTargets(...input: Parameters<NonNullable<ExtractionProtocol['joinTargets']>>) {
    return this.deps.inputs.joinTargets?.(...input) ?? Promise.resolve([]);
  }

  /** Checks just the supplied independently admitted assignments. */
  joinFragments(...input: Parameters<NonNullable<ExtractionProtocol['joinFragments']>>) {
    return this.deps.inputs.joinCrossProjectCalls?.(...input) ?? Promise.resolve(undefined);
  }

  /** Combines checked facts before staging the initial projection. */
  async compose(
    indexed: IndexedRevision,
    scopes: Iterable<ExtractionScope>,
  ): Promise<ComposedExtraction> {
    const { run } = indexed;
    const maps: StartingMap[] = [];
    const records: CrossProjectRecord[] = [];
    const scopeLabels = new Map<string, string>();
    let projection = false;
    for (const scope of scopes) {
      scopeLabels.set(scope.id, scope.label);
      projection ||= Boolean(scope.investigationProgress);
      if (!scope.records) continue;
      const map = await this.readFragment(indexed, scope.records);
      if (map.observations.length > 0) maps.push(map);
      if (scope.attempt && map.crossProjectEvidence?.length)
        records.push({ attempt: scope.attempt, evidence: map.crossProjectEvidence });
    }
    const joined = await this.deps.inputs.joinCrossProjectCalls?.(indexed, records);
    if (joined?.map) maps.push(joined.map);
    if (maps.length === 0) return { map: null, resolvedBindings: [] };
    const unique = <T extends { readonly id: string }>(items: readonly T[]) => [
      ...new Map(items.map((item) => [item.id, item])).values(),
    ];
    const graphScopes = unique(maps.flatMap((map) => map.scopes)).map((scope) => ({
      ...scope,
      label: scopeLabels.get(scope.id) ?? scope.label,
    }));
    const observations = unique(maps.flatMap((map) => map.observations)).map(
      checkedObservationPreview,
    );
    const graphElements = unique(maps.flatMap((map) => map.elements));
    const openedScopes = new Set(graphElements.map((item) => item.expandableScopeId));
    const projectNodes = graphScopes.flatMap((scope) => {
      const finding = observations.find((item) => item.scopeId === scope.id);
      return finding && scope.parentId === 'root' && !openedScopes.has(scope.id)
        ? [
            {
              id: `group-${scope.id}`,
              scopeId: 'root',
              name: scope.label,
              expandableScopeId: scope.id,
              responsibility: 'Verified findings in this project.',
              evidenceClaimId: finding.id,
            },
          ]
        : [];
    });
    const elements = projection ? [...projectNodes, ...graphElements] : graphElements;
    const elementById = new Map(elements.map((element) => [element.id, element]));
    const scopeById = new Map(graphScopes.map((scope) => [scope.id, scope]));
    const observed = new Set(observations.map(({ id }) => id));
    const rootGroups = new Map(
      elements.flatMap(({ scopeId, expandableScopeId, id }) =>
        scopeId === 'root' && expandableScopeId ? [[expandableScopeId, id]] : [],
      ),
    );
    const representative = (id: string) => {
      const element = elementById.get(id);
      if (!element) return;
      let scopeId = element.scopeId;
      if (scopeId === 'root') return id;
      for (let depth = 0; depth < graphScopes.length; depth++) {
        const scope = scopeById.get(scopeId);
        if (!scope?.parentId) return;
        if (scope.parentId === 'root') return rootGroups.get(scopeId);
        scopeId = scope.parentId;
      }
      return undefined;
    };
    const relationships = unique(maps.flatMap((map) => map.relationships)).flatMap((edge) => {
      if (
        !elementById.has(edge.sourceElementId) ||
        !elementById.has(edge.targetElementId) ||
        !observed.has(edge.evidenceClaimId) ||
        (edge.scopeId !== 'root' && !scopeById.has(edge.scopeId))
      )
        return [];
      if (!projection || edge.scopeId !== 'root') return [edge];
      const sourceGroupElementId = representative(edge.sourceElementId);
      const targetGroupElementId = representative(edge.targetElementId);
      return sourceGroupElementId && targetGroupElementId
        ? [{ ...edge, sourceGroupElementId, targetGroupElementId }]
        : [];
    });
    const retained = new Set(relationships.map(({ id }) => id));
    return {
      map: {
        workspaceId: run.workspaceId,
        repositoryId: run.source.sourceCodeRepository.id,
        commit: run.source.commit,
        path: '.',
        ...(projection && { projectionRoot: 'root' }),
        scopes: [{ id: 'root', label: 'Repository', parentId: null }, ...graphScopes],
        elements,
        relationships,
        observations,
      },
      resolvedBindings:
        joined?.resolvedBindings.flatMap(({ relationshipId, ...binding }) =>
          retained.has(relationshipId) ? [binding] : [],
        ) ?? [],
    };
  }
}
