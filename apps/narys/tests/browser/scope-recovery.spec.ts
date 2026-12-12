import { readFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { expect, test, type Response } from '@playwright/test';
import {
  scopedProjectionVersion,
  type ScopedProjectionRequest,
  type ScopedProjectionResult,
} from '@narys/projection/scoped-model';
import { browserWorkspace, structureLimitFixture } from './workspace-data';

const api = '/api/workspaces/' + browserWorkspace.id + '/projection';
const control = 'http://127.0.0.1:4339';
const { policyDigest } = JSON.parse(
  readFileSync(new URL(import.meta.resolve('@narys/projection/scoped-policy-pins.json')), 'utf8'),
) as { readonly policyDigest: string };
test('recovers when a protected scoped read reaches its work limit', async ({ page }) => {
  test.setTimeout(60_000);
  const fixture = (route: string) =>
    page.request.post(control + route, { headers: { Origin: control }, maxRedirects: 0 });
  expect((await fixture('/sign-in/maintainer')).status()).toBe(303);
  await page.goto('/');
  await page.getByRole('button', { name: 'Analyze repository' }).click();
  await expect(page.getByText('Waiting for the first admitted snapshot.')).toBeVisible();
  // Stop polling in the first document before intercepting the next page's index load.
  await page.goto('about:blank');
  const publication = await fixture('/publish-structure');
  expect(publication.status()).toBe(200);
  const identity: unknown = await publication.json();
  if (
    typeof identity !== 'object' ||
    identity === null ||
    !('snapshotId' in identity) ||
    typeof identity.snapshotId !== 'string' ||
    !('inventoryId' in identity) ||
    typeof identity.inventoryId !== 'string'
  )
    throw new Error('Missing fixture snapshot and inventory identities.');
  const { snapshotId, inventoryId } = identity;

  const pageSize = 64;
  const indexRequest: ScopedProjectionRequest = {
    schemaVersion: scopedProjectionVersion,
    scope: {
      snapshotId,
      anchor: { kind: 'workspace-index', inventoryId },
      lens: 'workspace-index',
      perspective: 'implementation',
      context: { kind: 'contextless' },
      route: [],
      policyVersion: scopedProjectionVersion,
      policyDigest,
    },
    detail: 'overview',
    mode: 'membership',
    budget: { maxPrimary: pageSize, maxNodes: 96, maxEdges: 128 },
    expandedNodeIds: [],
  };
  const indexUrl = `**${api}?projectionVersion=${encodeURIComponent(scopedProjectionVersion)}`;
  // Open the pinned index through the real endpoint. Subsequent requests come from the UI.
  await page.route(
    indexUrl,
    async (route) => {
      const response = await route.fetch({ method: 'POST', postData: indexRequest });
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  const loadingIndex = page.waitForResponse(indexUrl);
  await page.goto('/');
  const response = await loadingIndex;
  expect(response.status()).toBe(200);
  const index = (await response.json()) as ScopedProjectionResult;
  if (index.kind !== 'exact' || index.view.kind !== 'member-list')
    throw new Error('Expected the exact pinned workspace index.');
  const moduleEntry = index.view.page.entries.find(
    ({ label }) => label === structureLimitFixture.path,
  );
  if (moduleEntry === undefined) throw new Error('The large module is missing from the index.');
  const anchor = { kind: 'record', recordId: moduleEntry.recordId } as const;
  const members = page.getByRole('region', { name: 'Scope members' });
  const openModule = members.getByRole('button', {
    name: `Open ${structureLimitFixture.path} structure`,
    exact: true,
  });
  const filter = members.getByRole('textbox', { name: 'Filter map items' });
  const smallerModule = members.getByRole('button', {
    name: 'Open example.ts structure',
    exact: true,
  });
  const verifyAvailableList = async () => {
    await expect(filter).toBeInViewport();
    await filter.click({ trial: true });
    await expect(smallerModule).toBeInViewport();
    await smallerModule.click({ trial: true });
  };
  const notice = page.getByRole('region', { name: 'Scope result' });
  const status = notice.getByRole('status');
  const verifiedEntries = notice.getByRole('list', { name: 'Verified entries' });
  const next = notice.getByRole('button', { name: 'Continue reading' });
  const moduleRead = () =>
    page.waitForResponse((response) => {
      if (response.request().method() !== 'POST' || !response.url().endsWith(api)) return false;
      const { scope } = response.request().postDataJSON() as ScopedProjectionRequest;
      return scope.anchor.kind === 'record' && scope.anchor.recordId === anchor.recordId;
    });
  const readPrefix = async (response: Response) => {
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('private, no-store');
    const result = (await response.json()) as ScopedProjectionResult;
    if (result.kind !== 'limited') throw new Error('Expected a bounded module prefix.');
    expect(result.extent).toBe('unmeasured');
    expect(result).not.toHaveProperty('totalKnown');
    await expect(verifiedEntries.getByRole('listitem')).toHaveText(
      result.entries.map(({ label }) => label),
    );
    return result;
  };
  const firstRead = moduleRead();
  await openModule.press('Enter');
  const firstPrefix = await readPrefix(await firstRead);
  expect(firstPrefix.request.scope).toMatchObject({
    snapshotId,
    anchor,
    lens: 'structure',
    route: [],
  });
  expect(firstPrefix.entries).toHaveLength(pageSize);
  await expect(status).toContainText(
    'The displayed entries are verified. The total is still unknown.',
  );
  await expect(openModule).toBeFocused();
  await verifyAvailableList();
  await page.setViewportSize({ width: 320, height: 720 });
  await verifyAvailableList();
  await expect(next).toBeInViewport();
  await next.click({ trial: true });
  const narrowWorkspace = await page.locator('.projection-workspace').evaluate((workspace) => ({
    width: workspace.clientWidth,
    scrollWidth: workspace.scrollWidth,
    scrollLeft: workspace.scrollLeft,
  }));
  expect(narrowWorkspace).toEqual({ width: 320, scrollWidth: 320, scrollLeft: 0 });
  await page.setViewportSize({ width: 1280, height: 720 });
  await verifiedEntries.press('End');
  await expect(verifiedEntries).toBeFocused();
  await expect.poll(() => verifiedEntries.evaluate((list) => list.scrollTop)).toBeGreaterThan(0);
  const seen = new Set(firstPrefix.entries.map(({ recordId }) => recordId));
  let prefix = firstPrefix;
  const pages = Math.ceil(structureLimitFixture.memberCount / pageSize);
  for (let index = 1; index < pages; index++) {
    if (prefix.continuation === undefined) throw new Error('Missing the next authorized prefix.');
    const pending = moduleRead();
    await next.press('Enter');
    const response = await pending;
    const { continuation, ...scope } = response.request().postDataJSON() as ScopedProjectionRequest;
    expect(continuation).toBe(prefix.continuation);
    expect(scope).toEqual(firstPrefix.request);
    const current = await readPrefix(response);
    expect(current.scopeId).toBe(firstPrefix.scopeId);
    expect(current.resultId).not.toBe(prefix.resultId);
    for (const { recordId } of current.entries) {
      expect(seen.has(recordId)).toBe(false);
      seen.add(recordId);
    }
    if (current.continuation !== undefined) await expect(next).toBeFocused();
    prefix = current;
  }
  expect(seen.size).toBe(structureLimitFixture.memberCount);
  expect(prefix.continuation).toBeUndefined();
  await expect(status).toContainText('Open a smaller scope to inspect more detail.');
  await expect(next).toHaveCount(0);
  await expect(openModule).toBeFocused();
  await verifyAvailableList();
  await smallerModule.press('Enter');
  await expect(page.getByRole('heading', { name: 'example.ts', exact: true })).toBeVisible();
  await expect(notice).toHaveCount(0);
  if (process.env.NARYS_BROWSER_DEMO_PROJECT === 'scope-recovery-chromium') {
    // Let reviewers read the final state after the assertions finish.
    await pause(8_000);
  }
});
