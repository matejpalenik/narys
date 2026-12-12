import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@narys/semantic-model';
import type { ProjectionRequest } from '@narys/projection/model';
import { freezeSnapshot, digest, RecursiveProjection } from '../taskboard/recursive-projection';

import taskboard from '../taskboard/taskboard.sir.json';
import bankAccount from '@narys/semantic-model/fixtures/bank-account.sir.json';
import { RecordKinds } from '@narys/semantic-model/vocabulary';

const snapshot = freezeSnapshot(taskboard as unknown as Snapshot);
const provider = new RecursiveProjection(snapshot);
const anchor = snapshot.records.find(
  (record) =>
    record.kind === RecordKinds.Application &&
    record.descriptiveName === 'TaskBoard Next.js application',
);
if (!anchor) throw new Error('Missing fixture application');
const cancel = new AbortController().signal;
const initial = () => provider.initial(anchor.id, 'TaskBoard');
type Scene = Awaited<ReturnType<typeof provider.load>>;
async function act(scene: Scene, prefix: string) {
  const action = provider.actions(scene).find((item) => item.label.startsWith(prefix));
  if (!action)
    throw new Error(
      `Missing action: ${prefix}. Available actions: ${provider
        .actions(scene)
        .map((a) => a.label)
        .join(', ')}`,
    );
  expect(action.treatment).toBe('inline');
  return provider.load(action.destination, cancel);
}

describe('TaskBoard responsibility projection', () => {
  it('derives and restores the complete journey with one immutable snapshot', async () => {
    const digestBefore = await digest(JSON.stringify(snapshot));
    const overview = await provider.load(await initial(), cancel);
    if (overview.kind !== 'graph') throw new Error('Overview must fit');
    expect(overview.nodes.map((node) => node.label)).toEqual([
      'Frontend',
      'Backend',
      'Authentication',
      'Database',
    ]);
    expect(overview.edges).toHaveLength(4);
    let next: Scene = overview;
    for (const action of [
      'Expand Frontend',
      'Expand Authentication',
      'Expand Backend',
      'Expand Database',
    ])
      next = await act(next, action);
    if (next.kind !== 'graph') throw new Error('Capabilities must fit');
    expect(next.nodes.map((node) => node.label)).toEqual(
      expect.arrayContaining([
        'Check project access',
        'Resolve session',
        'project_members',
        'tasks',
        'Complete or reopen tasks',
        expect.stringMatching(/^Apply task operations · PATCH/),
      ]),
    );
    expect(next.edges.some((edge) => edge.kind === 'relation' && edge.family === 'request')).toBe(
      true,
    );
    for (const action of [
      'Expand Apply task operations · PATCH',
      'Expand PATCH',
      'Expand PATCH request body',
      'Expand Request task operations',
      'Expand Await application service',
      'Reveal implementation from Apply task operations service',
      'Expand execute',
      'Expand Task-operation service body',
      'Expand Process requested operations',
      'Expand Per-operation body',
      'Expand Missing task or invalid operation?',
      'Expand Skip invalid operation',
      'Expand Select operation type',
    ])
      next = await act(next, action);
    if (next.kind !== 'graph') throw new Error('Deep scene must fit');
    expect(next.nodes.some((node) => node.label === 'Increment skipped count')).toBe(true);
    const continueEdge = next.edges.find(
      (edge) => edge.kind === 'control-flow' && edge.qualifier.transitionKind === 'continue',
    );
    if (continueEdge?.kind !== 'control-flow') throw new Error('Missing continue transfer');
    const transition = snapshot.records.find((record) => record.id === continueEdge.transitionId);
    expect(transition?.kind).toBe('ControlFlowTransition');
    expect(next.ports.find((port) => port.id === continueEdge.targetPortId)?.endpointId).toBe(
      transition?.kind === 'ControlFlowTransition' ? transition.targetId : undefined,
    );
    expect(
      next.nodes.every((node) =>
        snapshot.records.some(
          (record) =>
            record.id === (node.identity === 'primary' ? node.primaryId : node.canonicalId),
        ),
      ),
    ).toBe(true);
    expect(new Set(next.nodes.map((node) => node.id)).size).toBe(next.nodes.length);
    expect(await provider.load({ request: next.request }, cancel)).toEqual(next);
    for (const action of [
      'Collapse Select operation type',
      'Collapse Process requested operations',
      'Collapse Apply task operations service',
      'Collapse Apply task operations · PATCH',
      'Collapse Backend',
      'Collapse Database',
      'Collapse Authentication',
      'Collapse Frontend',
    ])
      next = await act(next, action);
    expect(next).toEqual(overview);
    expect(await digest(JSON.stringify(snapshot))).toBe(digestBefore);
    expect(Object.isFrozen(snapshot.records)).toBe(true);
  });

  it('reports an explicit budget fallback and keeps the original transfer inventory', async () => {
    const { request } = await initial();
    const constrained: ProjectionRequest = {
      ...request,
      budget: { maxPrimary: 1, maxNodes: 1, maxEdges: 1 },
    };
    const page = await provider.load({ request: constrained }, cancel);
    expect(page.kind).toBe('member-list');
    if (page.kind !== 'member-list') throw new Error('Expected fallback');
    expect(page.page.totalKnown).toBe(4);
    expect(page.page.entries).toHaveLength(1);
    expect(page.page.nextCursor).toBeDefined();
    const next = await act(page, 'More members');
    if (next.kind !== 'member-list') throw new Error('Expected the next membership page');
    expect(next.page.entries[0].recordId).not.toBe(page.page.entries[0].recordId);

    expect(page.flowInventory?.omitted).toEqual(page.flowInventory?.incident);
  });

  it('uses the same policy with the bank-account canonical snapshot', async () => {
    const bank = freezeSnapshot(bankAccount as unknown as Snapshot);
    const instance = new RecursiveProjection(bank);
    const service = bank.records.find(
      (record) => record.descriptiveName === 'BankAccountApplicationService',
    );
    if (!service) throw new Error('Missing canonical application service');
    const scene = await instance.load(await instance.initial(service.id, 'Bank account'), cancel);
    expect(scene.kind).toBe('graph');
    if (scene.kind !== 'graph') throw new Error('Expected service graph');
    expect(scene.nodes.some((node) => node.kind === RecordKinds.Operation)).toBe(true);
  });
});
