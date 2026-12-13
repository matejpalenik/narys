import Ajv2020 from 'ajv/dist/2020';
import type { ValidateFunction } from 'ajv';
import type { InspectorResponse, PageRequest } from '@narys/projection/inspector-model';
import {
  interpretedDescriptionHeader,
  interpretedLabelHeader,
  sourceBindingPolicyHeader,
  witnessedSourceBindingVersion,
  type SourceBindingPolicyId,
} from '@narys/projection/workspace-inspection-provenance';
import {
  scopedProjectionVersion,
  type ProjectionInspectionRequest,
  type ProjectionInspectionResponse,
  type ScopedContributionPageResponse,
  type ScopedExactScene,
  type ScopedProjectionResult,
} from '@narys/projection/scoped-model';
import inspectorSchema from '@narys/projection/inspector-response.schema.json';
import { z } from 'zod';
import {
  canonicalId,
  isScopedVersion,
  readScene,
  requestMatches,
  sameBinding,
  scopedWire,
  ScopeReadInterruption,
  type ProjectionProvider,
  type ProjectionScene,
  type SceneAction,
  type SceneComparison,
  type SceneDestination,
} from './contracts';
import { humanize } from './presentation';

const changes = z.array(
  z.object({
    integrationId: z.string(),
    comparison: z.object({
      baseline: z.string(),
      target: z.string(),
      changes: z.array(
        z.object({
          kind: z.enum(['added', 'removed', 'modified', 'relocated', 'unchanged', 'undetermined']),
        }),
      ),
    }),
  }),
);
const snapshotIdSchema = z.string().regex(/^urn:narys:sir:snapshot:[a-f0-9]{64}$/);
const recordIdSchema = z.string().regex(/^urn:narys:sir:record:[a-f0-9]{64}$/);
const assertionIdSchema = z.string().regex(/^assertion:[a-f0-9]{64}$/u);
const sourceBindingPolicySchema = z.enum([
  '1',
  witnessedSourceBindingVersion,
  'unrecorded',
  'unknown',
]);
const comparedSubject = z.object({
  id: recordIdSchema,
  label: z.string().min(1),
});
const comparisonCoverage = z.object({
  scopeId: recordIdSchema,
  completeKinds: z.array(z.string().min(1)),
  completePredicates: z.array(z.string().min(1)),
});
const relationshipUncertainty = z.enum(['insufficient-coverage', 'insufficient-evidence']);
const comparedRelationship = z.object({
  id: z.string().regex(/^urn:narys:sir:association:[a-f0-9]{64}$/),
  kind: z.enum(['StructuralPart', 'Declares', 'DependsOn', 'ExposesOperation', 'ImplementedBy']),
  sourceId: recordIdSchema,
  targetId: recordIdSchema,
});
const relationshipChange = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('added'), after: comparedRelationship }),
  z.object({ kind: z.literal('removed'), before: comparedRelationship }),
  z
    .object({
      kind: z.literal('undetermined'),
      reason: relationshipUncertainty,
      before: comparedRelationship.optional(),
      after: comparedRelationship.optional(),
    })
    .refine(({ before, after }) => before !== undefined || after !== undefined),
]);
const architecturePair = z.object({
  schemaVersion: z.literal('narys-architecture-comparison/v1'),
  policyVersion: z.enum(['narys-source-correspondence/v1', 'narys-source-correspondence/v2']),
  pairId: z.string().regex(/^pair:[a-f0-9]{64}$/),
  baseline: snapshotIdSchema,
  target: snapshotIdSchema,
  purpose: z.object({
    kind: z.enum(['branch-landing', 'pull-request-contribution', 'same-revision-correction']),
  }),
  nature: z.enum(['source-revision', 'same-revision-knowledge']),
  outcome: z.enum(['compared', 'incompatible', 'work-limited']),
  baselineCoverage: comparisonCoverage,
  targetCoverage: comparisonCoverage,
  subjectCount: z.int().nonnegative(),
  relationshipCount: z.int().nonnegative(),
  changedSubjectCount: z.int().nonnegative(),
  changedRelationshipCount: z.int().nonnegative(),
  subjectChanges: z
    .array(
      z.object({
        kind: z.enum(['added', 'removed', 'modified', 'relocated', 'source-only', 'undetermined']),
        before: comparedSubject.optional(),
        after: comparedSubject.optional(),
        reason: relationshipUncertainty.or(z.literal('ambiguous-correspondence')).optional(),
      }),
    )
    .max(24),
  relationshipChanges: z.array(relationshipChange).max(24),
  relationshipLabels: z
    .object({
      baseline: z.array(comparedSubject).max(48),
      target: z.array(comparedSubject).max(48),
    })
    .optional(),
});

export type WorkspaceArchitecturePair = z.infer<typeof architecturePair>;
export type { ComparisonSide } from './contracts';

/** Provides scenes and evidence from the workspace's authorized, versioned SIR APIs. */
export class WorkspaceProjectionProvider implements ProjectionProvider {
  readonly #base: string;
  #inspectionSchema: ValidateFunction<InspectorResponse> | undefined;
  readonly #issued: WeakMap<
    ScopedExactScene,
    {
      readonly result: Extract<ScopedProjectionResult, { kind: 'exact' }>;
      readonly comparison: SceneComparison | undefined;
    }
  > = new WeakMap<
    ScopedExactScene,
    {
      readonly result: Extract<ScopedProjectionResult, { kind: 'exact' }>;
      readonly comparison: SceneComparison | undefined;
    }
  >();
  readonly #transport: typeof fetch;
  readonly #scopedProjection: boolean;

  public constructor(
    workspaceId: string,
    transport: typeof fetch = (input, init) => fetch(input, init),
    scopedProjection = false,
  ) {
    this.#transport = transport;
    this.#scopedProjection = scopedProjection;

    this.#base = `/api/workspaces/${encodeURIComponent(workspaceId)}`;
  }

  /** Loads the active scope or opens a selected historical comparison snapshot. */
  public async initial(
    signal: AbortSignal,
    snapshotId?: string,
    pair?: SceneComparison,
  ): Promise<ProjectionScene | null> {
    const parameters = new URLSearchParams();
    if (pair !== undefined) {
      parameters.set('pairId', pair.id);
      parameters.set('side', pair.side);
    } else if (snapshotId !== undefined) parameters.set('snapshotId', snapshotId);
    if (this.#scopedProjection) parameters.set('projectionVersion', scopedProjectionVersion);
    const query = parameters.size === 0 ? '' : `?${parameters.toString()}`;
    const result = await this.#transport(`${this.#base}/projection${query}`, { signal });
    if (result.status === 202 && snapshotId === undefined) return null;
    if (!result.ok) throw new Error('The workspace projection is unavailable.');
    const raw: unknown = await result.json();
    const scene = isScopedVersion(raw) ? this.#receiveScoped(raw, undefined, pair) : readScene(raw);
    if (snapshotId !== undefined && scene.request.scope.snapshotId !== snapshotId)
      throw new Error('The projection belongs to a different snapshot.');
    return scene;
  }

  /** Loads only the requested scene and validates the server's binding. */
  public async load(location: SceneDestination, signal: AbortSignal): Promise<ProjectionScene> {
    if (location.request.schemaVersion !== scopedProjectionVersion)
      return readScene(await this.#post('projection', location.request, signal), location);
    const response = await this.#request(
      'projection',
      location.request,
      signal,
      location.comparison,
    );
    if (response.status === 422) {
      const error = z.object({ error: z.string() }).safeParse(await response.json());
      if (error.success) {
        switch (error.data.error) {
          case 'unknown-context':
          case 'unsupported-context':
          case 'incompatible-contexts':
            throw new ScopeReadInterruption('context-refused', location);
          case 'reader-limit':
            throw new ScopeReadInterruption('limited', location);
        }
      }
    }
    if (!response.ok) throw new Error('The selected workspace information is unavailable.');
    return this.#receiveScoped(await response.json(), location);
  }

  #receiveScoped(
    raw: unknown,
    location?: SceneDestination,
    comparison = location?.comparison,
  ): ProjectionScene {
    const issued = scopedWire().result(raw);
    if (issued.kind === 'limited') {
      if (location !== undefined && !requestMatches(location.request, issued.request))
        throw new Error('Projection does not match the requested scope.');
      throw new ScopeReadInterruption(
        'limited',
        location ?? { label: 'Workspace', request: issued.request },
        issued,
      );
    }
    if (issued.scopeId !== issued.view.scopeId)
      throw new Error('Projection does not match the issued scope.');
    const scene = readScene(issued.view, location);
    this.#issued.set(issued.view, { result: issued, comparison });
    return scene;
  }

  /** Exposes only the continuation issued for the currently displayed page. */
  public continuation(scene: ProjectionScene): SceneDestination | undefined {
    if (scene.schemaVersion !== scopedProjectionVersion || scene.kind !== 'member-list')
      return undefined;
    const continuation = this.#issued.get(scene)?.result.continuation;
    return continuation === undefined
      ? undefined
      : {
          label: 'Scope members',
          request: { ...scene.request, continuation },
        };
  }

  /** Builds navigation from the authorized scene's projected actions. */
  public actions(scene: ProjectionScene): readonly SceneAction[] {
    if (scene.schemaVersion === scopedProjectionVersion) {
      const actions = this.#scopedActions(scene);
      return [...actions, ...this.#receivingOperationActions(scene, actions)];
    }
    const selections =
      scene.kind === 'graph'
        ? scene.nodes.map(({ id, label, navigation }) => ({
            id,
            label,
            navigation,
            kind: 'node' as const,
          }))
        : scene.page.entries.map(({ recordId, label, navigation }) => ({
            id: recordId,
            label,
            navigation,
            kind: 'member' as const,
          }));
    return selections.flatMap(({ id, label, navigation, kind }) =>
      navigation.flatMap((action) => {
        if (
          action.kind === 'expand-inline' ||
          (action.lens !== 'behaviour' && action.lens !== 'capabilities')
        )
          return [];
        return [
          {
            label: action.kind === 'open-focus' ? `Open ${label}` : `Follow ${label}`,
            selection: { id, kind },
            destination: {
              label,
              request: {
                ...scene.request,
                scope: {
                  ...scene.request.scope,
                  anchor: {
                    kind: 'record',
                    recordId: action.kind === 'open-focus' ? action.anchorId : action.targetId,
                  },
                  lens: action.lens,
                  perspective: action.perspective,
                  route: [],
                },
                detail: action.detail,
                mode: action.lens === 'behaviour' ? 'control-flow' : 'architecture',
                expandedNodeIds: [],
              },
            },
          } satisfies SceneAction,
        ];
      }),
    );
  }

  #receivingOperationActions(
    scene: ScopedExactScene,
    actions: readonly SceneAction[],
  ): readonly SceneAction[] {
    if (scene.kind !== 'graph') return [];
    const displayed = new Map(scene.nodes.map((node) => [node.id, node]));
    const operations = new Map(
      actions.flatMap((action) =>
        action.selection?.kind === 'node' &&
        action.treatment === 'reproject' &&
        action.destination.request.scope.lens === 'capabilities'
          ? [[action.selection.id, action] as const]
          : [],
      ),
    );
    return scene.edges.flatMap((edge): readonly SceneAction[] => {
      if (
        edge.kind !== 'relation' ||
        edge.family !== 'request' ||
        edge.derivation !== 'derived' ||
        edge.contributions.length !== 1
      )
        return [];
      const contribution = edge.contributions[0];
      const target = displayed.get(edge.targetNodeId);
      if (
        contribution?.witness.kind !== 'qualified' ||
        contribution.witness.recordKind !== 'frontend_backend_bridge.ReceiverAssessment' ||
        target === undefined
      )
        return [];
      const label = 'Open receiving operation';
      const selection = { kind: 'edge', id: edge.id } as const;
      if (target.recordKind === 'Operation' && canonicalId(target) === contribution.targetId) {
        return [
          {
            label,
            selection,
            targetSelection: { kind: 'node', id: target.id },
            recordSelectionHistory: true,
            destination: { label: target.label, sceneId: scene.sceneId, request: scene.request },
          },
        ];
      }
      const capabilities = operations.get(target.id);
      const anchor = capabilities?.destination.request.scope.anchor;
      return capabilities === undefined ||
        anchor?.kind !== 'record' ||
        anchor.recordId !== canonicalId(target)
        ? []
        : [
            {
              ...capabilities,
              label,
              selection,
              inspectRecordId: contribution.targetId,
            },
          ];
    });
  }

  #scopedActions(scene: ScopedExactScene): readonly SceneAction[] {
    const visible = new Map(
      scene.kind === 'graph'
        ? scene.nodes.map(
            ({ id, label, navigation, ...node }) =>
              [
                id,
                {
                  label,
                  navigation,
                  expanded: node.identity === 'primary' && node.mode === 'expanded',
                },
              ] as const,
          )
        : scene.page.entries.map(
            ({ recordId, label, navigation }) =>
              [recordId, { label, navigation, expanded: false }] as const,
          ),
    );
    return (scene.destinations ?? []).flatMap(
      ({ selectionId, actionIndex, route, eligibleContextIds }): readonly SceneAction[] => {
        const entry = visible.get(selectionId);
        const action = entry?.navigation[actionIndex];
        if (entry === undefined || action === undefined) return [];
        const { label, expanded } = entry;
        const selection = {
          kind: scene.kind === 'graph' ? 'node' : 'member',
          id: selectionId,
        } as const;
        if (action.kind === 'expand-inline') {
          const hidden = new Set([selectionId]);
          if (expanded && scene.kind === 'graph') {
            const children = new Map<string, string[]>();
            for (const node of scene.nodes) {
              if (node.identity !== 'primary' || node.parentNodeId === undefined) continue;
              const siblings = children.get(node.parentNodeId) ?? [];
              siblings.push(node.id);
              children.set(node.parentNodeId, siblings);
            }
            for (const id of hidden) for (const child of children.get(id) ?? []) hidden.add(child);
          }
          return [
            {
              label: `${expanded ? 'Collapse' : 'Expand'} ${label}`,
              selection,
              treatment: 'inline',
              disclosureExpanded: expanded,
              destination: {
                label,
                request: {
                  ...scene.request,
                  expandedNodeIds: expanded
                    ? scene.request.expandedNodeIds.filter((id) => !hidden.has(id))
                    : [...scene.request.expandedNodeIds, selectionId],
                },
              },
            } satisfies SceneAction,
          ];
        }
        const target = action.kind === 'open-focus' ? action.anchorId : action.targetId;
        const mode = action.perspective === 'behaviour' ? 'control-flow' : 'architecture';
        const labelByLens = {
          structure: 'structure',
          capabilities: 'operations',
          implementations: 'implementation',
          body: 'body',
          behaviour: 'behavior',
          workflow: 'workflows',
        } as const;
        const description = Object.hasOwn(labelByLens, action.lens)
          ? labelByLens[action.lens as keyof typeof labelByLens]
          : undefined;
        const sameView =
          target ===
            (scene.request.scope.anchor.kind === 'record'
              ? scene.request.scope.anchor.recordId
              : undefined) &&
          action.lens === scene.request.scope.lens &&
          action.detail === scene.request.detail;
        if (sameView && eligibleContextIds === undefined) return [];
        const actionLabel =
          action.kind === 'follow-reference'
            ? `Follow ${label}`
            : `Open ${label}${description === undefined ? '' : ` ${description}`}`;
        const requiresChoice = (eligibleContextIds?.length ?? 0) > 1;
        return (eligibleContextIds ?? [undefined]).map((contextId): SceneAction => ({
          label: requiresChoice || sameView ? `${actionLabel} in ${contextId}` : actionLabel,
          selection,
          ...(requiresChoice ? { requiresChoice: true } : {}),
          treatment: 'reproject',
          destination: {
            label,
            request: {
              ...scene.request,
              scope: {
                ...scene.request.scope,
                anchor: { kind: 'record', recordId: target },
                lens: action.lens,
                perspective: action.perspective,
                route,
                ...(contextId === undefined
                  ? {}
                  : { context: { kind: 'selected', ids: [contextId] } }),
              },
              detail: action.detail,
              mode,
              expandedNodeIds: [],
            },
          },
        }));
      },
    );
  }

  /** Rejects a response that has changed the selection, scene, revision or citation. */
  public async inspect(
    scene: ProjectionScene,
    request: ProjectionInspectionRequest,
    signal: AbortSignal,
    contributionId?: string,
  ): Promise<
    ProjectionInspectionResponse & {
      readonly admissionPolicy?: SourceBindingPolicyId;
      readonly interpretedLabel?: boolean;
      readonly descriptionAssertionId?: string;
    }
  > {
    let response: ProjectionInspectionResponse;
    let transport: Response;
    if (scene.schemaVersion === scopedProjectionVersion) {
      const issued = this.#issued.get(scene);
      if (issued === undefined) throw new Error('The issued projection is unavailable.');
      transport = await this.#request(
        'inspector',
        {
          ...request,
          resultHandle: issued.result.resultHandle,
          ...(contributionId === undefined ? {} : { contributionId }),
        },
        signal,
        issued.comparison,
      );
      if (!transport.ok) throw new Error('The selected workspace information is unavailable.');
      const protectedResponse = scopedWire().inspectionResponse(await transport.json());
      if (
        protectedResponse.resultId !== issued.result.resultId ||
        protectedResponse.section === 'contributions' ||
        protectedResponse.contributionId !== contributionId
      )
        throw new Error('The inspector response belongs to a different result.');
      response = protectedResponse;
    } else {
      transport = await this.#request('inspector', request, signal);
      if (!transport.ok) throw new Error('The selected workspace information is unavailable.');
      const raw: unknown = await transport.json();
      this.#inspectionSchema ??= new Ajv2020({ strict: true }).compile<InspectorResponse>(
        inspectorSchema,
      );
      if (!this.#inspectionSchema(raw)) throw new Error('The inspector response is invalid.');
      response = raw;
    }
    if (
      response.schemaVersion !== request.schemaVersion ||
      response.section !== request.section ||
      response.sceneId !== request.sceneId ||
      response.scopeId !== scene.scopeId ||
      response.snapshotId !== request.snapshotId ||
      response.sourceStatus !== scene.sourceStatus ||
      !sameBinding(response.context, scene.request.scope.context) ||
      !sameBinding(response.selection, request.selection) ||
      ('citation' in request &&
        (!('citation' in response) || !sameBinding(response.citation, request.citation))) ||
      ('page' in request &&
        (!('page' in response) ||
          response.page.offset !== request.page.offset ||
          response.page.limit !== request.page.limit)) ||
      (request.section === 'supports' &&
        (!('assertionId' in response) || response.assertionId !== request.assertionId)) ||
      (request.section === 'source' &&
        response.section === 'source' &&
        response.data.location.id !== request.evidenceId)
    )
      throw new Error('The inspector response belongs to a different selection.');
    if (response.section !== 'overview') return response;
    const description = assertionIdSchema.safeParse(
      transport.headers.get(interpretedDescriptionHeader),
    );
    const policy = sourceBindingPolicySchema.safeParse(
      transport.headers.get(sourceBindingPolicyHeader),
    );
    return {
      ...response,
      admissionPolicy: policy.success ? policy.data : 'unknown',
      interpretedLabel: transport.headers.get(interpretedLabelHeader) === 'ai',
      ...(description.success ? { descriptionAssertionId: description.data } : {}),
    };
  }

  /** Loads an authorized contribution page from the selected exact graph. */
  public async contributions(
    scene: ScopedExactScene,
    edgeId: string,
    page: PageRequest,
    signal: AbortSignal,
  ): Promise<ScopedContributionPageResponse['page']> {
    const issued = this.#issued.get(scene);
    if (issued === undefined) throw new Error('The issued projection is unavailable.');
    const selection = { kind: 'edge', id: edgeId } as const;
    const response = scopedWire().inspectionResponse(
      await this.#post(
        'inspector',
        {
          section: 'contributions',
          schemaVersion: scene.schemaVersion,
          sceneId: scene.sceneId,
          snapshotId: scene.request.scope.snapshotId,
          selection,
          page,
          resultHandle: issued.result.resultHandle,
        },
        signal,
        issued.comparison,
      ),
    );
    if (
      response.section !== 'contributions' ||
      response.resultId !== issued.result.resultId ||
      response.sceneId !== scene.sceneId ||
      response.scopeId !== scene.scopeId ||
      response.snapshotId !== scene.request.scope.snapshotId ||
      response.sourceStatus !== scene.sourceStatus ||
      response.page.offset !== page.offset ||
      response.page.limit !== page.limit ||
      !sameBinding(response.selection, selection) ||
      !sameBinding(response.context, scene.request.scope.context)
    )
      throw new Error('Contributions do not match the selected relationship.');
    return response.page;
  }

  /** Prevents a fresh authorization from sharing evidence cached under a previous result handle. */
  public inspectionKey(scene: ProjectionScene): string | undefined {
    return scene.schemaVersion === scopedProjectionVersion
      ? this.#issued.get(scene)?.result.resultHandle
      : undefined;
  }

  /** Supplies the available before and after snapshot references. */
  public async comparisons(signal: AbortSignal) {
    const response = await this.#transport(`${this.#base}/comparison`, { signal });
    if (!response.ok) throw new Error('Comparisons are unavailable.');
    return changes.parse(await response.json()).map(({ integrationId, comparison }) => ({
      integrationId,
      ...comparison,
      summary: comparison.changes.map(({ kind }) => humanize(kind)),
    }));
  }

  /** Retrieves the authorized bounded review for the latest or a retained exact comparison. */
  public async architectureComparison(
    signal: AbortSignal,
    pairId?: string,
  ): Promise<WorkspaceArchitecturePair | null> {
    const query = new URLSearchParams({ format: 'architecture' });
    if (pairId !== undefined) query.set('pairId', pairId);
    const response = await this.#transport(`${this.#base}/comparison?${query}`, { signal });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('The architecture comparison is unavailable.');
    const comparison = architecturePair.parse(await response.json());
    if (pairId !== undefined && comparison.pairId !== pairId)
      throw new Error('The response belongs to a different comparison.');
    return comparison;
  }

  async #post(
    endpoint: 'projection' | 'inspector',
    body: unknown,
    signal: AbortSignal,
    comparison?: SceneComparison,
  ): Promise<unknown> {
    const result = await this.#request(endpoint, body, signal, comparison);
    if (!result.ok) throw new Error('The selected workspace information is unavailable.');
    return result.json() as Promise<unknown>;
  }

  #request(
    endpoint: 'projection' | 'inspector',
    body: unknown,
    signal: AbortSignal,
    comparison?: SceneComparison,
  ): Promise<Response> {
    const query =
      comparison === undefined
        ? ''
        : '?' + new URLSearchParams({ pairId: comparison.id, side: comparison.side }).toString();
    return this.#transport(`${this.#base}/${endpoint}${query}`, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }
}
