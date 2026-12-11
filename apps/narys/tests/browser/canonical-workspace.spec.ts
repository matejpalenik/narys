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
  await page.goto('/');
  await page.getByRole('button', { name: 'Analyze repository' }).click();
  await expect(page.getByText('Waiting for the first admitted snapshot.')).toBeVisible();
  expect((await page.request.get(api + '/projection')).status()).toBe(202);
  expect((await page.request.get(api + '/files')).status()).toBe(404);
  await ComparisonBrowserFixture.changeFixture(page, '/publish');
  await expect(page.getByRole('heading', { name: browserWorkspace.repository })).toBeVisible();
  const firstScene = await page.request.get(api + '/projection');
  expect(firstScene.ok()).toBe(true);
  expect(firstScene.headers()['cache-control']).toBe('private, no-store');

  const viewer = await browser.newPage();
  try {
    await ComparisonBrowserFixture.changeFixture(viewer, '/sign-in/viewer', 303);
    await viewer.goto(page.url());
    await expect(viewer.getByRole('heading', { name: browserWorkspace.repository })).toBeVisible();
    await viewer.getByRole('button', { name: 'Inspect Sequence', exact: true }).click();
    const inspector = viewer.getByRole('complementary', { name: 'Inspector' });
    await inspector.getByRole('tab', { name: 'Source' }).click();
    const sourceRequest = viewer.waitForRequest((request) => {
      if (request.method() !== 'POST' || !request.url().endsWith(api + '/inspector')) return false;
      const body: unknown = request.postDataJSON();
      return (
        typeof body === 'object' && body !== null && 'section' in body && body.section === 'source'
      );
    });
    await inspector
      .getByRole('button', { name: /example\.ts/ })
      .first()
      .click();
    const sourceBody = (await sourceRequest).postData();
    if (sourceBody === null) throw new Error('Expected the exact pinned source citation.');
    await expect(inspector).toContainText('return 100');

    await ComparisonBrowserFixture.changeFixture(page, '/merge');
    await viewer.reload();
    await viewer.getByText('Latest comparison', { exact: true }).click();
    const historicalScene = () =>
      viewer.waitForResponse(
        (response) => response.ok() && response.url().includes(api + '/projection?snapshotId='),
      );
    const before = historicalScene();
    await viewer.getByRole('button', { name: 'Before', exact: true }).click();
    const beforeResponse = await before;
    await expect(viewer.getByRole('button', { name: 'Active map' })).toBeVisible();
    const after = historicalScene();
    await viewer.getByRole('button', { name: 'After', exact: true }).click();
    const afterResponse = await after;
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
    await expect(viewer.getByRole('heading', { name: browserWorkspace.repository })).toBeVisible();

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
  } finally {
    await viewer.close();
  }
});
