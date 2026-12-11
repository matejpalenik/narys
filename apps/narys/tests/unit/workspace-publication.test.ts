import { expect, it, vi } from 'vitest';
import { WorkspacePublication } from '@narys/shared/architecture/application/workspace-publication';
import type { AccessGrant } from '@narys/shared/architecture/application/workspace-access';
import {
  WorkspacePublicationSettings,
  type WorkspacePublicationSettingsStore,
} from '../../src/feature/architecture/application/workspace-publication-settings';

const workspaceId = 'repository-map';
const repositoryId = 'sample/revision-source';

it('keeps publication opt-in and denies a previously verified workspace after withdrawal', async () => {
  let published = false;
  const visibility = vi.fn(() => Promise.resolve('public' as const));
  const policy = new WorkspacePublication({
    now: () => 10_000,
    load: () => Promise.resolve({ repositoryId, published, generation: published ? 2 : 3 }),
    verify: visibility,
  });
  const signal = new AbortController().signal;
  await expect(policy.authorize(workspaceId, repositoryId, signal)).resolves.toMatchObject({
    kind: 'private',
  });
  expect(visibility).not.toHaveBeenCalled();
  published = true;
  await expect(policy.authorize(workspaceId, repositoryId, signal)).resolves.toMatchObject({
    kind: 'public',
    generation: 2,
    validUntil: 70_000,
  });
  published = false;
  await expect(policy.authorize(workspaceId, repositoryId, signal, 2)).resolves.toMatchObject({
    kind: 'private',
  });
  expect(visibility).toHaveBeenCalledTimes(1);
});

it('withholds due checks during an outage and recovers after public eligibility returns', async () => {
  let now = 1000;
  const verify = vi
    .fn()
    .mockResolvedValueOnce('public')
    .mockResolvedValueOnce('unavailable')
    .mockResolvedValueOnce('public')
    .mockResolvedValueOnce('private');
  const policy = new WorkspacePublication({
    now: () => now,
    load: () => Promise.resolve({ repositoryId, published: true, generation: 1 }),
    verify,
  });
  const signal = new AbortController().signal;
  await expect(policy.authorize(workspaceId, repositoryId, signal)).resolves.toMatchObject({
    kind: 'public',
  });
  now += 59_999;
  await expect(policy.authorize(workspaceId, repositoryId, signal)).resolves.toMatchObject({
    kind: 'public',
  });
  expect(verify).toHaveBeenCalledTimes(1);
  now++;
  await expect(policy.authorize(workspaceId, repositoryId, signal)).resolves.toEqual({
    kind: 'unavailable',
  });
  await expect(policy.authorize(workspaceId, repositoryId, signal)).resolves.toMatchObject({
    kind: 'public',
  });
  now += 60_000;
  await expect(policy.authorize(workspaceId, repositoryId, signal)).resolves.toEqual({
    kind: 'private',
  });
});

it('does not republish a stale public check after a later check finds the repository private', async () => {
  let now = 1000;
  const setting = { repositoryId, published: true, generation: 1 };
  const loaded = Promise.withResolvers<typeof setting>();
  const held = Promise.withResolvers<void>();
  const verify = vi
    .fn<() => Promise<'public' | 'private'>>()
    .mockResolvedValueOnce('public')
    .mockResolvedValue('private');
  const load = vi
    .fn(() => Promise.resolve(setting))
    .mockImplementationOnce(() => Promise.resolve(setting))
    .mockImplementationOnce(() => {
      held.resolve();
      return loaded.promise;
    });
  const policy = new WorkspacePublication({ now: () => now, load, verify });
  const signal = new AbortController().signal;
  const earlier = policy.authorize(workspaceId, repositoryId, signal);
  await held.promise;
  now += 60_000;
  await expect(policy.authorize(workspaceId, repositoryId, signal)).resolves.toEqual({
    kind: 'private',
  });
  loaded.resolve(setting);
  expect((await earlier).kind).not.toBe('public');
  await expect(policy.authorize(workspaceId, repositoryId, signal)).resolves.toEqual({
    kind: 'private',
  });
});

it('expires remote verification from its completion even when the publication recheck is slow', async () => {
  let now = 1000;
  const setting = { repositoryId, published: true, generation: 1 };
  const loaded = Promise.withResolvers<typeof setting>();
  const held = Promise.withResolvers<void>();
  const load = vi
    .fn(() => Promise.resolve(setting))
    .mockImplementationOnce(() => Promise.resolve(setting))
    .mockImplementationOnce(() => {
      held.resolve();
      return loaded.promise;
    });
  const policy = new WorkspacePublication({
    now: () => now,
    load,
    verify: () => Promise.resolve('public'),
  });
  const initial = policy.authorize(workspaceId, repositoryId, new AbortController().signal);
  await held.promise;
  now = 61_000;
  loaded.resolve(setting);
  await expect(initial).resolves.toEqual({ kind: 'unavailable' });
});

it('invalidates guest eligibility when a publication change discovers private visibility', async () => {
  const signal = new AbortController().signal;
  const verify = vi
    .fn<() => Promise<'public' | 'private'>>()
    .mockResolvedValueOnce('public')
    .mockResolvedValue('private');
  const policy = new WorkspacePublication({
    now: () => 1000,
    load: () => Promise.resolve({ repositoryId, published: true, generation: 1 }),
    verify,
  });
  expect((await policy.authorize(workspaceId, repositoryId, signal)).kind).toBe('public');
  await expect(policy.refreshVisibility(repositoryId, signal)).resolves.toBe('private');
  await expect(policy.authorize(workspaceId, repositoryId, signal)).resolves.toEqual({
    kind: 'private',
  });
});

const maintainer: AccessGrant = Object.freeze({
  workspaceId,
  repositoryId,
  role: 'maintainer',
  sessionId: 'session',
  userId: 'user',
  bootstrapMaintainer: false,
  sessionExpiresAt: 60_000,
  repositoryVerifiedAt: 0,
});

it('does not disclose a setting for a different repository under an old grant', async () => {
  const commands = new WorkspacePublicationSettings(
    {
      load: () =>
        Promise.resolve({ repositoryId: 'sample/new-repository', generation: 3, published: true }),
      set: vi.fn(),
    },
    { refreshVisibility: vi.fn() },
    { scopedReadsEnabled: true },
  );

  await expect(commands.current(maintainer)).resolves.toBeUndefined();
});

it('allows a maintainer to withdraw publication while the visibility service is unavailable', async () => {
  const set = vi.fn<WorkspacePublicationSettingsStore['set']>().mockResolvedValue(true);
  const refreshVisibility = vi.fn();
  const commands = new WorkspacePublicationSettings(
    { load: vi.fn(), set },
    { refreshVisibility },
    { scopedReadsEnabled: false },
  );
  const change = { published: false, generation: 2 };

  await expect(commands.change(maintainer, change, new AbortController().signal)).resolves.toEqual({
    kind: 'updated',
    published: false,
  });
  expect(refreshVisibility).not.toHaveBeenCalled();
  expect(set).toHaveBeenCalledExactlyOnceWith(maintainer, change);
});

it('prevents a cancelled publication request from using another request’s visibility proof', async () => {
  const visibility = Promise.withResolvers<'public'>();
  const verify = vi.fn(() => visibility.promise);
  const policy = new WorkspacePublication({ now: Date.now, load: vi.fn(), verify });
  const set = vi.fn<WorkspacePublicationSettingsStore['set']>().mockResolvedValue(true);
  const commands = new WorkspacePublicationSettings({ load: vi.fn(), set }, policy, {
    scopedReadsEnabled: true,
  });
  const otherRequest = policy.refreshVisibility(repositoryId, new AbortController().signal);
  const request = new AbortController();
  const pending = commands.change(maintainer, { published: true, generation: 1 }, request.signal);
  const cancellation = new Error('Request cancelled');
  request.abort(cancellation);
  visibility.resolve('public');

  await expect(pending).rejects.toBe(cancellation);
  await expect(otherRequest).resolves.toBe('public');
  expect(verify).toHaveBeenCalledOnce();
  expect(set).not.toHaveBeenCalled();
});

it('does not open a withdrawal transaction for a request that is already cancelled', async () => {
  const set = vi.fn<WorkspacePublicationSettingsStore['set']>().mockResolvedValue(true);
  const commands = new WorkspacePublicationSettings(
    { load: vi.fn(), set },
    { refreshVisibility: vi.fn() },
    { scopedReadsEnabled: true },
  );
  const cancellation = new Error('Request cancelled');

  await expect(
    commands.change(
      maintainer,
      { published: false, generation: 1 },
      AbortSignal.abort(cancellation),
    ),
  ).rejects.toBe(cancellation);
  expect(set).not.toHaveBeenCalled();
});
