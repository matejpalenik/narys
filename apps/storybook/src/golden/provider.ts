import manifest from '@narys/projection/fixtures/golden-journey.json';
import additionalFocus from './additional-focus.json';
import {
  canonicalId,
  readLegacyScene,
  sameBinding,
  selectionExists,
  type ProjectionProvider,
  type ProjectionScene,
  type SceneAction,
  type SceneLocation,
  type Selection,
} from '@narys/ui/legacy/workspace/projection-canvas/contracts';
import type {
  ProjectionRequest as LegacyProjectionRequest,
  ProjectionScene as LegacyProjectionScene,
} from '@narys/projection/model';
import { AssociationKinds } from '@narys/semantic-model/vocabulary';

const files = import.meta.glob<unknown>(
  [
    '../../../../packages/projection/contract/fixtures/*.scene.json',
    '../../../../packages/projection/golden/fixtures/*.scene.json',
  ],
  { eager: true, import: 'default' },
);

const iconFiles = import.meta.glob<string>('../../../../packages/projection/assets/icons/*.svg', {
  eager: true,
  import: 'default',
  query: '?url',
});

export const icons = Object.fromEntries(
  Object.entries(iconFiles).flatMap(([path, url]) => {
    const name = path
      .split('/')
      .at(-1)
      ?.replace(/\.svg$/, '');
    return name ? [[name, url]] : [];
  }),
);

const labels = {
  'service-capabilities': 'BankAccountApplicationService',
  'body-detailed': 'execute() body',
  'retry-detailed': 'Retry account processing',
  'retry-body': 'Processing attempt',
  'exception-detailed': 'Process and handle failure',
  'protected-processing': 'Protected processing',
  'operations-detailed': 'Process requested operations',
  'iteration-body': 'Process one operation',
  'skip-decision': 'Skip frozen-account withdrawal?',
  'skip-expanded': 'Skip this operation',
  'skip-collapsed': 'Skip this operation',
  'switch-detailed': 'Select operation type',
  'withdraw-case': 'WITHDRAW case',
  'persistence-decision': 'Any operations processed?',
  'processed-branch': 'Operations processed',
  'dry-run-decision': 'Dry run enabled?',
  'save-branch': 'Save account',
  'save-await': 'Await save',
  'cleanup-detailed': 'Log attempt completion',
  'cleanup-collapsed': 'Log attempt completion',
  'budget-fallback': 'Skip this operation',
  'body-exact': 'Complete executable body',
} satisfies Record<keyof typeof manifest.scenes, string>;

export type GoldenSceneKey = keyof typeof labels;

class GoldenProjection {
  private constructor() {}

  public static isSceneKey(this: void, value: string): value is GoldenSceneKey {
    return Object.hasOwn(labels, value);
  }

  public static fixtureLocation(
    this: void,
    label: string,
    scene: LegacyProjectionScene,
  ): SceneLocation<LegacyProjectionRequest> {
    return { label, sceneId: scene.sceneId, request: scene.request };
  }

  public static loadGolden(
    this: void,
    key: GoldenSceneKey,
  ): { scene: LegacyProjectionScene; location: SceneLocation<LegacyProjectionRequest> } {
    const pin = manifest.scenes[key];
    const file = pin.file.startsWith('../')
      ? `../../../../packages/projection/${pin.file.slice(3)}`
      : `../../../../packages/projection/golden/${pin.file}`;
    const scene = readLegacyScene(files[file]);
    if (
      scene.sceneId !== pin.sceneId ||
      scene.scopeId !== pin.scopeId ||
      scene.kind !== pin.kind ||
      scene.request.scope.snapshotId !== manifest.snapshotId ||
      scene.sourceStatus !== manifest.sourceStatus
    ) {
      throw new Error(`Invalid fixture binding: ${key}`);
    }
    return { scene, location: GoldenProjection.fixtureLocation(labels[key], scene) };
  }

  public static goldenLocation(
    this: void,
    key: GoldenSceneKey,
  ): SceneLocation<LegacyProjectionRequest> {
    const entry = golden.get(key);
    if (!entry) throw new Error(`Unknown golden scene: ${key}`);
    return entry.location;
  }

  public static fixtureActions(this: void, scene: ProjectionScene): readonly SceneAction[] {
    const from = gallery.find(({ location }) => location.sceneId === scene.sceneId);
    const actions: SceneAction[] = [];
    if (from) {
      for (const step of manifest.steps) {
        if (step.from === from.key && GoldenProjection.isSceneKey(step.to)) {
          actions.push(
            GoldenProjection.#verifiedTransition(
              scene,
              GoldenProjection.goldenLocation(step.to),
              step,
            ),
          );
        }
        if (
          step.to === from.key &&
          step.kind === 'detail-change' &&
          GoldenProjection.isSceneKey(step.from)
        ) {
          const detailed = GoldenProjection.#verifiedTransition(
            scene,
            GoldenProjection.goldenLocation(step.from),
            step,
          );
          actions.push(detailed);
          const anchor = scene.request.scope.anchor;
          const placement =
            scene.kind === 'graph' &&
            anchor.kind === 'record' &&
            scene.nodes.find(
              (node) =>
                node.identity === 'primary' &&
                node.mode === 'collapsed' &&
                node.primaryId === anchor.recordId,
            );
          if (placement)
            actions.push({
              ...detailed,
              label: `Expand ${placement.label}`,
              disclosureExpanded: false,
              selection: { kind: 'node', id: placement.id },
            });
        }
      }
    }

    for (const extra of extras.filter(({ fromSceneId }) => fromSceneId === scene.sceneId)) {
      const node =
        scene.kind === 'graph' && scene.nodes.find(({ id }) => id === extra.selectedNodeId);
      const anchor = extra.scene.request.scope.anchor;
      if (
        !node ||
        anchor.kind !== 'record' ||
        !node.navigation.some(
          (action) =>
            action.kind === 'open-focus' &&
            action.anchorId === anchor.recordId &&
            action.lens === extra.scene.request.scope.lens &&
            action.detail === extra.scene.request.detail &&
            action.perspective === extra.scene.request.scope.perspective,
        )
      )
        throw new Error(`Unbound reference focus: ${extra.label}`);
      actions.push({
        label: `Open ${extra.label}`,
        destination: extra.location,
        selection: { kind: 'node', id: node.id },
      });
    }

    if (from?.key === 'budget-fallback' && scene.kind === 'member-list') {
      actions.push(
        GoldenProjection.#verifiedTransition(
          scene,
          GoldenProjection.goldenLocation('skip-expanded'),
          {
            from: 'budget-fallback',
            to: 'skip-expanded',
            kind: 'detail-change',
            canonicalSupportIds: [],
            implementation: 'reference-reprojection',
          },
        ),
      );
    }
    if (from?.key === 'service-capabilities' && scene.kind === 'graph') {
      const implementation = scene.edges.find(
        (edge) =>
          edge.kind === 'relation' &&
          edge.family === 'implementation' &&
          edge.contributions.some(
            ({ witness }) =>
              witness.kind === 'association' &&
              witness.associationKind === AssociationKinds.ImplementedBy,
          ),
      );
      if (implementation?.kind === 'relation')
        actions.push({
          label: 'Follow implementing callable',
          destination: from.location,
          selection: { kind: 'node', id: implementation.sourceNodeId },
          targetSelection: { kind: 'node', id: implementation.targetNodeId },
        });
    }
    return actions;
  }

  public static async inspectGolden(
    this: void,
    scene: ProjectionScene,
    selection: Selection,
    section: string,
    signal: AbortSignal,
  ): Promise<RecordedInspection | undefined> {
    signal.throwIfAborted();
    const admitted = byId.get(scene.sceneId);
    if (
      !admitted ||
      !sameBinding(scene.request, admitted.request) ||
      !selectionExists(admitted, selection)
    ) {
      throw new Error('Inspection selection does not belong to this fixture scene.');
    }
    const requestedBinding = {
      schemaVersion: scene.schemaVersion,
      snapshotId: scene.request.scope.snapshotId,
      sceneId: scene.sceneId,
      section,
      selection,
    };
    const entry = Object.values(manifest.inspections).find(({ request }) =>
      sameBinding(request, requestedBinding),
    );
    if (!entry) return undefined;
    const { scopeId, context, sourceStatus, data, ...responseBinding } = entry.response;
    if (
      !sameBinding(requestedBinding, responseBinding) ||
      scopeId !== scene.scopeId ||
      sourceStatus !== scene.sourceStatus ||
      !sameBinding(context, scene.request.scope.context)
    ) {
      throw new Error('Inspector response does not match the requested fixture selection.');
    }
    return entry.response;
  }

  static #verifiedTransition(
    from: ProjectionScene,
    destination: SceneLocation,
    step: (typeof manifest.steps)[number],
  ) {
    const anchor = destination.request.scope.anchor;
    if (anchor.kind !== 'record') throw new Error('Golden focus must identify an exact record.');
    const selection =
      'selectedNodeId' in step && step.selectedNodeId
        ? { kind: 'node' as const, id: step.selectedNodeId }
        : undefined;
    if (step.kind === 'detail-change' || step.kind === 'budget-change') {
      if (!sameBinding(from.request.scope, destination.request.scope))
        throw new Error('Reprojection changed its scope.');
      const label =
        step.kind === 'budget-change'
          ? 'Budget fallback'
          : destination.request.detail === 'overview'
            ? 'Overview'
            : 'Detailed';
      return { label, destination, treatment: 'reproject' as const };
    }
    const node =
      selection && from.kind === 'graph'
        ? from.nodes.find(({ id }) => id === selection.id)
        : undefined;
    if (!node || !selection) throw new Error(`Transition ${step.to} has no selected placement.`);
    if (step.kind === 'implementation-body' && from.kind === 'graph') {
      const contract = manifest.inspections['execute-contract'];
      const implementing = from.edges.find(
        (edge) =>
          edge.kind === 'relation' &&
          edge.family === 'implementation' &&
          edge.targetNodeId === node.id &&
          edge.contributions.some(
            (item) =>
              item.witness.kind === 'association' &&
              item.witness.associationKind === AssociationKinds.ImplementedBy &&
              item.targetId === canonicalId(node) &&
              step.canonicalSupportIds.includes(item.witness.associationId),
          ),
      );
      if (
        !implementing ||
        contract.request.sceneId !== from.sceneId ||
        contract.request.selection.id !== node.id ||
        contract.response.data.detail.bodyId !== anchor.recordId ||
        !step.canonicalSupportIds.includes(anchor.recordId)
      ) {
        throw new Error(
          'Callable-body transition does not match the implementation witness and pinned body.',
        );
      }
      return { label: 'Open execute() body', destination, selection, targetOnly: true };
    }
    if (
      !node.navigation.some(
        (action) =>
          action.kind === 'open-focus' &&
          action.anchorId === anchor.recordId &&
          action.lens === destination.request.scope.lens &&
          action.detail === destination.request.detail &&
          action.perspective === destination.request.scope.perspective,
      )
    ) {
      throw new Error(`Unsupported focus transition: ${step.to}`);
    }
    return { label: `Open ${node.label}`, destination, selection };
  }
}

export const goldenLocation = GoldenProjection.goldenLocation;
export const inspectGolden = GoldenProjection.inspectGolden;

const golden = new Map(
  Object.keys(labels)
    .filter(GoldenProjection.isSceneKey)
    .map((key) => [key, GoldenProjection.loadGolden(key)]),
);
const extras = additionalFocus.map((item) => {
  const scene = readLegacyScene(item.scene);
  if (
    scene.request.scope.snapshotId !== manifest.snapshotId ||
    scene.sourceStatus !== manifest.sourceStatus
  ) {
    throw new Error(`Invalid supplemental focus: ${item.label}`);
  }
  return { ...item, scene, location: GoldenProjection.fixtureLocation(item.label, scene) };
});

const byId = new Map([...golden.values(), ...extras].map(({ scene }) => [scene.sceneId, scene]));

export const gallery = [...golden].map(([key, { location }]) => ({ key, location }));
export const goldenTransitions = manifest.steps;

export const goldenProvider = {
  async load(location, signal) {
    signal.throwIfAborted();
    const scene = location.sceneId ? byId.get(location.sceneId) : undefined;
    if (!scene || !sameBinding(scene.request, location.request))
      throw new Error('No fixture matches this projection request.');
    return scene;
  },
  actions: GoldenProjection.fixtureActions,
} satisfies ProjectionProvider;

export type RecordedInspection =
  (typeof manifest.inspections)[keyof typeof manifest.inspections]['response'];
