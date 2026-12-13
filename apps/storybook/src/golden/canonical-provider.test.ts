import { describe, expect, it } from 'vitest';
import { edgeEndpoints } from '@narys/ui/legacy/workspace/projection-canvas/contracts';
import type { InspectorRequest } from '@narys/projection/inspector-model';
import inspections from '@narys/projection/fixtures/inspector-cases.json';
import { WorkspaceProjectionProvider } from '@narys/ui/legacy/workspace/projection-canvas/workspace-provider';
import { canonicalFixture, canonicalLocation } from './canonical-provider';

describe('Canonical workspace provider with pinned Storybook fixtures', () => {
  const signal = new AbortController().signal;

  it('sends the authorized focus action as an exact projection request', async () => {
    const provider = canonicalFixture();
    const initial = canonicalLocation('save-branch', 'Save account');
    const scene = await provider.load(initial, signal);
    const action = provider.actions(scene).find(({ label }) => label === 'Open Await save');
    expect(action?.destination.request).toEqual(
      canonicalLocation('save-await', 'Await save').request,
    );
    if (!action) throw new Error('Expected the projected Await save action.');

    const focused = await provider.load(action.destination, signal);
    expect(focused.sceneId).toBe(canonicalLocation('save-await', 'Await save').sceneId);
    await expect(provider.load({ ...initial, sceneId: focused.sceneId }, signal)).rejects.toThrow(
      'Projection does not match the requested scene and snapshot.',
    );
  });

  it('keeps projected capability witnesses and exact control-flow ports', async () => {
    const provider = canonicalFixture();
    const capabilities = await provider.load(
      canonicalLocation('service-capabilities', 'Service'),
      signal,
    );
    const collapsed = await provider.load(
      canonicalLocation('skip-collapsed', 'Skip branch'),
      signal,
    );
    const detailed = await provider.load(canonicalLocation('skip-expanded', 'Skip branch'), signal);
    if (capabilities.kind !== 'graph' || collapsed.kind !== 'graph' || detailed.kind !== 'graph') {
      throw new Error('Expected graph scenes.');
    }
    expect(capabilities.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'relation',
          family: 'implementation',
          contributions: [
            expect.objectContaining({
              witness: expect.objectContaining({ associationKind: 'ImplementedBy' }),
            }),
          ],
        }),
      ]),
    );

    const crossing = collapsed.edges.find(
      (edge) => edge.kind === 'control-flow' && edge.qualifier.transitionKind === 'continue',
    );
    if (!crossing || crossing.kind !== 'control-flow')
      throw new Error('Missing continue transfer.');
    const exact = detailed.edges.find(
      (edge) => edge.kind === 'control-flow' && edge.transitionId === crossing.transitionId,
    );
    if (!exact || exact.kind !== 'control-flow') throw new Error('Continue transfer was lost.');
    const collapsedPort = collapsed.ports.find(({ id }) => id === crossing.sourcePortId);
    if (!collapsedPort) throw new Error('Missing collapsed continue port.');
    const ports = new Map(detailed.ports.map((port) => [port.id, port]));
    expect(exact.qualifier).toEqual(crossing.qualifier);
    expect(ports.get(exact.sourcePortId)?.endpointId).toBe(collapsedPort.endpointId);
    expect(edgeEndpoints(exact, ports)).toMatchObject({
      sourceHandle: exact.sourcePortId,
      targetHandle: exact.targetPortId,
    });
    await expect(
      provider.inspect(
        collapsed,
        {
          schemaVersion: collapsed.schemaVersion,
          snapshotId: collapsed.request.scope.snapshotId,
          sceneId: collapsed.sceneId,
          selection: { kind: 'port', id: collapsedPort.id },
          section: 'overview',
        },
        signal,
      ),
    ).resolves.toMatchObject({
      data: {
        detail: {
          kind: 'control-flow',
          transitionId: crossing.transitionId,
          selectedPort: collapsedPort,
        },
      },
    });
  });

  it('opens the exact listed source citation and rejects an unlisted evidence ID', async () => {
    const provider = canonicalFixture();
    const scene = await provider.load(canonicalLocation('save-await', 'Await save'), signal);
    if (scene.kind !== 'graph' || scene.schemaVersion !== '0.1.0-draft.2')
      throw new Error('Expected the original save invocation graph.');
    const node = scene.nodes.find(({ label }) => label === 'Persist bank account');
    if (!node) throw new Error('Missing save invocation.');
    const binding = {
      schemaVersion: scene.schemaVersion,
      sceneId: scene.sceneId,
      snapshotId: scene.request.scope.snapshotId,
      selection: { kind: 'node' as const, id: node.id },
    };
    const overview = await provider.inspect(scene, { ...binding, section: 'overview' }, signal);
    const primary = overview.section === 'overview' ? overview.data.primary : undefined;
    if (!primary) throw new Error('Missing invocation subject.');
    const citation = { kind: 'record', recordId: primary.id } as const;
    const evidence = await provider.inspect(
      scene,
      {
        ...binding,
        section: 'evidence',
        citation,
        page: { offset: 0, limit: 20 },
      },
      signal,
    );
    const location = evidence.section === 'evidence' ? evidence.page.entries[0] : undefined;
    if (!location) throw new Error('Missing listed source location.');
    const source: InspectorRequest = {
      ...binding,
      section: 'source',
      citation,
      evidenceId: location.id,
    };
    await expect(provider.inspect(scene, source, signal)).resolves.toMatchObject({
      section: 'source',
      citation,
      data: {
        status: 'verified',
        location,
        excerpt: expect.stringContaining('await this.repository.save(account);'),
      },
    });
    await expect(
      provider.inspect(scene, { ...source, evidenceId: primary.id }, signal),
    ).rejects.toThrow('The selected workspace information is unavailable.');
  });

  it('rejects same-scene support responses for a different assertion or page', async () => {
    const scene = await canonicalFixture().load(
      canonicalLocation('save-await', 'Await save'),
      signal,
    );
    if (scene.schemaVersion !== '0.1.0-draft.2')
      throw new Error('Expected the pinned fixture scene.');
    const fixture = inspections['claim-support'];
    const selected: InspectorRequest = {
      schemaVersion: scene.schemaVersion,
      snapshotId: scene.request.scope.snapshotId,
      sceneId: scene.sceneId,
      selection: { kind: 'node', id: fixture.request.selection.id },
      section: 'supports',
      assertionId: fixture.request.assertionId,
      page: fixture.request.page,
    };
    const provider = new WorkspaceProjectionProvider('storybook-fixture', () =>
      Promise.resolve(Response.json(fixture.response)),
    );
    await expect(provider.inspect(scene, selected, signal)).resolves.toMatchObject({
      section: 'supports',
      assertionId: selected.assertionId,
    });
    await expect(
      provider.inspect(
        scene,
        {
          ...selected,
          assertionId: `assertion:${'f'.repeat(64)}`,
        },
        signal,
      ),
    ).rejects.toThrow('The inspector response belongs to a different selection.');
    await expect(
      provider.inspect(
        scene,
        {
          ...selected,
          page: { ...selected.page, limit: 20 },
        },
        signal,
      ),
    ).rejects.toThrow('The inspector response belongs to a different selection.');
  });
});
