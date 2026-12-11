import { expect, it, vi } from 'vitest';
import { GitHubRepositoryReader } from '@narys/shared/architecture/infrastructure/github/github-api';

import { WorkspaceSetupChoicesController } from '../../src/feature/architecture/api/controllers/workspace-setup-choices.controller';
import { WorkspaceSetupController } from '../../src/feature/architecture/api/controllers/workspace-setup.controller';
import { WorkspaceSetupChoices } from '../../src/feature/architecture/application/workspace-setup-choices';
import type { WorkspaceSetupCommands } from '../../src/feature/architecture/application/configure-canonical-workspace';

const target = {
  configuredUrl: 'https://narys.example',
  workspaceId: 'workspace',
  repositoryId: 'fixture/repository',
  branch: undefined,
  usesRepositoryPicker: false,
  sessionId: 'fixture-session',
};
const headers = { origin: target.configuredUrl, 'content-type': 'application/json' };

it('releases the request body after dispatching a validated setup command', async () => {
  const configure = vi.fn<WorkspaceSetupCommands['configure']>().mockResolvedValue({
    kind: 'queued',
  });
  const controller = new WorkspaceSetupController({ configure }, target);
  const request = new Request(target.configuredUrl, {
    method: 'POST',
    headers,
    body: '{"path":"."}',
  });

  const response = await controller.post(
    request,
    Promise.resolve({ workspaceId: target.workspaceId }),
  );

  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(configure).toHaveBeenCalledExactlyOnceWith({
    sessionId: target.sessionId,
    workspaceId: target.workspaceId,
    repositoryId: target.repositoryId,
    path: '.',
    signal: request.signal,
  });
  expect(request.body?.locked).toBe(false);
});

it('cancels a stream that exceeds the limit and releases its lock', async () => {
  const cancel = vi.fn<(reason?: unknown) => void>();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(4_097));
    },
    cancel,
  });
  const configure = vi.fn<WorkspaceSetupCommands['configure']>();
  const controller = new WorkspaceSetupController({ configure }, target);
  const options = { method: 'POST', headers, body, duplex: 'half' };
  const request = new Request(target.configuredUrl, options);

  const response = await controller.post(
    request,
    Promise.resolve({ workspaceId: target.workspaceId }),
  );

  expect(response.status).toBe(413);
  expect(cancel).toHaveBeenCalledOnce();
  expect(request.body?.locked).toBe(false);
  expect(configure).not.toHaveBeenCalled();
});

it('rejects invalid UTF-8 before the setup command can use altered repository fields', async () => {
  const body = Uint8Array.from([
    ...new TextEncoder().encode('{"path":"'),
    0xff,
    ...new TextEncoder().encode('"}'),
  ]);
  const configure = vi.fn<WorkspaceSetupCommands['configure']>();
  const controller = new WorkspaceSetupController({ configure }, target);
  const request = new Request(target.configuredUrl, { method: 'POST', headers, body });

  const response = await controller.post(
    request,
    Promise.resolve({ workspaceId: target.workspaceId }),
  );

  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ kind: 'invalid-path' });
  expect(configure).not.toHaveBeenCalled();
});

it('prevents branch reads for repositories outside the authorized installation', async () => {
  const canSelectRepository = vi.fn().mockResolvedValue(true);
  const listRepositoryChoices = vi
    .fn()
    .mockResolvedValue([
      { repositoryId: 'fixture/repository', fullName: 'Fixture/Repository', defaultBranch: 'main' },
    ]);
  const listBranchChoices = vi.fn();
  const choices = new WorkspaceSetupChoices(
    { ...target, usesRepositoryPicker: true, installationId: '1', targetSaved: false },
    { canSelectRepository },
    { listRepositoryChoices, listBranchChoices },
  );
  const controller = new WorkspaceSetupChoicesController(choices);
  const request = new Request(`${target.configuredUrl}?repositoryId=another/repository`);

  const response = await controller.get(target.workspaceId, request);

  expect(response.status).toBe(404);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(await response.json()).toEqual({});
  expect(listRepositoryChoices).toHaveBeenCalledExactlyOnceWith('1', request.signal);
  expect(listBranchChoices).not.toHaveBeenCalled();
});

it('withholds branch choices if access is revoked during retrieval', async () => {
  const canSelectRepository = vi
    .fn()
    .mockResolvedValue(true)
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(false);
  const listRepositoryChoices = vi
    .fn()
    .mockResolvedValue([
      { repositoryId: 'fixture/repository', fullName: 'Fixture/Repository', defaultBranch: 'main' },
    ]);
  const listBranchChoices = vi.fn().mockResolvedValue(['main']);
  const choices = new WorkspaceSetupChoices(
    { ...target, usesRepositoryPicker: true, installationId: '1', targetSaved: false },
    { canSelectRepository },
    { listRepositoryChoices, listBranchChoices },
  );
  const controller = new WorkspaceSetupChoicesController(choices);
  const request = new Request(`${target.configuredUrl}?repositoryId=Fixture/Repository`);

  const response = await controller.get(target.workspaceId, request);

  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({});
  expect(listBranchChoices).toHaveBeenCalledExactlyOnceWith('fixture/repository', request.signal);
  expect(canSelectRepository).toHaveBeenCalledTimes(3);
});

it('returns immutable repository and branch choices from the pinned provider boundary', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({
        repositories: [{ full_name: 'Fixture/Repository', default_branch: 'main' }],
      }),
    )
    .mockResolvedValueOnce(Response.json([{ name: 'main' }]));
  const repository = new GitHubRepositoryReader({
    accessToken: () => Promise.resolve('fixture-access'),
    fetcher,
  });
  const signal = new AbortController().signal;

  const repositories = await repository.listRepositoryChoices('1', signal);
  const branches = await repository.listBranchChoices('fixture/repository', signal);

  expect(repositories).toEqual([
    { fullName: 'Fixture/Repository', repositoryId: 'fixture/repository', defaultBranch: 'main' },
  ]);
  expect(Object.isFrozen(repositories)).toBe(true);
  expect(repositories.every(Object.isFrozen)).toBe(true);
  expect(branches).toEqual(['main']);
  expect(Object.isFrozen(branches)).toBe(true);
});
