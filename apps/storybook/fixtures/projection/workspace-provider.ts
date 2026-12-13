import { ProjectionWire } from '@narys/projection/wire';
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
  type ScopedExactScene,
  type ScopedProjectionResult,
} from '@narys/projection/scoped-model';
import { z } from 'zod';
import {
  canonicalId,
  readScene,
  requestMatches,
  sameBinding,
  scopedWire,
  ScopeReadInterruption,
  type ProjectionProvider,
  type ProjectionScene,
  type SceneAction,
  type SceneDestination,
} from './contracts';
const assertionIdSchema = z.string().regex(/^assertion:[a-f0-9]{64}$/u);
const sourceBindingPolicySchema = z.enum([
  '1',
  witnessedSourceBindingVersion,
  'unrecorded',
  'unknown',
]);

/** Provides scenes and evidence from the workspace's authorized, versioned SIR APIs. */
export class WorkspaceProjectionProvider implements ProjectionProvider {
  readonly #base: string;
  #wire: ProjectionWire | undefined;
  readonly #issued = new WeakMap<
    ScopedExactScene,
    Extract<ScopedProjectionResult, { kind: 'exact' }>
  >();
  readonly #transport: typeof fetch;

  public constructor(
    workspaceId: string,
    transport: typeof fetch = (input, init) => fetch(input, init),
  ) {
    this.#transport = transport;

    this.#base = `/api/workspaces/${encodeURIComponent(workspaceId)}`;
  }

  /** Loads only the requested scene and validates the server's binding. */
  public async load(location: SceneDestination, signal: AbortSignal): Promise<ProjectionScene> {
    const response = await this.#request('projection', location.request, signal);
    if (location.request.schemaVersion === scopedProjectionVersion && response.status === 422) {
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
    const raw: unknown = await response.json();
    if (location.request.schemaVersion !== scopedProjectionVersion) return readScene(raw, location);
    const issued = scopedWire().result(raw);
    if (issued.kind === 'limited') {
      if (!requestMatches(location.request, issued.request))
        throw new Error('Projection does not match the requested scope.');
      throw new ScopeReadInterruption('limited', location, issued);
    }
    if (issued.scopeId !== issued.view.scopeId)
      throw new Error('Projection does not match the issued scope.');
    const scene = readScene(issued.view, location);
    this.#issued.set(issued.view, issued);
    return scene;
  }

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
          resultHandle: issued.resultHandle,
          ...(contributionId === undefined ? {} : { contributionId }),
        },
        signal,
      );
      if (!transport.ok) throw new Error('The selected workspace information is unavailable.');
      const protectedResponse = scopedWire().inspectionResponse(await transport.json());
      if (
        protectedResponse.resultId !== issued.resultId ||
        protectedResponse.section === 'contributions' ||
        protectedResponse.contributionId !== contributionId
      )
        throw new Error('The inspector response belongs to a different result.');
      response = protectedResponse;
    } else {
      transport = await this.#request('inspector', request, signal);
      if (!transport.ok) throw new Error('The selected workspace information is unavailable.');
      const raw: unknown = await transport.json();
      response = (this.#wire ??= new ProjectionWire()).inspectionResponse(raw);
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

  #request(
    endpoint: 'projection' | 'inspector',
    body: unknown,
    signal: AbortSignal,
  ): Promise<Response> {
    return this.#transport(`${this.#base}/${endpoint}`, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }
}
