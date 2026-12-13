import { describe, expect, it } from 'vitest';
import snapshotJson from '@narys/semantic-model/fixtures/bank-account.sir.json';
import { RenderAdapter } from '../../../../packages/projection/storybook/src/render-reference';
import { WorkspaceProjectionProvider } from '../projection/workspace-provider';
import { SirProjection } from '@narys/projection/engine';
import { ProjectionWire } from '@narys/projection/wire';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';
import { canonicalLocation } from './canonical-provider';

describe('Canonical projector to reference renderer', () => {
  it('renders the same parent and exact handles after expanding a witnessed callable body', async () => {
    const snapshot = new SirSnapshotSchema().decode(JSON.stringify(snapshotJson));
    const wire = new ProjectionWire();
    const projector = new SirProjection(snapshot, 'fixture');
    const provider = new WorkspaceProjectionProvider('storybook-fixture', async (input, init) => {
      init?.signal?.throwIfAborted();
      if (
        input !== '/api/workspaces/storybook-fixture/projection' ||
        init?.method !== 'POST' ||
        typeof init.body !== 'string'
      ) {
        return new Response(null, { status: 404 });
      }
      const request = wire.projectionRequest(JSON.parse(init.body));
      return Response.json(wire.scene(projector.scene(request)));
    });
    const operation = snapshot.records.find(
      (record) =>
        record.kind === RecordKinds.Operation && record.descriptiveName === 'Process bank account',
    );
    const callable = snapshot.records.find(
      (record) => record.kind === RecordKinds.Callable && record.descriptiveName === 'execute',
    );
    const witness = snapshot.associations.find(
      (relation) =>
        relation.kind === AssociationKinds.ImplementedBy &&
        relation.sourceId === operation?.id &&
        relation.targetId === callable?.id,
    );
    if (!operation || !callable || !witness) throw new Error('Missing fixture implementation.');

    const { request } = canonicalLocation('skip-collapsed', 'Skip branch');
    const destination = {
      label: 'execute',
      request: {
        ...request,
        scope: {
          ...request.scope,
          anchor: { kind: 'record', recordId: callable.id },
          lens: 'body',
          route: [
            {
              kind: 'implementations',
              fromId: operation.id,
              toId: callable.id,
              supportIds: [witness.id],
            },
          ],
        },
      },
    } as const;
    const signal = new AbortController().signal;
    const before = await provider.load(destination, signal);
    if (before.kind !== 'graph') throw new Error('Expected the callable body graph.');
    const root = before.nodes.find(
      (node) => node.identity === 'primary' && node.recordKind === RecordKinds.Sequence,
    );
    if (!root || root.identity !== 'primary') throw new Error('Missing body placement.');
    const expanded = await provider.load(
      {
        ...destination,
        request: { ...destination.request, expandedNodeIds: [root.id] },
      },
      signal,
    );
    if (expanded.kind !== 'graph' || expanded.schemaVersion !== request.schemaVersion)
      throw new Error('Expected the inline body graph.');
    expect(expanded.scopeId).toBe(before.scopeId);
    expect(expanded.sceneId).not.toBe(before.sceneId);

    const { nodes, edges } = RenderAdapter.graph(expanded);
    expect(nodes.find(({ id }) => id === root.id)?.data).toMatchObject({
      primaryId: root.primaryId,
      mode: 'expanded',
    });
    expect(nodes.some(({ parentId }) => parentId === root.id)).toBe(true);
    expect(edges.length).toBeGreaterThan(0);
    for (const { source, target, sourceHandle, targetHandle, data } of edges) {
      if (data.kind !== 'control-flow') throw new Error('Expected a control transfer.');
      expect(nodes.find(({ id }) => id === source)?.handles).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: sourceHandle,
            direction: 'out',
            transitionId: data.transitionId,
          }),
        ]),
      );
      expect(nodes.find(({ id }) => id === target)?.handles).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: targetHandle,
            direction: 'in',
            transitionId: data.transitionId,
          }),
        ]),
      );
    }
  });
});
