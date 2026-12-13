import { describe, expect, it } from 'vitest';
import mapping from '@narys/projection/mapping-registry.json';
import policy from '@narys/projection/edge-policy.json';
import type { GraphScene } from '@narys/projection/model';
import { readScene } from '../projection/contracts';
import { RenderAdapter } from '../../../../packages/projection/storybook/src/render-reference';
import {
  gallery,
  goldenLocation,
  goldenProvider,
  goldenTransitions,
  icons,
  inspectGolden,
} from './provider';

async function graph(key: Parameters<typeof goldenLocation>[0]) {
  const scene = await goldenProvider.load(goldenLocation(key), new AbortController().signal);
  if (scene.kind !== 'graph') throw new Error(`${key} is not a graph`);
  return scene;
}

describe('golden projection transport and adapter', () => {
  it('resolves registered visual kinds and every declared icon', () => {
    expect(Object.keys(mapping.projectionKinds).length).toBeGreaterThan(0);
    for (const entry of [
      ...Object.values(mapping.recordKinds),
      ...Object.values(mapping.projectionKinds),
    ]) {
      if ('icon' in entry && entry.icon) expect(icons[entry.icon]).toBeDefined();
    }
    for (const entry of Object.values(mapping.facets)) {
      if ('iconOverride' in entry && entry.iconOverride)
        expect(icons[entry.iconOverride]).toBeDefined();
    }
    for (const role of Object.values(mapping.semanticRoles)) expect(icons[role.icon]).toBeDefined();
    expect(
      Object.values(policy.associations).some((entry) => entry.family === 'implementation'),
    ).toBe(true);
  });

  it('validates all 22 projections and resolves all 20 manifest transitions', async () => {
    expect(gallery).toHaveLength(22);
    expect(goldenTransitions).toHaveLength(20);
    const signal = new AbortController().signal;
    for (const { key, location } of gallery) {
      const scene = readScene(await goldenProvider.load(location, signal), location);
      const actions = goldenProvider.actions(scene);
      for (const step of goldenTransitions.filter(({ from }) => from === key)) {
        const to = gallery.find(({ key: destination }) => destination === step.to);
        expect(to).toBeDefined();
        expect(actions.some((action) => action.destination.sceneId === to?.location.sceneId)).toBe(
          true,
        );
      }
    }
  });

  it('preserves every placement, canonical record, port, and relationship occurrence', async () => {
    const signal = new AbortController().signal;
    for (const { location } of gallery) {
      const scene = await goldenProvider.load(location, signal);
      if (scene.kind !== 'graph') continue;
      const adapted = RenderAdapter.graph(scene);
      expect(adapted.nodes.map(({ id }) => id).sort()).toEqual(
        scene.nodes.map(({ id }) => id).sort(),
      );
      expect(
        adapted.nodes.flatMap(({ handles }) => handles).sort((a, b) => a.id.localeCompare(b.id)),
      ).toEqual([...scene.ports].sort((a, b) => a.id.localeCompare(b.id)));
      const portOwners = new Map(scene.ports.map(({ id, nodeId }) => [id, nodeId]));
      for (const node of adapted.nodes) {
        expect(node.data).toBe(scene.nodes.find(({ id }) => id === node.id));
        const projection = node.data;
        expect(node.parentId).toBe(
          projection.identity === 'primary' ? projection.parentNodeId : undefined,
        );
      }
      expect(adapted.edges.map(({ id }) => id)).toEqual(scene.edges.map(({ id }) => id));
      for (const edge of adapted.edges) {
        const projected = edge.data;
        expect(projected).toBe(scene.edges.find(({ id }) => id === edge.id));
        if (projected?.kind !== 'control-flow') continue;
        expect(edge.sourceHandle).toBe(projected.sourcePortId);
        expect(edge.targetHandle).toBe(projected.targetPortId);
        expect(edge.source).toBe(portOwners.get(projected.sourcePortId));
        expect(edge.target).toBe(portOwners.get(projected.targetPortId));
      }
    }
    const body = await graph('body-exact');
    expect(body.nodes).toHaveLength(86);
    expect(body.edges).toHaveLength(89);
  });

  it('keeps canonical continue ownership and the four independent cleanup completions', async () => {
    const continueTarget = (scene: GraphScene) => {
      const flow = scene.edges.find(
        (edge) => edge.kind === 'control-flow' && edge.qualifier.transitionKind === 'continue',
      );
      if (flow?.kind !== 'control-flow') throw new Error('Missing continue');
      return {
        id: flow.transitionId,
        target: scene.ports.find(({ id }) => id === flow.targetPortId)?.endpointId,
      };
    };
    expect(continueTarget(await graph('skip-expanded'))).toEqual(
      continueTarget(await graph('skip-collapsed')),
    );
    const cleanup = RenderAdapter.graph(await graph('cleanup-collapsed'));
    const tokens = cleanup.edges.flatMap(({ data: edge }) => {
      return edge?.kind === 'control-flow' &&
        edge.qualifier.transitionKind === 'finally-resume' &&
        edge.qualifier.cleanup
        ? [edge.qualifier.cleanup.token]
        : [];
    });
    expect(tokens.sort()).toEqual([
      'handler-exception',
      'next-attempt',
      'propagate-error',
      'return-result',
    ]);
    const labels = new Map(cleanup.nodes.map(({ id, data }) => [id, data.label]));
    const parallel = cleanup.edges.filter(
      ({ source, target }) =>
        labels.get(source) === 'Log attempt completion' && labels.get(target) === 'Propagate error',
    );
    expect(parallel).toHaveLength(3);
    expect(new Set(parallel.map(({ sourceHandle }) => sourceHandle)).size).toBe(3);
  });

  it('rejects invalid endpoints and selections without inventing target relationships', async () => {
    const save = await graph('save-await');
    expect(save.edges.every(({ kind }) => kind === 'control-flow')).toBe(true);
    const edge = save.edges[0];
    if (edge?.kind !== 'control-flow') throw new Error('Missing flow edge');
    expect(() =>
      RenderAdapter.graph({
        ...save,
        edges: [{ ...edge, sourcePortId: 'missing' }, ...save.edges.slice(1)],
      }),
    ).toThrow('Invalid flow ports');
    await expect(
      inspectGolden(
        save,
        { kind: 'node', id: 'foreign' },
        'overview',
        new AbortController().signal,
      ),
    ).rejects.toThrow('Inspection selection does not belong');
  });
});
