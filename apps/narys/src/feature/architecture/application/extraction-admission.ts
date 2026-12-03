import { z } from 'zod';
import type {
  CheckExtractionCandidate,
  CrossProjectEvidence,
  CrossProjectRecord,
  ExtractionAdmissionResult,
  ExtractionArtifacts,
  ExtractionCoverage,
  ExtractionPathCoverage,
  ExtractionProtocol,
  ExtractionScope,
  TaskAttempt,
} from './extraction-ports';
import type { ArtifactDigest, IndexedRevision } from './repository-analysis';
import type { StartingMap } from '../domain/observations';
import { AnalysisPhase, AnalysisScopeStatus } from '../domain/repository-analysis';

/** The trusted bundle can validate published transport schemas without attaching provider types. */
export interface ExtractionAdmissionInputs {
  plan(
    indexed: IndexedRevision,
    signal: AbortSignal,
    investigations?: boolean,
  ): Promise<readonly ExtractionScope[]>;
  reconcilePlan?: NonNullable<ExtractionProtocol['reconcilePlan']>;
  joinCrossProjectCalls?(
    indexed: IndexedRevision,
    records: readonly CrossProjectRecord[],
  ): Promise<StartingMap | null>;
  prepare(
    indexed: IndexedRevision,
    scope: ExtractionScope,
    selection: ArtifactDigest | null,
    signal: AbortSignal,
  ): Promise<TaskAttempt>;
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

/** Coordinates independent checking and composes only checked fragment records. */
export class ExtractionAdmission implements ExtractionProtocol {
  readonly requiresInvestigationPlan = true;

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
          }
        | undefined
      >;
    },
  ) {}

  /** Plans work from the sealed index and makes missing project scopes explicit. */
  async plan(indexed: IndexedRevision, signal: AbortSignal): Promise<readonly ExtractionScope[]> {
    const scopes = await this.deps.inputs.plan(indexed, signal, true);
    return scopes.map((scope) =>
      scope.status === AnalysisScopeStatus.Queued
        ? {
            ...scope,
            reason: null,
            phase: AnalysisPhase.Selection,
            investigationProgress: { ordinal: 0, sourceOffset: 0, firstGap: scope.reason },
          }
        : scope,
    );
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
    return {
      kind: 'admitted',
      records,
      coverage,
      ...(result.pathCoverage && { pathCoverage: result.pathCoverage }),
    };
  }

  /** Reuses checked records only at their original workspace and source revision. */
  async compose(
    indexed: IndexedRevision,
    scopes: readonly ExtractionScope[],
  ): Promise<StartingMap | null> {
    const { run } = indexed;
    const maps: StartingMap[] = [];
    const records: CrossProjectRecord[] = [];
    for (const scope of scopes) {
      if (!scope.records) continue;
      const map = admittedFragmentSchema.parse(
        JSON.parse(new TextDecoder().decode(await this.deps.artifacts.read(scope.records))),
      );
      if (
        map.commit !== run.source.commit ||
        map.workspaceId !== run.workspaceId ||
        map.repositoryId !== run.source.sourceCodeRepository.id
      )
        throw new Error('Checked fragment belongs to another workspace or revision.');
      if (map.observations.length > 0) maps.push(map);
      if (scope.attempt && map.crossProjectEvidence?.length)
        records.push({ attempt: scope.attempt, evidence: map.crossProjectEvidence });
    }
    const joined = await this.deps.inputs.joinCrossProjectCalls?.(indexed, records);
    if (joined) maps.push(joined);
    if (maps.length === 0) return null;
    const unique = <T extends { readonly id: string }>(items: readonly T[]) => [
      ...new Map(items.map((item) => [item.id, item])).values(),
    ];
    const scopeLabels = new Map<string, ExtractionCoverage>(
      scopes.map((scope) => [scope.id, scope]),
    );
    const graphScopes = unique(maps.flatMap((map) => map.scopes)).map((scope) => ({
      ...scope,
      label: scopeLabels.get(scope.id)?.label ?? scope.label,
    }));
    const observations = unique(maps.flatMap((map) => map.observations));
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
    return {
      workspaceId: run.workspaceId,
      repositoryId: run.source.sourceCodeRepository.id,
      commit: run.source.commit,
      path: '.',
      ...(scopes.some((scope) => scope.investigationProgress) && { projectionRoot: 'root' }),
      scopes: [{ id: 'root', label: 'Repository', parentId: null }, ...graphScopes],
      elements: [
        ...(scopes.some((scope) => scope.investigationProgress) ? projectNodes : []),
        ...graphElements,
      ],
      relationships: unique(maps.flatMap((map) => map.relationships)),
      observations,
    };
  }
}
