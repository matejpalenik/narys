import { z } from 'zod';
import { WorkspaceBrowser } from './workspace-browser';
import { ProjectionWire } from '@narys/projection/wire';
import { expect, test, type Page } from '@playwright/test';
import { PinnedFilesPageSchema } from '../../src/feature/architecture/repository-files-contract';
import { browserWorkspace } from './workspace-data';

const api = '/api/workspaces/' + browserWorkspace.id;
const control = 'http://127.0.0.1:4319';

class ComparisonBrowserFixture {
  private constructor() {}

  public static async changeFixture(
    this: void,
    page: Page,
    path: string,
    status = 204,
  ): Promise<void> {
    const result = await page.request.post(control + path, {
      headers: { Origin: control },
      maxRedirects: 0,
    });
    expect(result.status()).toBe(status);
  }
}

test('queues repository setup, opens sealed source and comparisons, and enforces the current viewer grant', async ({
  page,
  browser,
}) => {
  await ComparisonBrowserFixture.changeFixture(page, '/sign-in/maintainer', 303);
  await WorkspaceBrowser.setup(page, 'legacy');
  expect((await page.request.get(api + '/projection')).status()).toBe(202);
  expect((await page.request.get(api + '/files')).status()).toBe(404);
  await ComparisonBrowserFixture.changeFixture(page, '/publish');
  const firstScene = await page.request.get(api + '/projection');
  expect(firstScene.ok()).toBe(true);
  expect(firstScene.headers()['cache-control']).toBe('private, no-store');

  const viewer = await browser.newPage();
  try {
    await ComparisonBrowserFixture.changeFixture(viewer, '/sign-in/viewer', 303);
    await viewer.goto(page.url());
    await expect(viewer.getByRole('button', { name: 'Sign out' })).toBeEnabled();
    const wire = new ProjectionWire();
    const scene = wire.scene(await firstScene.json());
    if (scene.kind !== 'graph') throw new Error('Expected the published graph.');
    const node = scene.nodes.find((n) => n.identity === 'primary' && n.label === 'Sequence');
    if (node?.identity !== 'primary') throw new Error('Missing Sequence.');
    const binding = {
      schemaVersion: scene.schemaVersion,
      snapshotId: scene.request.scope.snapshotId,
      sceneId: scene.sceneId,
      selection: { kind: 'node', id: node.id },
      citation: { kind: 'record', recordId: node.primaryId },
    };
    const evidence = await viewer.request.post(api + '/inspector', {
      data: { ...binding, section: 'evidence', page: { offset: 0, limit: 64 } },
    });
    expect(evidence.status()).toBe(200);
    const locations = wire.inspectionResponse(await evidence.json());
    if (locations.section !== 'evidence' || !locations.page.entries[0])
      throw new Error('Missing pinned citation.');
    const sourceBody = { ...binding, section: 'source', evidenceId: locations.page.entries[0].id };
    const source = await viewer.request.post(api + '/inspector', { data: sourceBody });
    expect(source.status()).toBe(200);
    expect(await source.json()).toMatchObject({
      data: { status: 'verified', excerpt: expect.stringContaining('return 100') },
    });
    await ComparisonBrowserFixture.changeFixture(page, '/merge');
    const comparison = await viewer.request.get(api + '/comparison');
    expect(comparison.status()).toBe(200);
    const [pair] = z
      .array(z.object({ comparison: z.object({ baseline: z.string(), target: z.string() }) }))
      .parse(await comparison.json());
    if (!pair) throw new Error('Missing published comparison.');
    expect(pair.comparison.baseline).toBe(binding.snapshotId);
    const historical = async (id: string) => {
      const response = await viewer.request.get(
        api + '/projection?snapshotId=' + encodeURIComponent(id),
      );
      expect(response.status()).toBe(200);
      expect(wire.scene(await response.json()).request.scope.snapshotId).toBe(id);
      return response;
    };
    const beforeResponse = await historical(binding.snapshotId);
    const afterResponse = await historical(pair.comparison.target);
    expect(afterResponse.url()).not.toBe(beforeResponse.url());
    for (const [scene, revision, tracked] of [
      [beforeResponse, browserWorkspace.initialRevision, 'removed.md'],
      [afterResponse, browserWorkspace.mergeRevision, 'existing.md'],
    ] as const) {
      const files = await viewer.request.get(api + '/files' + new URL(scene.url()).search);
      expect(files.ok()).toBe(true);
      expect(files.headers()['cache-control']).toBe('private, no-store');
      const result = PinnedFilesPageSchema.parse(await files.json());
      expect(result.revision).toBe(revision);
      expect(result.entries.map(({ path }) => path)).toEqual([browserWorkspace.path, tracked]);
    }

    await ComparisonBrowserFixture.changeFixture(page, '/revoke-viewer');
    const denied = await viewer.request.get(api + '/projection');
    expect(denied.status()).toBe(404);
    expect(await denied.json()).toEqual({ error: 'unavailable' });
    expect((await viewer.request.get(api + '/comparison')).status()).toBe(404);
    expect((await viewer.request.get(api + '/files')).status()).toBe(404);
    const deniedSource = await viewer.request.post(api + '/inspector', {
      headers: { 'content-type': 'application/json' },
      data: sourceBody,
    });
    expect(deniedSource.status()).toBe(404);
    expect(await deniedSource.json()).toEqual({ error: 'unavailable' });
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('button', { name: 'Sign in with GitHub' })).toBeEnabled();
    expect((await page.request.get(api + '/projection')).status()).toBe(404);
  } finally {
    await viewer.close();
  }
});
