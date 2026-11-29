import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { z } from 'zod';
import {
  FLASK_JSON_AREA,
  FLASK_JSON_PATH,
  FLASK_JSON_REVISION,
  FLASK_JSON_SOURCE,
} from '../fixtures/flask-json-area';

const appOrigin = 'http://127.0.0.1:4318';
import { FLASK_JSON_AFTER_REVISION } from '../fixtures/flask-json-comparison';

const controls = 'http://127.0.0.1:4319';
const workspace = '/api/workspaces/flask-pilot';
const pathWithoutTrailingSlash = FLASK_JSON_AREA.slice(0, -1);
const summary = `${workspace}/view?kind=summary`;
const claimId = 'flask-jsonify-response';
const pinnedSource = `https://github.com/pallets/flask/blob/${FLASK_JSON_REVISION}/${FLASK_JSON_PATH}#L300-L303`;

class WorkspaceJourney {
  static async signIn(page: Page, identity: string): Promise<void> {
    const response = await this.action(page.request, `/sign-in/${identity}`);
    expect(response.headers()['set-cookie']).toContain('better-auth.session_token=');
    await page.goto('/');
  }

  static async action(request: APIRequestContext, path: string) {
    const response = await request.post(`${controls}${path}`, {
      maxRedirects: 0,
      headers: { Origin: controls },
    });
    expect(response.status()).toBe(303);
    return response;
  }

  static async expectDenied(request: APIRequestContext): Promise<void> {
    const response = await request.get(this.observation());
    expect(response.status()).toBe(404);
    expect(response.headers()['cache-control']).toContain('no-store');
    expect(await response.json()).toEqual({ error: 'unavailable' });
  }

  static observation({
    commit = FLASK_JSON_REVISION,
    scopeId = 'root',
    id = claimId,
  }: {
    readonly commit?: string;
    readonly scopeId?: string;
    readonly id?: string;
  } = {}): string {
    const params = new URLSearchParams({ kind: 'observation', commit, scopeId, claimId: id });
    return `${workspace}/view?${params}`;
  }
}

test('a maintainer queues setup and a viewer inspects the privately published revision', async ({
  browser,
  page,
}) => {
  test.setTimeout(65_000);
  await test.step('deny unsigned access and bound a signed-in session to provider expiry', async () => {
    await WorkspaceJourney.expectDenied(page.request);
    const context = await browser.newContext({ baseURL: appOrigin });
    try {
      const expiring = await context.newPage();
      const before = Date.now();
      await WorkspaceJourney.signIn(expiring, 'expiring');
      const response = await expiring.request.get('/api/auth/get-session');
      expect(response.ok()).toBe(true);
      const signIn = z
        .object({ session: z.object({ expiresAt: z.string() }) })
        .parse(await response.json());
      expect(Date.parse(signIn.session.expiresAt)).toBeGreaterThan(before);
      expect(Date.parse(signIn.session.expiresAt)).toBeLessThanOrEqual(Date.now() + 45_000);
      const deniedTokenRoute = await expiring.request.post('/api/auth/get-access-token', {
        headers: { Origin: new URL(expiring.url()).origin },
        data: {},
      });
      expect(deniedTokenRoute.status()).toBe(404);
      await expiring.request.post('/api/auth/sign-out', {
        headers: { Origin: new URL(expiring.url()).origin },
      });
    } finally {
      await context.close();
    }
  });

  await test.step('submit the area as maintainer and end the session before processing', async () => {
    await WorkspaceJourney.signIn(page, 'maintainer');
    await expect(page.getByRole('heading', { name: 'Set up the starting map' })).toBeVisible();
    await expect(page.getByLabel('Repository path')).toHaveAttribute('data-slot', 'input');
    await page.getByLabel('Repository path').fill('src/oversized.ts');
    await page.getByRole('button', { name: 'Generate starting map' }).click();
    await expect(
      page.getByText('Choose an existing file or a smaller folder in the tracked branch.'),
    ).toBeVisible();
    await page.getByLabel('Repository path').fill(pathWithoutTrailingSlash);
    await page.getByRole('button', { name: 'Generate starting map' }).click();
    await expect(page.getByRole('heading', { name: 'Building the starting map' })).toBeVisible();

    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Sign in with GitHub' })).toBeVisible();
    await WorkspaceJourney.action(page.request, '/process');
    await WorkspaceJourney.expectDenied(page.request);
  });

  await test.step('open the approved revision, disclose its source and inspect the analysis gap', async () => {
    await WorkspaceJourney.signIn(page, 'viewer');
    await expect(page.getByRole('heading', { name: pathWithoutTrailingSlash })).toBeVisible();
    await expect(page.getByRole('main')).toHaveAttribute('data-look', 'carbon');
    await expect(page.getByRole('group', { name: 'Canvas tools' }).getByRole('button')).toHaveCount(
      3,
    );
    await expect(page.locator('.narys-map .react-flow')).toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)',
    );
    await expect(page.getByText(FLASK_JSON_REVISION.slice(0, 12), { exact: true })).toBeVisible();
    expect((await page.request.get(summary)).headers()['cache-control']).toContain('no-store');

    const node = page.getByRole('button', { name: 'Inspect jsonify()', exact: true });
    await expect(node).toHaveAttribute('data-slot', 'button');
    await expect(node.getByText('Function', { exact: true })).toBeVisible();
    const call = page.getByRole('button', {
      name: 'Inspect current_app.response_class',
      exact: true,
    });
    await expect(call.getByText('Call', { exact: true })).toBeVisible();
    await expect(call.locator('.code-symbol-mark')).toHaveText('()');
    await expect(call.locator('.code-symbol-heading')).toHaveCSS(
      'background-color',
      'rgb(255, 255, 255)',
    );
    const inspector = page.getByRole('complementary');
    await node.click({ timeout: 3500 });
    await expect(inspector.getByText('Supported by source')).toBeVisible();
    await expect(node.locator('.code-symbol-heading')).toHaveCSS(
      'background-color',
      'rgb(255, 255, 255)',
    );
    await page.keyboard.press('Escape');
    await expect(inspector).toHaveCount(0);
    await expect(node).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(inspector.getByText('Supported by source')).toBeVisible();
    await expect(inspector.getByRole('heading')).toBeFocused();
    await inspector.getByRole('button', { name: /^Inspect source at/ }).press('Enter');
    await expect(inspector.getByRole('link')).toHaveAttribute('href', pinnedSource);
    await expect(
      inspector.getByText('mimetype=current_app.config', { exact: false }),
    ).toBeVisible();
    const wideViewport = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(inspector.getByRole('link')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    const projectBar = page.locator('header');
    const identity = await projectBar.locator('.project-identity').boundingBox();
    const actions = await projectBar.locator('.project-actions').boundingBox();
    expect(identity).not.toBeNull();
    expect(actions).not.toBeNull();
    if (identity && actions) expect(identity.y + identity.height).toBeLessThanOrEqual(actions.y);
    expect(
      await inspector
        .locator('.inspector-body')
        .evaluate((body) => body.scrollWidth - body.clientWidth),
    ).toBe(0);
    if (wideViewport) await page.setViewportSize(wideViewport);
    await page.keyboard.press('Escape');
    await expect(inspector).toHaveCount(0);
    await expect(node).toBeFocused();

    await page.getByRole('button', { name: 'Unconfirmed observation' }).click();
    await expect(inspector.getByText('Unconfirmed', { exact: true })).toBeVisible();
    await expect(inspector.getByText('remains unchecked', { exact: false })).toBeVisible();
    await expect(inspector.getByRole('button', { name: /^Inspect source at/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
  });

  await test.step('withhold source in the wrong context and reject viewer setup', async () => {
    const valid = await page.request.get(WorkspaceJourney.observation());
    const excerpt = FLASK_JSON_SOURCE.split('\n').slice(299, 303).join('\n');
    expect(await valid.json()).toMatchObject({
      observation: {
        evidence: {
          revision: FLASK_JSON_REVISION,
          claimId,
          scopeId: 'root',
          url: pinnedSource,
          excerpt,
        },
      },
    });

    for (const query of [
      WorkspaceJourney.observation({ commit: 'd'.repeat(40) }),
      WorkspaceJourney.observation({ scopeId: 'other-scope' }),
      WorkspaceJourney.observation({ id: 'other-claim' }),
    ]) {
      const response = await page.request.get(query);
      expect(await response.json()).toMatchObject({ observation: { kind: 'unavailable' } });
      expect(await response.text()).not.toContain('JSONIFY_MIMETYPE');
    }
    const otherWorkspace = await page.request.get(
      WorkspaceJourney.observation().replace('flask-pilot', 'another-workspace'),
    );
    expect(otherWorkspace.status()).toBe(404);
    const setup = await page.request.post(`${workspace}/setup`, {
      headers: { Origin: new URL(page.url()).origin },
      data: { path: FLASK_JSON_AREA },
    });
    expect(await setup.json()).toEqual({ kind: 'denied' });
  });

  await test.step('end the viewer session from an open inspection', async () => {
    await page.getByRole('button', { name: 'Inspect jsonify()', exact: true }).click();
    const inspector = page.getByRole('complementary');
    await inspector.getByRole('button', { name: /^Inspect source at/ }).click();
    await expect(inspector.getByRole('link')).toHaveAttribute('href', pinnedSource);
    const inspectionUrl = page.url();

    const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
    await page.route('**/api/auth/sign-out', (route) => route.abort(), { times: 1 });
    await signOut.click();
    await expect(page.getByRole('alert').filter({ hasText: 'Could not sign out' })).toBeVisible();
    await expect(inspector.getByRole('link')).toBeVisible();
    await signOut.press('Enter');
    const signIn = page.getByRole('button', { name: 'Sign in with GitHub' });
    await expect(signIn).toBeVisible();
    await expect(page).toHaveURL(appOrigin + '/');
    await expect(inspector).toHaveCount(0);
    await WorkspaceJourney.expectDenied(page.request);
    await page.goBack();
    await expect(signIn).toBeVisible();
    await expect(inspector).toHaveCount(0);
    await page.goto(inspectionUrl);
    await expect(signIn).toBeVisible();
    await expect(inspector).toHaveCount(0);

    await WorkspaceJourney.signIn(page, 'viewer');
  });

  await test.step('review the published Flask comparison and preserve its protected viewport through polling', async () => {
    await WorkspaceJourney.action(page.request, '/merges/queue-unattributed');
    const recent = page.locator('header').getByRole('button', { name: 'Recent merges' });
    await recent.press('Enter');
    await expect(page.getByRole('status').getByText('Checking latest merges')).toBeVisible({
      timeout: 8_000,
    });
    await expect(page.getByRole('heading', { name: 'Recent merges' })).toBeFocused();
    await WorkspaceJourney.action(page.request, '/merges/publish');
    const branchUpdate = page.getByRole('button', { name: /^Branch update/ });
    await expect(branchUpdate).toBeVisible();
    await expect(page.getByRole('status').getByText('Checking latest merges')).toHaveCount(0);
    await branchUpdate.press('Enter');
    const panel = page.getByRole('complementary');
    await expect(panel.getByText(/PR attribution unconfirmed/)).toBeVisible();
    const comparisonUrl = page.url();
    const inspect = panel.getByRole('button', { name: 'Inspect implementation' });
    await inspect.focus();
    await WorkspaceJourney.action(page.request, '/merges/queue');
    await WorkspaceJourney.action(page.request, '/merges/publish');
    await WorkspaceJourney.action(page.request, '/merges/queue-unrelated');
    await expect(page.getByRole('status').getByText('Checking latest merges')).toBeVisible({
      timeout: 8_000,
    });
    await expect(panel.getByRole('heading', { name: /PR #4692/ })).toBeVisible({ timeout: 8_000 });
    await expect(page).toHaveURL(comparisonUrl);
    await expect(inspect).toBeFocused();
    const merge = page.getByRole('button', { name: /PR #4692/ });
    await expect(
      panel.getByRole('definition').filter({ hasText: 'DefaultJSONProvider.response()' }),
    ).toBeVisible();
    await expect(panel.getByText('Deployment unconfirmed.')).toBeVisible();
    await expect(panel.getByRole('link', { name: /Read record/ })).toHaveAttribute(
      'href',
      'https://github.com/pallets/flask/pull/4692',
    );
    const after = panel.getByRole('button', { name: /^After/ });
    await expect(after).toHaveAttribute('aria-pressed', 'true');
    const providerCard = page.getByRole('button', {
      name: 'Inspect DefaultJSONProvider.response()',
      exact: true,
    });
    await expect
      .poll(async () => (await providerCard.boundingBox())?.width ?? 0)
      .toBeGreaterThan(175);
    const nodeCount = page.locator('.narys-map .react-flow__node');
    expect(await nodeCount.count()).toBeGreaterThan(35);
    await page.getByRole('button', { name: 'Fit view' }).click();
    await expect
      .poll(() =>
        nodeCount.evaluateAll((nodes) => {
          const bounds = nodes[0]?.closest('.narys-map')?.getBoundingClientRect();
          return (
            bounds !== undefined &&
            nodes.every((node) => {
              const rect = node.getBoundingClientRect();
              return rect.top >= bounds.top && rect.bottom <= bounds.bottom;
            })
          );
        }),
      )
      .toBeTruthy();
    await panel.getByRole('button', { name: 'Explore on canvas' }).press('Enter');
    await expect(
      page.getByRole('button', { name: 'Inspect jsonify()', exact: true }),
    ).toBeFocused();

    const canvasRelationship = page.getByRole('button', {
      name: 'Inspect calls from jsonify() to current_app.json.response',
      exact: true,
    });
    await canvasRelationship.press('Enter');
    await panel.getByRole('button', { name: /^Inspect source at/ }).press('Enter');
    await expect(panel.getByRole('link')).toHaveAttribute(
      'href',
      `https://github.com/pallets/flask/blob/${FLASK_JSON_AFTER_REVISION}/${FLASK_JSON_PATH}#L341-L341`,
    );
    await page.keyboard.press('Escape');
    await expect(after).toHaveAttribute('aria-pressed', 'true');
    await expect(canvasRelationship).toBeFocused();

    await expect(
      page.getByText(FLASK_JSON_AFTER_REVISION.slice(0, 12), { exact: true }),
    ).toBeVisible();
    await panel.getByRole('button', { name: /^Before/ }).press('Enter');
    await expect(page.getByText(FLASK_JSON_REVISION.slice(0, 12), { exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Inspect jsonify()', exact: true }),
    ).toBeVisible();
    const zoom = page
      .getByRole('group', { name: 'Canvas tools' })
      .getByRole('button', { name: 'Zoom in' });
    const viewport = page.locator('.react-flow__viewport');
    const beforeZoom = await viewport.evaluate((element) => element.style.transform);
    await zoom.click();
    await expect
      .poll(() => viewport.evaluate((element) => element.style.transform))
      .not.toBe(beforeZoom);
    const zoomed = await viewport.evaluate((element) => element.style.transform);
    const direct = panel.getByRole('button', { name: 'Inspect implementation' });
    await direct.focus();
    await expect(page.getByRole('status').getByText('Checking latest merges')).toBeVisible({
      timeout: 8_000,
    });
    await expect(direct).toBeFocused();
    expect(await viewport.evaluate((element) => element.style.transform)).toBe(zoomed);
    await WorkspaceJourney.action(page.request, '/merges/publish');
    await expect(page.getByRole('status').getByText('Checking latest merges')).toHaveCount(0);
    await expect(
      page.getByRole('list', { name: 'Recent architecture merges' }).getByRole('listitem'),
    ).toHaveCount(1);
    await expect(panel.getByRole('button', { name: /^Before/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(await viewport.evaluate((element) => element.style.transform)).toBe(zoomed);
    await expect(direct).toBeFocused();

    await direct.press('Enter');
    await expect(panel.getByRole('heading')).toBeFocused();
    await panel.getByRole('button', { name: /^Inspect source at/ }).press('Enter');
    await expect(panel.getByRole('link')).toHaveAttribute('href', pinnedSource);
    const pinnedUrl = page.url();
    const selected = new URL(pinnedUrl).searchParams;
    expect(selected.get('side')).toBe('before');
    expect(selected.get('revision')).toBe(FLASK_JSON_REVISION);
    expect(selected.get('scope')).toBe('root');
    await page.reload();
    await panel.getByRole('button', { name: /^Inspect source at/ }).press('Enter');
    await expect(panel.getByRole('link')).toHaveAttribute('href', pinnedSource);
    await page.keyboard.press('Escape');

    const relationship = panel.getByRole('button', {
      name: 'jsonify() → current_app.response_class',
      exact: true,
    });
    await relationship.press('Enter');
    await panel.getByRole('button', { name: /^Inspect source at/ }).press('Enter');
    await expect(panel.getByRole('link')).toHaveAttribute('href', pinnedSource);
    await page.keyboard.press('Escape');
    await expect(relationship).toBeFocused();

    await panel.getByRole('button', { name: 'Explore on canvas' }).press('Enter');
    const guided = page.locator('.narys-map [data-map-control]:focus');
    await expect(guided).toHaveCount(1);
    await guided.press('Enter');
    await panel.getByRole('button', { name: /^Inspect source at/ }).press('Enter');
    await expect(panel.getByRole('link')).toHaveAttribute('href', new RegExp(FLASK_JSON_REVISION));
    await page.keyboard.press('Escape');
    await expect(guided).toHaveCount(1);
    await panel.getByRole('button', { name: 'Close comparison' }).press('Enter');
    await expect(merge).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(recent).toBeFocused();
    await expect(page.getByRole('complementary')).toHaveCount(0);

    await page.goto(pinnedUrl);
    await panel.getByRole('button', { name: /^Inspect source at/ }).press('Enter');
    await expect(panel.getByRole('link')).toHaveAttribute('href', pinnedSource);
    await WorkspaceJourney.action(page.request, '/claims/revoke');
    const denied = await page.request.get(
      `${workspace}/view?kind=canvas&comparisonId=${selected.get('comparison')}&side=before&commit=${FLASK_JSON_REVISION}&scopeId=root`,
    );
    expect(denied.status()).toBe(404);
    expect(denied.headers()['cache-control']).toContain('no-store');
    await expect(panel).toHaveCount(0, { timeout: 8_000 });
    await WorkspaceJourney.signIn(page, 'viewer');
  });

  await test.step('enforce current role, repo access and session for the next protected request', async () => {
    await WorkspaceJourney.action(page.request, '/claims/revoke');
    await WorkspaceJourney.expectDenied(page.request);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Architecture map unavailable' })).toBeVisible();

    await WorkspaceJourney.action(page.request, '/claims/restore');
    expect((await page.request.get(summary)).status()).toBe(200);
    for (const outcome of ['deny', 'unavailable']) {
      await WorkspaceJourney.action(page.request, `/github/${outcome}`);
      await WorkspaceJourney.expectDenied(page.request);
    }
    await WorkspaceJourney.action(page.request, '/github/restore');
    expect((await page.request.get(summary)).status()).toBe(200);
    await WorkspaceJourney.action(page.request, '/claims/expire');
    await WorkspaceJourney.expectDenied(page.request);
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Sign in with GitHub' })).toBeVisible();

    await WorkspaceJourney.signIn(page, 'outsider');
    await WorkspaceJourney.expectDenied(page.request);
  });
});
