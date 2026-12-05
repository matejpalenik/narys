import { expect, test } from '@playwright/test';
import { FLASK_JSON_REVISION } from '../fixtures/flask-json-area';
import { firstMapReportedGap, firstMapVerificationGap } from '../fixtures/first-map';
import { WorkspaceReadResultSchema } from '../../src/feature/architecture/view-contract';

const origin = 'http://127.0.0.1:4320';
const control = 'http://127.0.0.1:4321';
const api = origin + '/api/workspaces/flask-pilot';

test('confirms, leaves, and returns to the same pinned Files with per-project coverage', async ({
  browser,
  page,
}, testInfo) => {
  const action = async (path: string) => {
    const response = await page.request.post(control + path, {
      maxRedirects: 0,
      headers: { Origin: control },
    });
    expect(response.status()).toBe(303);
    return response;
  };
  const path = `${api}/view?kind=files&commit=${FLASK_JSON_REVISION}`;
  expect((await page.request.get(path)).status()).toBe(404);
  await action('/sign-in/maintainer');
  await page.goto(origin);
  await expect(page.getByRole('heading', { name: 'Confirm repository' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('confirm-repository.png') });
  expect(
    (
      await page.request.post(api + '/setup', {
        headers: { Origin: control },
        data: { branch: 'main' },
      })
    ).status(),
  ).toBe(403);
  await page.getByRole('button', { name: 'Build architecture map' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Indexing repository' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Files', exact: true })).toBeDisabled();
  await expect(page.getByRole('link', { name: /^Source at/ })).toHaveAttribute(
    'href',
    `https://github.com/pallets/flask/tree/${FLASK_JSON_REVISION}`,
  );
  await expect(page.getByRole('link', { name: /^Source at/ })).toHaveCSS(
    'color',
    'rgb(0, 67, 206)',
  );
  await expect(page.getByRole('link', { name: /^Source at/ })).toHaveCSS(
    'text-decoration-line',
    'underline',
  );
  await page.screenshot({ path: testInfo.outputPath('indexing-repository.png') });
  const workspaces = page.getByRole('button', { name: 'Workspaces' });
  await workspaces.focus();
  await action('/fail-inventory');
  await expect(page.getByRole('heading', { name: 'Repository indexing will retry' })).toBeVisible();
  await expect(
    page.getByRole('status').filter({ hasText: /Repository indexing will retry at/ }),
  ).toHaveCount(1);
  await expect(workspaces).toBeFocused();
  await expect(page.getByRole('button', { name: 'Files', exact: true })).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath('retry-inventory.png') });

  await page.getByRole('button', { name: 'Workspaces' }).click();
  await expect(page.getByRole('heading', { name: 'Workspaces' })).toBeFocused();
  await action('/repository/advance');
  const repeated = await page.request.post(api + '/setup', {
    headers: { Origin: origin },
    data: { branch: 'main' },
  });
  expect(await repeated.json()).toEqual({
    kind: 'already-configured',
    revision: FLASK_JSON_REVISION,
  });
  await action('/stage-inventory');
  await expect(
    page.getByRole('button', { name: 'Open workspace for pallets/flask' }),
  ).toContainText('Files ready');
  await expect(page.getByRole('heading', { name: 'Workspaces' })).toBeFocused();
  await page.getByRole('button', { name: 'Open workspace for pallets/flask' }).click();
  await expect(page.getByRole('button', { name: 'Files', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const progress = page
    .getByRole('status')
    .filter({ hasText: /TypeScript indexing is in progress/ });
  await expect(progress).toHaveCount(1);
  const search = page.getByRole('searchbox');
  await search.focus();
  await action('/process');
  await expect(page.getByRole('heading', { name: 'Files ready' })).toBeVisible();
  await expect(search).toBeFocused();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Files ready' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'legacy-\\xFF.txt', exact: true })).toHaveAttribute(
    'href',
    `https://github.com/pallets/flask/blob/${FLASK_JSON_REVISION}/legacy-%FF.txt`,
  );
  await expect(page.getByRole('link', { name: 'legacy-%FF.txt', exact: true })).toHaveAttribute(
    'href',
    `https://github.com/pallets/flask/blob/${FLASK_JSON_REVISION}/legacy-%25FF.txt`,
  );
  for (const [name, path] of [
    ['\\u0020', '%20'],
    ['\\u0020\\u0020', '%20%20'],
    ['a b.txt', 'a%20b.txt'],
    ['a\\u0020\\u0020b.txt', 'a%20%20b.txt'],
    ['\\u0020a b.txt', '%20a%20b.txt'],
    ['a b.txt\\u0020', 'a%20b.txt%20'],
  ] as const) {
    await expect(page.getByRole('link', { name, exact: true })).toHaveAttribute(
      'href',
      `https://github.com/pallets/flask/blob/${FLASK_JSON_REVISION}/${path}`,
    );
  }
  await expect(
    page.getByRole('status').filter({
      hasText: new RegExp(
        `TypeScript indexing complete at ${FLASK_JSON_REVISION.slice(0, 7)}. 3 coverage gaps.`,
      ),
    }),
  ).toHaveCount(1);

  await page.getByText('apps', { exact: true }).click();
  await page.getByText('narys', { exact: true }).click();
  await expect(page.getByRole('link', { name: 'package.json' })).toHaveAttribute(
    'href',
    `https://github.com/pallets/flask/blob/${FLASK_JSON_REVISION}/apps/narys/package.json`,
  );
  await page.getByText('Index coverage').click();
  await expect(page.getByText('Missing build context')).toBeVisible();
  await expect(page.getByText('Outside TypeScript project')).toBeVisible();
  await expect(page.getByText('Excluded by .narysignore')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('pinned-files.png') });
  await search.fill('preview.ts');
  await expect(page.getByRole('link', { name: 'preview.ts' })).toHaveAttribute(
    'href',
    `https://github.com/pallets/flask/blob/${FLASK_JSON_REVISION}/storybook/preview.ts`,
  );
  await search.fill('legacy-\\xFF.txt');
  await expect(page.getByRole('link', { name: 'legacy-\\xFF.txt', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'legacy-%FF.txt', exact: true })).toHaveCount(0);
  await search.fill('\\u0020\\u0020');
  await expect(page.getByRole('link', { name: '\\u0020\\u0020', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: '\\u0020', exact: true })).toHaveCount(0);
  await search.fill('a\\u0020\\u0020b.txt');
  await expect(page.getByRole('link', { name: 'a\\u0020\\u0020b.txt', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'a b.txt', exact: true })).toHaveCount(0);
  await search.fill('a  b.txt');
  await expect(page.getByRole('link', { name: 'a\\u0020\\u0020b.txt', exact: true })).toBeVisible();
  const copiedName = 'a' + '\\u0020'.repeat(40) + 'b.txt';
  await search.fill(copiedName);
  await expect(page.getByRole('link', { name: copiedName, exact: true })).toHaveAttribute(
    'href',
    `https://github.com/pallets/flask/blob/${FLASK_JSON_REVISION}/a${'%20'.repeat(40)}b.txt`,
  );
  await search.fill('README');
  await expect(page.getByRole('link', { name: 'README.md' })).toBeVisible();
  const candidates = await browser.newContext();
  try {
    expect((await candidates.request.get(path)).status()).toBe(404);
  } finally {
    await candidates.close();
  }
  expect((await page.request.get(`${api}/view?kind=files&commit=${'d'.repeat(40)}`)).status()).toBe(
    404,
  );
  await action('/extract/partial');
  await expect(page.getByRole('radio', { name: 'Files', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(search).toHaveValue('README');
  await page.getByRole('radio', { name: 'Components' }).click();
  await expect(page.getByRole('button', { name: 'Inspect Dispatch due work' })).toBeVisible();
  const coverage = page.getByRole('button', { name: 'Partial coverage' });
  await coverage.click();
  await expect(page.getByRole('region', { name: 'Coverage details' })).toContainText(
    'Analysis worker',
  );
  const details = page.getByRole('region', { name: 'Coverage details' });
  await expect(details.getByText(firstMapReportedGap.reason)).toBeVisible();
  await expect(
    details.locator('dd').filter({ hasText: firstMapVerificationGap.reason }),
  ).toContainText('Evidence verification');
  await details
    .locator('dd')
    .filter({ hasText: firstMapReportedGap.reason })
    .getByRole('button', { name: '1 affected path' })
    .click();
  await expect(details.getByRole('link', { name: firstMapReportedGap.path })).toHaveAttribute(
    'href',
    `https://github.com/pallets/flask/blob/${FLASK_JSON_REVISION}/${firstMapReportedGap.path}`,
  );
  await page.screenshot({ path: testInfo.outputPath('first-map-partial.png') });
  await coverage.press('Escape');
  await expect(coverage).toBeFocused();
  await page.getByRole('button', { name: 'Inspect Dispatch due work' }).click();
  await expect(page.getByText('return worker.runDueWork();', { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('first-map-source.png') });
  await page.getByRole('button', { name: 'Close inspector' }).click();
  await page.getByRole('button', { name: /inspect calls from/i }).click();
  await expect(page.getByText('return worker.runDueWork();', { exact: true })).toBeVisible();
  await expect(
    page.getByText('runDueWork() { return this.jobs.claim(); }', { exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('first-map-relationship-evidence.png') });
  await page.getByRole('button', { name: 'Close inspector' }).click();
  await page.getByRole('button', { name: 'Inspect Claim the next job' }).click();
  await expect(
    page.getByText('runDueWork() { return this.jobs.claim(); }', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Close inspector' }).click();

  await page.getByRole('button', { name: 'Workspaces' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Workspaces' })).toBeFocused();
  await page.getByRole('button', { name: /Open workspace for/ }).press('Enter');
  await expect(page.getByRole('main', { name: 'Repository architecture' })).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await coverage.press('Enter');
  const narrowCoverage = page.getByRole('region', { name: 'Coverage details' });
  await expect(narrowCoverage).toBeVisible();
  const bounds = await narrowCoverage.boundingBox();
  expect(bounds?.width).toBeLessThanOrEqual(366);
  expect(bounds?.x).toBeGreaterThanOrEqual(0);
  expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: testInfo.outputPath('first-map-partial-mobile.png') });
  await coverage.press('Escape');
  await expect(coverage).toBeFocused();

  await page.setViewportSize({ width: 1440, height: 900 });
  await action('/extract/expandable');
  const expand = page
    .getByRole('region', { name: 'Algorithm control flow' })
    .getByTestId('rf__node-group-checked-scope')
    .locator('[data-flow-open]');
  await expect(expand).toBeVisible();
  const summary = WorkspaceReadResultSchema.parse(
    await (await page.request.get(api + '/view?kind=summary')).json(),
  );
  const publicationId = summary.repositoryAnalysis?.firstMap?.publicationId;
  if (!publicationId) throw new Error('Expected the sealed Components publication.');
  const searchView = new URLSearchParams({
    kind: 'component-search',
    publicationId,
    commit: FLASK_JSON_REVISION,
    search: 'Claim the next',
  });
  const searchURL = `${api}/view?${searchView}`;
  const authorized = await page.request.get(searchURL);
  expect(authorized.headers()['cache-control']).toBe('private, no-store');
  expect(
    WorkspaceReadResultSchema.parse(await authorized.json()).componentSearch?.items,
  ).toMatchObject([
    { elementId: 'claim-work', path: [{ scopeId: 'root' }, { scopeId: 'shared-scope' }] },
  ]);
  const anonymous = await browser.newContext();
  expect((await anonymous.request.get(searchURL)).status()).toBe(404);
  await anonymous.close();
  for (const [field, value] of [
    ['publicationId', 'foreign-generation'],
    ['commit', 'f'.repeat(40)],
  ]) {
    if (!field || !value) throw new Error('Invalid search test controls.');
    const invalid = new URLSearchParams(searchView);
    invalid.set(field, value);
    expect((await page.request.get(`${api}/view?${invalid}`)).status()).toBe(404);
  }
  const viewport = page.locator('.react-flow__viewport');
  const initialViewport = await viewport.getAttribute('style');
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect(viewport).not.toHaveAttribute('style', initialViewport ?? '');
  const zoomedViewport = await viewport.getAttribute('style');
  await expand.click();
  await expect(page.getByRole('button', { name: 'Inspect Dispatch due work' })).toBeVisible();
  await expect(
    page.getByRole('button', { name: /inspect calls from dispatch due work/i }),
  ).toBeVisible();
  await expect(viewport).toHaveAttribute('style', zoomedViewport ?? '');
  const sidebar = page
    .getByRole('navigation', { name: 'Code map' })
    .getByRole('button', { name: 'Collapse Workspace application' });
  await expect(sidebar).toHaveAttribute('aria-expanded', 'true');
  await sidebar.press('Enter');
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Inspect Dispatch due work' })).toHaveCount(0);
  await expect(viewport).toHaveAttribute('style', zoomedViewport ?? '');
  const focus = page
    .getByRole('region', { name: 'Algorithm control flow' })
    .getByRole('button', { name: /^Focus .*Workspace application on canvas$/ });
  const locate = page.getByRole('button', { name: 'Focus Workspace application on canvas' });
  await focus.click();
  await expect(locate).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page
      .getByRole('button', { name: /^Focus .*GitHub on canvas$/ })
      .locator('xpath=ancestor::div[contains(@class,"react-flow__node")][1]'),
  ).toHaveClass(/posthog-flow-dimmed/);
  await page.screenshot({ path: testInfo.outputPath('expandable-map-focus.png') });
  await page.locator('.react-flow__pane').click({ position: { x: 30, y: 30 } });
  await expect(focus).toHaveAttribute('aria-pressed', 'false');
  const componentSearch = page.getByRole('searchbox', { name: 'Find a node on this canvas' });
  await componentSearch.fill('Claim the next');
  await page.getByRole('button', { name: 'Claim the next job', exact: true }).click();
  await expect(
    page
      .getByRole('region', { name: 'Algorithm control flow' })
      .getByRole('button', { name: /^Focus .*Claim the next job on canvas$/ }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Return to overview' }).click();
  await expect(
    page
      .getByRole('region', { name: 'Algorithm control flow' })
      .getByRole('button', { name: /^Focus .*Claim the next job on canvas$/ }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: /inspect calls from workspace application/i }).click();
  await expect(page.getByText('return worker.runDueWork();', { exact: true })).toBeVisible();
  await expect(
    page.getByText('runDueWork() { return this.jobs.claim(); }', { exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('expandable-map-evidence.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Close inspector' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('expandable-map-evidence-mobile.png') });
  await page.setViewportSize({ width: 1440, height: 900 });

  await action('/extract/unavailable');
  await expect(page.getByRole('heading', { name: 'Architecture map unavailable' })).toBeVisible();
  const failureDetails = page.getByRole('button', { name: 'View failure details' });
  await failureDetails.press('Enter');
  await expect(page.getByRole('region', { name: 'Analysis details' })).toContainText(
    'Analysis worker',
  );
  await expect(page.getByRole('region', { name: 'Analysis details' })).toContainText(
    'Workspace application',
  );
  await expect(page.getByRole('region', { name: 'Analysis details' })).toContainText(
    'No findings verified',
  );
  await expect(page.getByText('Managed provider limit reached')).toBeVisible();
  await expect(page.getByText('Check project usage or billing in OpenAI.')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('first-map-unavailable.png') });
  await failureDetails.press('Escape');
  await expect(failureDetails).toBeFocused();
  await page.getByRole('button', { name: 'Files', exact: true }).click();
  await expect(page.getByRole('link', { name: 'README.md' })).toBeVisible();
  await action('/extract/invalid-policy');
  await expect(page.getByRole('button', { name: 'Files', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await failureDetails.press('Enter');
  const invalid = page.getByRole('region', { name: 'Analysis details' });
  await expect(invalid.getByText('narys.toml', { exact: true })).toBeVisible();
  await expect(invalid.getByText('Invalid configuration', { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('invalid-onboarding-policy-390.png') });
  await failureDetails.press('Escape');
  await expect(failureDetails).toBeFocused();
  await expect(page.getByRole('link', { name: 'README.md' })).toBeVisible();
});
