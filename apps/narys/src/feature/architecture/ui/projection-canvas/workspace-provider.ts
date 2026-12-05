import Ajv2020 from 'ajv/dist/2020';
import type { ValidateFunction } from 'ajv';
import type {
  InspectorRequest,
  InspectorResponse,
} from '../../../../../../../docs/design/projection/inspector/src/model';
import inspectorSchema from '../../../../../../../docs/design/projection/inspector/schemas/inspector-response.schema.json';
import { z } from 'zod';
import {
  readScene,
  sameBinding,
  type ProjectionProvider,
  type ProjectionScene,
  type SceneAction,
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

/** Provides scenes and evidence from the workspace's authorized, versioned SIR APIs. */
export class WorkspaceProjectionProvider implements ProjectionProvider {
  private readonly base: string;
  private inspectionSchema: ValidateFunction<InspectorResponse> | undefined;

  constructor(
    workspaceId: string,
    private readonly transport: typeof fetch = (input, init) => fetch(input, init),
  ) {
    this.base = `/api/workspaces/${encodeURIComponent(workspaceId)}`;
  }

  /** Loads the active scope or opens a selected historical comparison snapshot. */
  async initial(signal: AbortSignal, snapshotId?: string): Promise<ProjectionScene | null> {
    const query = snapshotId === undefined ? '' : `?${new URLSearchParams({ snapshotId })}`;
    const result = await this.transport(`${this.base}/projection${query}`, { signal });
    if (result.status === 202 && snapshotId === undefined) return null;
    if (!result.ok) throw new Error('The workspace projection is unavailable.');
    const scene = readScene(await result.json());
    if (snapshotId !== undefined && scene.request.scope.snapshotId !== snapshotId)
      throw new Error('The projection belongs to a different snapshot.');
    return scene;
  }

  /** Loads only the requested scene and validates the server's binding. */
  async load(location: SceneDestination, signal: AbortSignal): Promise<ProjectionScene> {
    return readScene(await this.post('projection', location.request, signal), location);
  }

  /** Builds navigation from the authorized scene's projected actions. */
  actions(scene: ProjectionScene): readonly SceneAction[] {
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

  /** Rejects a response that has changed the selection, scene, revision or citation. */
  async inspect(
    scene: ProjectionScene,
    request: InspectorRequest,
    signal: AbortSignal,
  ): Promise<InspectorResponse> {
    const raw = await this.post('inspector', request, signal);
    this.inspectionSchema ??= new Ajv2020({ strict: true }).compile<InspectorResponse>(
      inspectorSchema,
    );
    if (!this.inspectionSchema(raw)) throw new Error('The inspector response is invalid.');
    const response = raw;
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
      (request.section === 'source' &&
        response.section === 'source' &&
        response.data.location.id !== request.evidenceId)
    )
      throw new Error('The inspector response belongs to a different selection.');
    return response;
  }

  /** Supplies the available before and after snapshot references. */
  async comparisons(signal: AbortSignal) {
    const response = await this.transport(`${this.base}/comparison`, { signal });
    if (!response.ok) throw new Error('Comparisons are unavailable.');
    return changes.parse(await response.json()).map(({ integrationId, comparison }) => ({
      integrationId,
      ...comparison,
      summary: comparison.changes.map(({ kind }) => humanize(kind)),
    }));
  }

  private async post(
    endpoint: 'projection' | 'inspector',
    body: unknown,
    signal: AbortSignal,
  ): Promise<unknown> {
    const result = await this.transport(`${this.base}/${endpoint}`, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!result.ok) throw new Error('The selected workspace information is unavailable.');
    return result.json() as Promise<unknown>;
  }
}
