import type { APIResponse } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { ProjectionWire } from '@narys/projection/wire';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import { scopedProjectionVersion } from '@narys/projection/scoped-model';
import { expect, test, type Page, type Route } from '@playwright/test';
import type { ProjectionRequest } from '@narys/projection/model';
import type {
  ScopedInspectorRequest,
  ScopedExactScene,
  ScopedProjectionRequest,
} from '@narys/projection/scoped-model';
import type { InspectorRequest } from '@narys/projection/inspector-model';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';
import { browserWorkspace, groupedCallsFixture } from './workspace-data';

const api = '/api/workspaces/' + browserWorkspace.id;
const control = 'http://127.0.0.1:4329';
const legacyWire = new ProjectionWire();
const scopedWire = new ScopedProjectionWire();
const template = legacyWire.scene(
  JSON.parse(
    readFileSync(
      new URL(
        import.meta.resolve('@narys/projection/fixtures/contract/service-capabilities.scene.json'),
      ),
      'utf8',
    ),
  ),
);
const scopedPins = z
  .object({
    version: z.literal(scopedProjectionVersion),
    policyDigest: z.string().regex(/^[a-f0-9]{64}$/u),
  })
  .parse(
    JSON.parse(
      readFileSync(
        new URL(import.meta.resolve('@narys/projection/scoped-policy-pins.json')),
        'utf8',
      ),
    ),
  );
const snapshotIdSchema = z.string().regex(/^urn:narys:sir:snapshot:[a-f0-9]{64}$/u);
const recordIdSchema = z.string().regex(/^urn:narys:sir:record:[a-f0-9]{64}$/u);
const mergeFixture = z.object({ moduleId: recordIdSchema, snapshotId: snapshotIdSchema });
const pairLabel = z.object({ id: recordIdSchema, label: z.string() });
const comparisonPins = z.object({
  pairId: z.string().regex(/^pair:[a-f0-9]{64}$/u),
  baseline: snapshotIdSchema,
  target: snapshotIdSchema,
  relationshipLabels: z.object({ baseline: z.array(pairLabel), target: z.array(pairLabel) }),
});

class ScopedBrowserFixture {
  private constructor() {}

  public static async fixture(
    this: void,
    page: Page,
    path: string,
    status: number,
  ): Promise<APIResponse> {
    const response = await page.request.post(control + path, {
      headers: { Origin: control },
      maxRedirects: 0,
    });
    expect(response.status()).toBe(status);
    return response;
  }
}

test('serves exact scoped pages and a pinned witness under the restricted web role', async ({
  browser,
  page,
}) => {
  test.setTimeout(90_000);
  await ScopedBrowserFixture.fixture(page, '/sign-in/maintainer', 303);
  await page.goto('/');
  await page.getByRole('button', { name: 'Analyze repository' }).click();
  await expect(page.getByText('Waiting for the first admitted snapshot.')).toBeVisible();
  const publication = await ScopedBrowserFixture.fixture(page, '/publish-structure', 200);
  const data: unknown = await publication.json();
  if (
    typeof data !== 'object' ||
    data === null ||
    !('snapshotId' in data) ||
    typeof data.snapshotId !== 'string' ||
    !('moduleId' in data) ||
    typeof data.moduleId !== 'string' ||
    !('pagingModuleId' in data) ||
    typeof data.pagingModuleId !== 'string' ||
    !('groupedCallsModuleId' in data) ||
    typeof data.groupedCallsModuleId !== 'string' ||
    !('requestApplicationId' in data) ||
    typeof data.requestApplicationId !== 'string' ||
    !('journey' in data) ||
    typeof data.journey !== 'object' ||
    data.journey === null
  )
    throw new Error('Missing fixture snapshot and module identities.');
  const { snapshotId, moduleId, pagingModuleId, groupedCallsModuleId, requestApplicationId } = data;
  const taskboard = (name: string): string => {
    const value: unknown = Object.getOwnPropertyDescriptor(data.journey, name)?.value;
    if (typeof value !== 'string') throw new Error(`Missing TaskBoard journey record ${name}.`);
    return value;
  };

  const outline = () => page.getByRole('button', { name: 'Map outline', exact: true });
  await expect(
    page.getByRole('heading', { name: browserWorkspace.repository, exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zoom in', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  const zoom = page.getByLabel('Zoom level');
  await expect(zoom).not.toHaveText('100%');
  const savedZoom = await zoom.textContent();
  await outline().click();
  const outlineRegion = page.getByRole('region', { name: 'Map outline' });
  const openBackend = outlineRegion.getByRole('button', {
    name: 'Open Backend operations',
    exact: true,
  });
  await outlineRegion
    .locator('li')
    .filter({ has: page.getByRole('button', { name: 'Open Backend operations', exact: true }) })
    .getByRole('button', { name: /^Backend\b/ })
    .press('Enter');
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  await expect(inspector.getByRole('heading', { name: 'Backend', exact: true })).toBeVisible();
  const sourceTab = inspector.getByRole('tab', { name: 'Source' });
  await sourceTab.press('Enter');
  const viewport = page.locator('.react-flow__viewport');
  const savedViewport = await viewport.evaluate((element) => element.style.transform);
  const refused = async (route: Route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const request = scopedWire.request(route.request().postDataJSON());
    return route.continue({
      postData: JSON.stringify({
        ...request,
        scope: {
          ...request.scope,
          context: { kind: 'selected', ids: ['missing-taskboard-context'] },
        },
      }),
    });
  };
  await page.route('**' + api + '/projection', refused);
  await openBackend.press('Enter');
  const recovery = page.getByRole('region', { name: 'Scope result' });
  await expect(recovery.getByRole('status')).toContainText('Requested context unavailable');
  await expect(openBackend).toBeFocused();
  await expect(sourceTab).toHaveAttribute('aria-selected', 'true');
  const returnToContext = recovery.getByRole('button', { name: 'Return to open context' });
  await returnToContext.press('Enter');
  await expect(returnToContext).toBeFocused();
  await expect(recovery.getByRole('status')).toContainText('Open scope available');
  await expect(inspector.getByRole('heading', { name: 'Backend', exact: true })).toBeVisible();
  await expect(sourceTab).toHaveAttribute('aria-selected', 'true');
  const outlineFilter = outlineRegion.getByRole('textbox', { name: 'Filter map items' });
  await expect(outlineFilter).toBeInViewport();
  await outlineFilter.click({ trial: true });
  expect(await viewport.evaluate((element) => element.style.transform)).toBe(savedViewport);
  await page.unroute('**' + api + '/projection', refused);
  await inspector.getByRole('button', { name: 'Close inspector' }).click();
  await openBackend.click();
  await expect(page.getByRole('heading', { name: 'Backend', exact: true })).toBeVisible();
  if (!(await outlineRegion.isVisible())) await outline().click();
  await outlineRegion.getByRole('button', { name: /^Apply task operations\b/ }).click();
  await expect(inspector.getByText('Version 2 · Source-checked implementations')).toBeVisible();
  await expect(inspector.getByText('The displayed name was generated by AI.')).toBeVisible();
  await expect(
    inspector.getByText('Check the request and apply supported operations to project tasks.'),
  ).toBeVisible();
  await expect(
    inspector.getByText('A citation did not support an admitted implementation.'),
  ).toBeVisible();
  await inspector.getByRole('button', { name: 'Evidence for PATCH' }).press('Enter');
  await expect(inspector.getByText('Supported by source analysis')).toBeVisible();
  await inspector.getByRole('button', { name: /tasks\/route\.ts · 61:1/ }).click();
  await expect(inspector.getByText(/export async function PATCH/)).toBeVisible();
  await expect(inspector.locator('.projection-inspector-body')).toHaveJSProperty('scrollLeft', 0);
  expect(
    await inspector
      .locator('.projection-inspector-body')
      .evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);
  expect(
    await inspector
      .getByLabel(/^Source excerpt/)
      .evaluate((element) => element.scrollWidth > element.clientWidth),
  ).toBe(true);
  await inspector.getByRole('button', { name: 'Close inspector' }).click();
  await outlineRegion
    .getByRole('button', { name: /^Implementation: Apply task operations/ })
    .click();
  await expect(
    inspector.getByText('A citation did not support an admitted implementation.'),
  ).toBeVisible();
  await inspector.getByRole('button', { name: 'Evidence for this implementation' }).click();
  await expect(inspector.getByText('Supported by source analysis')).toBeVisible();
  await inspector.getByRole('button', { name: 'Close inspector' }).click();
  await outlineRegion
    .getByRole('button', { name: 'Open Apply task operations implementation' })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Apply task operations', exact: true }),
  ).toBeVisible();
  await outline().click();
  await page
    .getByRole('region', { name: 'Map outline' })
    .getByRole('button', { name: /^PATCH\b/ })
    .click();
  await inspector.getByRole('tab', { name: 'Source' }).click();
  await inspector.getByRole('button', { name: /tasks\/route\.ts/ }).click();
  await expect(inspector.getByText('export async function PATCH', { exact: false })).toBeVisible();
  await inspector.getByRole('button', { name: 'Close inspector' }).click();
  const handlerRead = page.waitForResponse((response) => {
    if (response.request().method() !== 'POST' || !response.url().endsWith(api + '/projection'))
      return false;
    const request = scopedWire.request(response.request().postDataJSON());
    return request.scope.lens === 'body';
  });
  await page.getByRole('button', { name: 'Open PATCH body', exact: true }).click();
  const handler = await handlerRead;
  expect(handler.status()).toBe(200);
  const body = scopedWire.result(await handler.json());
  if (body.kind !== 'exact') throw new Error('Expected the admitted TaskBoard handler cut.');
  expect(body.view.flowInventory?.incident).toMatchObject({
    kind: 'inline',
    ids: expect.any(Array),
  });
  expect(
    body.view.flowInventory?.incident.kind === 'inline' &&
      body.view.flowInventory.incident.ids.length,
  ).toBe(59);
  expect(body.view.request.scope.route.map(({ kind }) => kind)).toEqual([
    'structure',
    'capabilities',
    'implementations',
  ]);
  let visible: ScopedExactScene = body.view;
  const projectionResponse = () =>
    page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && response.url().endsWith(api + '/projection'),
    );
  const issuedScene = async (response: Awaited<ReturnType<typeof projectionResponse>>) => {
    expect(response.status()).toBe(200);
    const result = scopedWire.result(await response.json());
    if (result.kind !== 'exact') throw new Error('Expected the authorized exact executable scope.');
    return result.view;
  };
  const entry = async (name: string) => {
    if (visible.kind !== 'graph') throw new Error('Expected an executable graph.');
    const id = taskboard(name);
    const record = visible.nodes.find(
      (node) => (node.identity === 'primary' ? node.primaryId : node.canonicalId) === id,
    );
    if (record === undefined) throw new Error(`Missing placed ${name} in the issued graph.`);
    if (await outline().isVisible()) await outline().click();
    const selector = `button[data-selection-id="${record.id}"]`;
    const outlineRegion = page.getByRole('region', { name: 'Map outline' });
    const button = outlineRegion.locator(selector);
    return {
      button,
      row: outlineRegion.locator('li').filter({ has: page.locator(selector) }),
    };
  };
  const openRecord = async (name: string, action: RegExp) => {
    const { row } = await entry(name);
    const pending = projectionResponse();
    await row.getByRole('button', { name: action }).click();
    visible = await issuedScene(await pending);
  };
  const goBack = async () => {
    const pending = projectionResponse();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    visible = await issuedScene(await pending);
  };
  await openRecord('handlerAssignment', /^Expand /);
  await openRecord('handlerAwait', /^Expand /);
  await openRecord('handlerCall', /^Follow /);
  expect(visible.flowInventory?.incident).toMatchObject({ kind: 'inline', ids: expect.any(Array) });
  expect(
    visible.flowInventory?.incident.kind === 'inline' && visible.flowInventory.incident.ids.length,
  ).toBe(89);
  await openRecord('loop', /^Open .* behavior$/);
  await openRecord('loopBody', /^Expand /);
  if (visible.kind !== 'graph') throw new Error('Expected the checked iteration graph.');
  expect(
    visible.edges.some(
      (edge) => edge.kind === 'control-flow' && edge.qualifier.transitionKind === 'continue',
    ),
  ).toBe(true);
  await openRecord('switchId', /^Open .* behavior$/);
  await expect((await entry('join')).button).toBeVisible();
  await goBack();
  await goBack();
  await openRecord('persist', /^Open .* behavior$/);
  await openRecord('guarded', /^Expand /);
  await openRecord('saveAwait', /^Expand /);
  await (await entry('saveCall')).button.click();
  await expect(inspector.getByText('Declared only', { exact: false })).toBeVisible();
  await inspector.getByRole('tab', { name: 'Source' }).click();
  await inspector.getByRole('button', { name: /src\/tasks\.ts/ }).click();
  await expect(inspector.locator('pre')).toContainText('this.repository.saveAll');
  await inspector.getByRole('button', { name: 'Close inspector' }).click();
  await goBack();
  for (const label of ['PATCH', 'Apply task operations', 'Backend', browserWorkspace.repository]) {
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page.getByRole('heading', { name: label, exact: true })).toBeVisible();
  }
  await expect(zoom).toHaveText(savedZoom ?? '');

  const request = (anchor: string, mode: 'architecture' | 'membership'): ProjectionRequest => ({
    ...template.request,
    scope: {
      snapshotId,
      anchor: { kind: 'record', recordId: anchor },
      lens: 'structure',
      perspective: 'implementation',
      context: { kind: 'contextless' },
      route: [],
      policyDigest: template.request.scope.policyDigest,
      policyVersion: template.request.scope.policyVersion,
    },
    detail: 'overview',
    mode,
    budget: { maxPrimary: 24, maxNodes: 48, maxEdges: 96 },
    expandedNodeIds: [],
  });
  const sceneFor = async (input: ProjectionRequest) => {
    const response = await page.request.post(api + '/projection', { data: input });
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('private, no-store');
    return legacyWire.scene(await response.json());
  };
  const group = request(pagingModuleId, 'membership');
  const first = await sceneFor(group);
  if (first.kind !== 'member-list' || first.page.nextCursor === undefined)
    throw new Error('Expected the first exact member page.');
  expect(first.page.totalKnown).toBe(275);
  const second = await sceneFor({ ...group, cursor: first.page.nextCursor });
  if (second.kind !== 'member-list') throw new Error('Expected the continuation page.');
  expect(second.scopeId).toBe(first.scopeId);
  expect(second.page.entries).toHaveLength(19);
  expect(
    new Set([...first.page.entries, ...second.page.entries].map(({ recordId }) => recordId)).size,
  ).toBe(275);
  const tampered = await page.request.post(api + '/projection', {
    data: { ...group, cursor: first.page.nextCursor + 'A' },
  });
  expect(tampered.status()).toBe(422);

  const scopedRequest: ScopedProjectionRequest = {
    ...group,
    schemaVersion: scopedPins.version,
    scope: {
      ...group.scope,
      policyVersion: scopedPins.version,
      policyDigest: scopedPins.policyDigest,
    },
  };
  const openFixtureScope = async (target: Page, input: ScopedProjectionRequest) => {
    const projectionUrl = `**${api}/projection?projectionVersion=${encodeURIComponent(scopedPins.version)}`;
    // Seed the independently admitted fixture scope through the normal protected endpoint.
    await target.route(projectionUrl, async (route) => {
      const response = await route.fetch({ method: 'POST', postData: input });
      await route.fulfill({ response });
    });
    const projected = target.waitForResponse(projectionUrl);
    await target.goto('/');
    return issuedScene(await projected);
  };

  for (const [lens, displayedReceiver] of [
    ['structure', 'Items API'],
    ['capabilities', 'POST /api/items/{itemId}'],
  ] as const) {
    await test.step(`opens and returns from the exact receiving operation in the ${lens} view`, async () => {
      const requests = await page.context().newPage();
      try {
        const scene = await openFixtureScope(requests, {
          ...scopedRequest,
          mode: 'architecture',
          scope: {
            ...scopedRequest.scope,
            anchor: { kind: 'record', recordId: requestApplicationId },
            lens,
          },
        });
        if (scene.kind !== 'graph') throw new Error('Expected the checked request graph.');
        const edge = scene.edges.find(
          (candidate) => candidate.kind === 'relation' && candidate.family === 'request',
        );
        if (edge?.kind !== 'relation') throw new Error('Missing witnessed browser request.');
        expect(scene.nodes.find(({ id }) => id === edge.targetNodeId)?.label).toBe(
          displayedReceiver,
        );

        await requests.getByRole('button', { name: 'Zoom in', exact: true }).click();
        const requestZoom = requests.getByLabel('Zoom level');
        await expect(requestZoom).not.toHaveText('100%');
        const previousZoom = await requestZoom.textContent();
        await requests.getByRole('button', { name: 'Map outline', exact: true }).click();
        await requests
          .getByRole('region', { name: 'Map outline' })
          .locator(`button[data-selection-id="${edge.id}"]`)
          .press('Enter');
        const detail = requests.getByRole('complementary', { name: 'Inspector' });
        await detail.getByRole('tab', { name: 'Source' }).click();
        const sending = detail.getByRole('region', { name: 'Browser request source' });
        await sending
          .getByRole('button', { name: 'request-journey/src/panel.tsx · 10:22–10:61', exact: true })
          .press('Enter');
        await expect(sending.locator('pre')).toHaveText('`/api/items/${encodeURIComponent(item)}`');
        await sending
          .getByRole('button', { name: 'request-journey/src/panel.tsx · 10:16–10:82', exact: true })
          .press('Enter');
        await expect(sending.locator('pre')).toContainText('method: "POST"');
        const receiving = detail.getByRole('region', { name: 'Receiving operation source' });
        await receiving
          .getByRole('button', {
            name: 'request-journey/src/app/api/items/[itemId]/route.ts · 2:17–2:20',
            exact: true,
          })
          .press('Enter');
        await expect(receiving.locator('pre')).toHaveText('POST');
        await detail
          .getByRole('button', { name: 'Open receiving operation', exact: true })
          .press('Enter');
        await expect(
          detail.getByRole('heading', { name: 'POST /api/items/{itemId}', exact: true }),
        ).toBeVisible();
        await requests.getByRole('button', { name: 'Back', exact: true }).click();
        await expect(detail.getByRole('region', { name: 'Browser request source' })).toBeVisible();
        await expect(requestZoom).toHaveText(previousZoom ?? '');
      } finally {
        await requests.close();
      }
    });
  }
  await test.step('opens the source of a grouped call beyond the graph preview', async () => {
    const calls = await page.context().newPage();
    try {
      const scene = await openFixtureScope(calls, {
        ...scopedRequest,
        mode: 'architecture',
        scope: {
          ...scopedRequest.scope,
          anchor: { kind: 'record', recordId: groupedCallsModuleId },
        },
      });
      if (scene.kind !== 'graph') throw new Error('Expected the grouped call graph.');
      const edge = scene.edges.find(
        (candidate) => candidate.kind === 'relation' && candidate.derivation === 'aggregated',
      );
      if (edge?.kind !== 'relation') throw new Error('Missing grouped call relationship.');
      expect(edge.contributions).toHaveLength(8);

      await calls.getByRole('button', { name: 'Map outline', exact: true }).click();
      await calls
        .getByRole('region', { name: 'Map outline' })
        .locator(`button[data-selection-id="${edge.id}"]`)
        .press('Enter');
      const detail = calls.getByRole('complementary', { name: 'Inspector' });
      await detail.getByRole('tab', { name: 'Contributions' }).click();
      const status = detail.getByRole('status');
      const next = detail.getByRole('button', { name: 'Next page' });
      await expect(status).toHaveText('Contributions 1–6 of 20');
      await next.press('Enter');
      await expect(status).toHaveText('Contributions 7–12 of 20');
      const contributionRead = calls.waitForResponse((response) => {
        if (!response.url().endsWith(api + '/inspector') || response.request().method() !== 'POST')
          return false;
        const input = scopedWire.inspectorRequest(response.request().postDataJSON());
        return input.section === 'contributions' && input.page.offset === 12;
      });
      await next.press('Enter');
      await expect(status).toHaveText('Contributions 13–18 of 20');
      const contributionResponse = await contributionRead;
      expect(contributionResponse.status()).toBe(200);
      const contribution = scopedWire.inspectionResponse(await contributionResponse.json());
      if (contribution.section !== 'contributions')
        throw new Error('Expected the contribution page.');
      const selected = contribution.page.entries[0];
      if (selected === undefined) throw new Error('Missing a contribution beyond the preview.');
      expect(edge.contributions.map(({ sourceId }) => sourceId)).not.toContain(
        selected.contribution.sourceId,
      );
      const selectedEvidence = calls.waitForResponse((response) => {
        if (!response.url().endsWith(api + '/inspector') || response.request().method() !== 'POST')
          return false;
        const input = scopedWire.inspectorRequest(response.request().postDataJSON());
        return input.section === 'evidence' && input.contributionId === selected.id;
      });
      await detail
        .getByRole('tabpanel')
        .getByRole('listitem')
        .first()
        .getByRole('button')
        .press('Enter');
      expect((await selectedEvidence).ok()).toBe(true);
      const citation = detail.getByRole('button', { name: new RegExp(groupedCallsFixture.path) });
      const location = (await citation.textContent())?.match(/ · (\d+)(?:[:–]|$)/u);
      const line = Number(location?.[1]);
      const sourceLine = groupedCallsFixture.source.split('\n')[line - 1]?.trim();
      const expression = sourceLine?.match(/^(target\(\d+\));$/)?.[1];
      if (expression === undefined) throw new Error('Expected the pinned call expression.');
      await citation.press('Enter');
      await expect(detail.locator('pre')).toHaveText(expression);
    } finally {
      await calls.close();
    }
  });
  const scopedPage = async (input: ScopedProjectionRequest) => {
    const response = await page.request.post(api + '/projection', { data: input });
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('private, no-store');
    const result = scopedWire.result(await response.json());
    if (result.kind !== 'exact' || result.view.kind !== 'member-list')
      throw new Error('Expected the versioned member page.');
    return { ...result, view: result.view };
  };
  const issued = await scopedPage(scopedRequest);
  if (issued.continuation === undefined) throw new Error('Missing versioned continuation.');
  expect(issued.view.page.nextCursor).toBeUndefined();
  expect(issued.view.page.entries).toEqual(first.page.entries);
  expect(issued.expiresAt).toBeGreaterThan(Date.now());
  const continued = await scopedPage({ ...scopedRequest, continuation: issued.continuation });
  expect(continued.scopeId).toBe(issued.scopeId);
  expect(continued.resultId).not.toBe(issued.resultId);
  expect(continued.view.page.entries).toEqual(second.page.entries);
  expect(continued.continuation).toBeUndefined();
  const member = continued.view.page.entries[0];
  if (member === undefined) throw new Error('Missing versioned page member.');
  const selectedMember = {
    schemaVersion: continued.schemaVersion,
    sceneId: continued.view.sceneId,
    snapshotId,
    resultHandle: continued.resultHandle,
    selection: { kind: 'member', id: member.recordId },
    citation: { kind: 'record', recordId: member.recordId },
  } as const;
  const scopedInspect = async (input: ScopedInspectorRequest, query = '') => {
    const response = await page.request.post(api + '/inspector' + query, { data: input });
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('private, no-store');
    return scopedWire.inspectionResponse(await response.json());
  };
  const cited = await scopedInspect({
    ...selectedMember,
    section: 'evidence',
    page: { offset: 0, limit: 1 },
  });
  if (cited.section !== 'evidence' || cited.page.entries[0] === undefined)
    throw new Error('Missing versioned member evidence.');
  const memberSource = {
    ...selectedMember,
    section: 'source',
    evidenceId: cited.page.entries[0].id,
  } as const;
  expect(await scopedInspect(memberSource)).toMatchObject({
    resultId: continued.resultId,
    section: 'source',
    data: { status: 'verified', excerpt: expect.stringContaining('export interface Entry') },
  });
  const wrongResult = await page.request.post(api + '/inspector', {
    data: { ...memberSource, resultHandle: issued.resultHandle },
  });
  expect(wrongResult.status()).toBe(422);
  const wrongPurpose = await page.request.post(api + '/projection', {
    data: { ...scopedRequest, continuation: issued.resultHandle },
  });
  expect(wrongPurpose.status()).toBe(404);
  const wrongBudget = await page.request.post(api + '/projection', {
    data: {
      ...scopedRequest,
      budget: { ...scopedRequest.budget, maxEdges: 1 },
      continuation: issued.continuation,
    },
  });
  expect(wrongBudget.status()).toBe(404);
  const deniedContext = await page.request.post(api + '/projection', {
    data: {
      ...scopedRequest,
      scope: { ...scopedRequest.scope, context: { kind: 'selected', ids: ['absent'] } },
    },
  });
  expect(deniedContext.status()).toBe(422);
  expect(await deniedContext.json()).toEqual({ error: 'unknown-context' });

  const graphRequest = request(moduleId, 'architecture');
  const graph = await sceneFor(graphRequest);
  if (graph.kind !== 'graph') throw new Error('Expected an exact structure graph.');
  const active = graph.nodes.find(
    (node) => node.identity === 'primary' && node.recordKind === RecordKinds.Callable,
  );
  if (active?.identity !== 'primary') throw new Error('Missing test callable.');
  const binding = {
    schemaVersion: graph.schemaVersion,
    snapshotId: graph.request.scope.snapshotId,
    sceneId: graph.sceneId,
    selection: { kind: 'node', id: active.id },
  } as const;
  const inspect = async (input: InspectorRequest) => {
    const response = await page.request.post(api + '/inspector', { data: input });
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('private, no-store');
    return legacyWire.inspectionResponse(await response.json());
  };
  const slice = { offset: 0, limit: 64 };
  for (const memberPage of [first, second]) {
    const member = memberPage.page.entries[0];
    if (member === undefined) throw new Error('Expected a member on the issued page.');
    const memberBinding = {
      schemaVersion: memberPage.schemaVersion,
      snapshotId: memberPage.request.scope.snapshotId,
      sceneId: memberPage.sceneId,
      selection: { kind: 'member', id: member.recordId },
      citation: { kind: 'record', recordId: member.recordId },
    } as const;
    const memberEvidence = await inspect({ ...memberBinding, section: 'evidence', page: slice });
    if (memberEvidence.section !== 'evidence' || memberEvidence.page.entries[0] === undefined)
      throw new Error('Missing member record evidence.');
    const memberSource = {
      ...memberBinding,
      section: 'source',
      evidenceId: memberEvidence.page.entries[0].id,
    } as const;
    expect(await inspect(memberSource)).toMatchObject({
      section: 'source',
      data: { status: 'verified', excerpt: expect.stringContaining('export interface Entry') },
    });
    if (memberPage === second) {
      const offPage = await page.request.post(api + '/inspector', {
        data: { ...memberSource, sceneId: first.sceneId },
      });
      expect(offPage.status()).toBe(422);
      expect(await offPage.json()).toEqual({ error: 'unsupported-selection' });
    }
  }
  const assertions = await inspect({ ...binding, section: 'assertions', page: slice });
  if (assertions.section !== 'assertions') throw new Error('Missing assertions.');
  const membership = assertions.page.entries.find(
    (entry) => entry.kind === 'association' && entry.association.kind === AssociationKinds.Declares,
  );
  if (membership?.kind !== 'association') throw new Error('Missing membership assertion.');
  expect(active.membershipSupportIds).toContain(membership.association.id);
  const supports = await inspect({
    ...binding,
    section: 'supports',
    page: slice,
    assertionId: membership.id,
  });
  if (supports.section !== 'supports' || supports.page.entries[0] === undefined)
    throw new Error('Missing membership support.');
  const citation = {
    kind: 'support',
    supportId: supports.page.entries[0].id,
    assertionId: membership.id,
  } as const;
  const locations = await inspect({ ...binding, section: 'evidence', page: slice, citation });
  if (locations.section !== 'evidence' || locations.page.entries[0] === undefined)
    throw new Error('Missing evidence.');
  const sourceRequest = {
    ...binding,
    citation,
    section: 'source',
    evidenceId: locations.page.entries[0].id,
  } as const;
  expect(await inspect(sourceRequest)).toMatchObject({
    section: 'source',
    data: { status: 'verified', excerpt: expect.stringContaining('return 100') },
  });

  const updated = mergeFixture.parse(
    await (await ScopedBrowserFixture.fixture(page, '/merge-structure', 200)).json(),
  );
  const comparisonPath = api + '/comparison?format=architecture';
  const comparison = await page.request.get(comparisonPath);
  expect(comparison.status()).toBe(200);
  const comparisonDocument: unknown = await comparison.json();
  const pair = comparisonPins.parse(comparisonDocument);
  expect(comparisonDocument).toMatchObject({
    pairId: expect.stringMatching(/^pair:[a-f0-9]{64}$/),
    baseline: snapshotId,
    target: updated.snapshotId,
    outcome: 'compared',
    purpose: { kind: 'branch-landing' },
    subjectChanges: expect.arrayContaining([expect.objectContaining({ kind: 'source-only' })]),
  });
  expect(comparison.headers()['cache-control']).toBe('private, no-store');
  for (const [side, observation, callable] of [
    ['baseline', 'before', 'legacyReport'],
    ['target', 'after', 'renderReport'],
  ] as const) {
    const labels = pair.relationshipLabels[side];
    const sourceId = labels?.find(({ label }) => label === 'reporting.ts')?.id;
    const targetId = labels?.find(({ label }) => label === callable)?.id;
    if (sourceId === undefined || targetId === undefined)
      throw new Error(`Missing exact comparison endpoint labels on ${side}.`);
    expect(comparisonDocument).toMatchObject({
      relationshipChanges: expect.arrayContaining([
        expect.objectContaining({
          kind: 'undetermined',
          reason: 'insufficient-evidence',
          [observation]: expect.objectContaining({
            kind: 'Declares',
            sourceId,
            targetId,
            evidenceIds: expect.arrayContaining([
              expect.stringMatching(/^urn:narys:sir:record:[a-f0-9]{64}$/),
            ]),
          }),
        }),
      ]),
    });
  }
  await page.reload();
  const disclosure = page.getByText('Latest comparison', { exact: true });
  await disclosure.focus();
  await disclosure.press('Enter');
  const relationships = page.getByRole('list', { name: 'Relationship changes' });
  await expect(relationships).toContainText(
    'Before · reporting.ts declares legacyReport · Undetermined · Matching evidence is insufficient',
  );
  await expect(relationships).toContainText(
    'After · reporting.ts declares renderReport · Undetermined · Matching evidence is insufficient',
  );
  for (const [label, side, expectedSnapshot, sourceModule, excerpt] of [
    ['Before', 'baseline', pair.baseline, moduleId, 'return 100'],
    ['After', 'target', pair.target, updated.moduleId, 'return 200'],
  ] as const) {
    const sideRead = page.waitForResponse(
      (response) =>
        response.url().includes(`pairId=${encodeURIComponent(pair.pairId)}&side=${side}`) &&
        response.url().includes(api + '/projection'),
    );
    await page.getByRole('button', { name: label, exact: true }).click();
    const issuedSide = await sideRead;
    expect(issuedSide.status()).toBe(200);
    const loaded = scopedWire.result(await issuedSide.json());
    if (loaded.kind !== 'exact') throw new Error('Expected the authorized exact side.');
    expect(loaded.view.request.scope.snapshotId).toBe(expectedSnapshot);
    await expect(
      page.getByRole('button', { name: label, exact: true, pressed: true }),
    ).toBeVisible();
    await expect(page.getByRole('region', { name: 'Architecture changes' })).toContainText(
      'Branch landing',
    );

    const sideQuery = `?pairId=${encodeURIComponent(pair.pairId)}&side=${side}`;
    const sourceGraph = await page.request.post(api + '/projection' + sideQuery, {
      data: {
        ...scopedRequest,
        mode: 'architecture',
        scope: {
          ...scopedRequest.scope,
          snapshotId: expectedSnapshot,
          anchor: { kind: 'record', recordId: sourceModule },
        },
      },
    });
    expect(sourceGraph.status()).toBe(200);
    const issuedSource = scopedWire.result(await sourceGraph.json());
    if (issuedSource.kind !== 'exact' || issuedSource.view.kind !== 'graph')
      throw new Error('Expected the verified source module on the exact side.');
    const callable = issuedSource.view.nodes.find(
      (node) => node.identity === 'primary' && node.recordKind === RecordKinds.Callable,
    );
    if (callable?.identity !== 'primary') throw new Error('Missing component evidence.');
    const source = {
      schemaVersion: issuedSource.schemaVersion,
      snapshotId: expectedSnapshot,
      sceneId: issuedSource.view.sceneId,
      resultHandle: issuedSource.resultHandle,
      selection: { kind: 'node' as const, id: callable.id },
      citation: { kind: 'record' as const, recordId: callable.primaryId },
    };
    const citation = { ...source, section: 'evidence' as const, page: slice };
    const wrongSide = side === 'baseline' ? 'target' : 'baseline';
    const wrongQuery = `?pairId=${encodeURIComponent(pair.pairId)}&side=${wrongSide}`;
    expect(
      (await page.request.post(api + '/inspector' + wrongQuery, { data: citation })).status(),
    ).toBe(404);
    expect((await page.request.post(api + '/inspector', { data: citation })).status()).toBe(404);
    const evidence = await scopedInspect(citation, sideQuery);
    if (evidence.section !== 'evidence' || evidence.page.entries[0] === undefined)
      throw new Error('Expected the selected side evidence.');
    expect(
      await scopedInspect(
        {
          ...source,
          section: 'source',
          evidenceId: evidence.page.entries[0].id,
        },
        sideQuery,
      ),
    ).toMatchObject({ data: { status: 'verified', excerpt: expect.stringContaining(excerpt) } });
  }
  const changedPair = await page.request.get(`${comparisonPath}&pairId=pair:${'0'.repeat(64)}`);
  expect(changedPair.status()).toBe(404);
  await page.getByRole('button', { name: 'Active map', exact: true }).click();

  const anonymous = await browser.newContext({ baseURL: new URL(page.url()).origin });
  try {
    const guest = await anonymous.newPage();
    await guest.goto('/');
    await expect(
      guest.getByText('Sign in with GitHub to open your private architecture workspace.'),
    ).toBeVisible();
    expect((await guest.request.get(api + '/projection')).status()).toBe(404);
    const publicationPath = api + '/publication';
    const updatePublication = async (enabled: boolean, status: number) => {
      const read = await page.request.get(publicationPath);
      expect(read.status()).toBe(200);
      const setting = z.object({ generation: z.int().nonnegative() }).parse(await read.json());
      const response = await page.request.patch(publicationPath, {
        headers: { Origin: new URL(page.url()).origin },
        data: { published: enabled, generation: setting.generation },
      });
      expect(response.status()).toBe(status);
    };
    await updatePublication(true, 409);
    await ScopedBrowserFixture.fixture(page, '/public-repository', 204);
    await updatePublication(true, 200);
    await guest.reload();
    await expect(
      guest.getByRole('heading', { name: browserWorkspace.repository, exact: true }),
    ).toBeVisible();
    const visiblePair = await guest.request.get(`${comparisonPath}&pairId=${pair.pairId}`);
    expect(visiblePair.status()).toBe(200);
    expect(visiblePair.headers()['cache-control']).toBe('private, no-store');
    expect(await visiblePair.json()).toMatchObject({ pairId: pair.pairId });
    expect((await guest.request.post(api + '/inspector', { data: memberSource })).status()).toBe(
      404,
    );
    const guestRead = await guest.request.post(api + '/projection', {
      data: {
        ...scopedRequest,
        mode: 'architecture',
        scope: { ...scopedRequest.scope, anchor: { kind: 'record', recordId: moduleId } },
      },
    });
    expect(guestRead.status()).toBe(200);
    const own = scopedWire.result(await guestRead.json());
    if (own.kind !== 'exact' || own.view.kind !== 'graph')
      throw new Error('Missing guest architecture.');
    const declared = own.view.nodes.find(
      (node) => node.identity === 'primary' && node.recordKind === RecordKinds.Callable,
    );
    if (declared?.identity !== 'primary') throw new Error('Missing public evidence target.');
    const selection = {
      schemaVersion: own.schemaVersion,
      snapshotId,
      sceneId: own.view.sceneId,
      resultHandle: own.resultHandle,
      selection: { kind: 'node' as const, id: declared.id },
      citation: { kind: 'record' as const, recordId: declared.primaryId },
    };
    const evidence = await guest.request.post(api + '/inspector', {
      data: { ...selection, section: 'evidence', page: slice },
    });
    expect(evidence.status()).toBe(200);
    const citations = scopedWire.inspectionResponse(await evidence.json());
    if (citations.section !== 'evidence' || citations.page.entries[0] === undefined)
      throw new Error('Missing guest source citation.');
    const guestCitation = {
      ...selection,
      section: 'source',
      evidenceId: citations.page.entries[0].id,
    };
    const publicSource = await guest.request.post(api + '/inspector', { data: guestCitation });
    expect(publicSource.status()).toBe(200);
    expect(await publicSource.json()).toMatchObject({
      data: { status: 'verified', excerpt: expect.stringContaining('return 100') },
    });
    await updatePublication(false, 200);
    expect((await guest.request.get(api + '/projection')).status()).toBe(404);
    expect((await guest.request.get(`${comparisonPath}&pairId=${pair.pairId}`)).status()).toBe(404);
    expect((await guest.request.post(api + '/inspector', { data: guestCitation })).status()).toBe(
      404,
    );
    await guest.reload();
    await expect(
      guest.getByText('Sign in with GitHub to open your private architecture workspace.'),
    ).toBeVisible();
  } finally {
    await anonymous.close();
  }

  const viewerContext = await browser.newContext({ baseURL: new URL(page.url()).origin });
  try {
    const viewer = await viewerContext.newPage();
    await ScopedBrowserFixture.fixture(viewer, '/sign-in/viewer', 303);
    await ScopedBrowserFixture.fixture(page, '/hold-source', 204);
    const pending = viewer.request.post(api + '/inspector', { data: sourceRequest });
    try {
      await expect
        .poll(async () => {
          const status = await page.request.post(control + '/source-held', {
            headers: { Origin: control },
          });
          return status.status();
        })
        .toBe(204);
      await ScopedBrowserFixture.fixture(page, '/revoke-viewer', 204);
    } finally {
      await ScopedBrowserFixture.fixture(page, '/release-source', 204);
    }
    const withheld = await pending;
    expect(withheld.status()).toBe(404);
    expect(withheld.headers()['cache-control']).toBe('private, no-store');
    expect(await withheld.json()).toEqual({ error: 'unavailable' });
    expect((await viewer.request.get(`${comparisonPath}&pairId=${pair.pairId}`)).status()).toBe(
      404,
    );
  } finally {
    await viewerContext.close();
  }
  await ScopedBrowserFixture.fixture(page, '/fail-source', 204);
  expect(await inspect(sourceRequest)).toMatchObject({
    section: 'source',
    data: { status: 'unavailable' },
  });

  const oversized = await page.request.post(api + '/projection', {
    headers: { 'Content-Type': 'application/json' },
    data: ' '.repeat(4 * 1024 * 1024 + 1),
  });
  expect(oversized.status()).toBe(413);
  await ScopedBrowserFixture.fixture(page, '/remove-structure-proof', 204);
  expect((await page.request.get(`${comparisonPath}&pairId=${pair.pairId}`)).status()).toBe(404);
  for (const [path, body] of [
    ['projection', graphRequest],
    ['inspector', sourceRequest],
  ] as const) {
    const denied = await page.request.post(api + '/' + path, { data: body });
    expect(denied.status()).toBe(404);
    expect(await denied.json()).toEqual({ error: 'unavailable' });
  }
});
