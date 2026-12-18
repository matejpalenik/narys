import { WorkspaceBrowser } from './workspace-browser';
import { WorkspaceProjectionProvider } from '../../../storybook/fixtures/projection/workspace-provider';
import type { APIResponse } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { ProjectionWire } from '@narys/projection/wire';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import { scopedProjectionVersion } from '@narys/projection/scoped-model';
import { expect, test, type Page } from '@playwright/test';
import type { ProjectionRequest } from '@narys/projection/model';
import type {
  ScopedInspectorRequest,
  ScopedProjectionResult,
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
  await page.emulateMedia({ colorScheme: 'dark' });
  await WorkspaceBrowser.setup(page, 'picker');
  await expect(page.locator('html')).toHaveClass(/dark/);
  const overviewPath = api + '/overview?scope=overview';
  const pending = await page.request.get(overviewPath);
  expect(pending.status()).toBe(202);
  expect(pending.headers()['cache-control']).toBe('private, no-store');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Analysis pending' })).toBeVisible();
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
  const modules = page.getByRole('button', { name: 'Modules', exact: true });
  await expect(modules).toBeVisible({ timeout: 20000 });
  await expect(page.locator('.react-flow')).toHaveClass(/dark/);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await expect(page.getByTitle(browserWorkspace.initialRevision)).toBeVisible();
  await modules.click();
  await expect(page.getByRole('heading', { name: 'Source modules' })).toBeVisible();
  const inspectModule = page.getByRole('button', { name: /^Inspect / }).first();
  await inspectModule.press('Enter');
  const panel = page.getByRole('complementary', { name: 'Selection' });
  const selected = await panel.getByRole('heading', { level: 2 }).innerText();
  await panel.getByRole('button', { name: 'View declarations' }).click();
  await expect(page.getByRole('heading', { name: 'Structure' })).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(panel.getByRole('heading', { level: 2 })).toHaveText(selected);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText('Page 2', { exact: true })).toBeVisible();
  await page.reload();
  await expect(modules).toBeVisible();
  const taskboard = (name: string): string => {
    const value: unknown = Object.getOwnPropertyDescriptor(data.journey, name)?.value;
    if (typeof value !== 'string') throw new Error(`Missing TaskBoard journey record ${name}.`);
    return value;
  };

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
  const scopedInspect = async (input: ScopedInspectorRequest, query = '') => {
    const response = await page.request.post(api + '/inspector' + query, { data: input });
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('private, no-store');
    return scopedWire.inspectionResponse(await response.json());
  };

  type Exact = Extract<ScopedProjectionResult, { kind: 'exact' }>;
  const fixture = new WorkspaceProjectionProvider(browserWorkspace.id);
  const exact = async (input: ScopedProjectionRequest): Promise<Exact> => {
    const response = await page.request.post(api + '/projection', { data: input });
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('private, no-store');
    const result = scopedWire.result(await response.json());
    if (result.kind !== 'exact') throw new Error('Expected the authorized exact scope.');
    expect(result.view.request.scope.snapshotId).toBe(snapshotId);
    return result;
  };
  const sources = async (
    result: Exact,
    selection: { kind: 'node' | 'edge'; id: string },
    recordId: string,
    contributionId?: string,
  ) => {
    const binding = {
      schemaVersion: result.schemaVersion,
      snapshotId,
      sceneId: result.view.sceneId,
      resultHandle: result.resultHandle,
      selection,
      citation: { kind: 'record' as const, recordId },
      ...(contributionId ? { contributionId } : {}),
    };
    const locations = await scopedInspect({
      ...binding,
      section: 'evidence',
      page: { offset: 0, limit: 20 },
    });
    if (locations.section !== 'evidence' || locations.page.entries.length === 0)
      throw new Error('Missing evidence.');
    const excerpts: string[] = [];
    for (const entry of locations.page.entries) {
      const response = await scopedInspect({ ...binding, section: 'source', evidenceId: entry.id });
      if (response.section !== 'source' || response.data.status !== 'verified')
        throw new Error('Missing verified source.');
      excerpts.push(response.data.excerpt);
    }
    return excerpts;
  };
  const firstView = await page.request.get(
    api + '/projection?projectionVersion=' + scopedPins.version,
  );
  expect(firstView.status()).toBe(200);
  const initial = scopedWire.result(await firstView.json());
  if (initial.kind !== 'exact') throw new Error('Missing initial graph.');
  const open = async (result: Exact, label: RegExp, selectionId?: string) => {
    const action = fixture
      .actions(result.view)
      .find((a) => label.test(a.label) && (!selectionId || a.selection?.id === selectionId));
    if (!action) throw new Error('Missing destination ' + label);
    return exact(scopedWire.request(action.destination.request));
  };
  const backend = await open(initial, /^Open Backend operations$/);
  const implementation = await open(backend, /^Open Apply task operations implementation$/);
  if (implementation.view.kind !== 'graph') throw new Error('Missing implementation graph.');
  const patch = implementation.view.nodes.find((n) => n.label === 'PATCH');
  if (!patch) throw new Error('Missing PATCH handler.');
  expect(
    (
      await sources(
        implementation,
        { kind: 'node', id: patch.id },
        patch.identity === 'primary' ? patch.primaryId : patch.canonicalId,
      )
    ).join(' '),
  ).toContain('export async function PATCH');
  const body = await open(implementation, /^Open PATCH body$/);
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

  const entry = (result: Exact, name: string) => {
    if (result.view.kind !== 'graph') throw new Error('Missing graph.');
    const record = result.view.nodes.find(
      (n) => (n.identity === 'primary' ? n.primaryId : n.canonicalId) === taskboard(name),
    );
    if (!record) throw new Error('Missing record ' + name);
    return record;
  };
  const navigate = (result: Exact, name: string, action: RegExp) =>
    open(result, action, entry(result, name).id);
  const assignment = await navigate(body, 'handlerAssignment', /^Expand /);
  const waiting = await navigate(assignment, 'handlerAwait', /^Expand /);
  const service = await navigate(waiting, 'handlerCall', /^Follow /);
  const inventory = service.view.flowInventory?.incident;
  expect(inventory?.kind === 'inline' && inventory.ids.length).toBe(89);
  const loop = await navigate(service, 'loop', /^Open .* behavior$/);
  const iteration = await navigate(loop, 'loopBody', /^Expand /);
  if (iteration.view.kind !== 'graph') throw new Error('Missing loop.');
  expect(
    iteration.view.edges.some(
      (edge) => edge.kind === 'control-flow' && edge.qualifier.transitionKind === 'continue',
    ),
  ).toBe(true);
  const cases = await navigate(iteration, 'switchId', /^Open .* behavior$/);
  expect(entry(cases, 'join')).toBeDefined();
  const persist = await navigate(service, 'persist', /^Open .* behavior$/);
  const guarded = await navigate(persist, 'guarded', /^Expand /);
  const saving = await navigate(guarded, 'saveAwait', /^Expand /);
  expect(
    (
      await sources(
        saving,
        { kind: 'node', id: entry(saving, 'saveCall').id },
        taskboard('saveCall'),
      )
    ).join(' '),
  ).toContain('this.repository.saveAll');
  for (const [lens, displayedReceiver] of [
    ['structure', 'Items API'],
    ['capabilities', 'POST /api/items/{itemId}'],
  ] as const) {
    await test.step(`verifies the exact receiving operation in the ${lens} view`, async () => {
      const result = await exact({
        ...scopedRequest,
        mode: 'architecture',
        scope: {
          ...scopedRequest.scope,
          anchor: { kind: 'record', recordId: requestApplicationId },
          lens,
        },
      });
      const scene = result.view;
      if (scene.kind !== 'graph') throw new Error('Expected the checked request graph.');
      const edge = scene.edges.find(
        (candidate) => candidate.kind === 'relation' && candidate.family === 'request',
      );
      if (edge?.kind !== 'relation') throw new Error('Missing witnessed browser request.');
      expect(scene.nodes.find(({ id }) => id === edge.targetNodeId)?.label).toBe(displayedReceiver);

      const contribution = edge.contributions[0];
      if (!contribution) throw new Error('Missing witnessed receiver.');
      const selection = { kind: 'edge', id: edge.id } as const;
      const sender = await sources(result, selection, contribution.sourceId);
      expect(sender.join(' ')).toContain('/api/items/');
      expect(sender.join(' ')).toContain('method: "POST"');
      expect(await sources(result, selection, contribution.targetId)).toContain('POST');
      const receiver = fixture
        .actions(scene)
        .find((a) => a.selection?.id === edge.id && a.label === 'Open receiving operation');
      expect(receiver).toBeDefined();
      if (receiver?.inspectRecordId) {
        expect(receiver.inspectRecordId).toBe(contribution.targetId);
        const destination = await exact(scopedWire.request(receiver.destination.request));
        expect(
          destination.view.kind === 'graph' &&
            destination.view.nodes.some((n) => n.label === 'POST /api/items/{itemId}'),
        ).toBe(true);
      } else expect(receiver?.targetSelection?.id).toBe(edge.targetNodeId);
    });
  }
  await test.step('opens the source of a grouped call beyond the graph preview', async () => {
    const result = await exact({
      ...scopedRequest,
      mode: 'architecture',
      scope: {
        ...scopedRequest.scope,
        anchor: { kind: 'record', recordId: groupedCallsModuleId },
      },
    });
    const scene = result.view;
    if (scene.kind !== 'graph') throw new Error('Expected the grouped call graph.');
    const edge = scene.edges.find(
      (candidate) => candidate.kind === 'relation' && candidate.derivation === 'aggregated',
    );
    if (edge?.kind !== 'relation') throw new Error('Missing grouped call relationship.');
    expect(edge.contributions).toHaveLength(8);

    const selection = { kind: 'edge', id: edge.id } as const;
    for (const offset of [0, 6, 12]) {
      const group = await scopedInspect({
        schemaVersion: result.schemaVersion,
        snapshotId,
        sceneId: scene.sceneId,
        resultHandle: result.resultHandle,
        selection,
        section: 'contributions',
        page: { offset, limit: 6 },
      });
      if (group.section !== 'contributions') throw new Error('Missing contributions.');
      expect(group.page.totalKnown).toBe(20);
      expect(group.page.entries).toHaveLength(6);
      if (offset !== 12) continue;
      const selected = group.page.entries[0];
      if (!selected) throw new Error('Missing contribution.');
      expect(edge.contributions.map((c) => c.sourceId)).not.toContain(
        selected.contribution.sourceId,
      );
      const excerpts = await sources(
        result,
        selection,
        selected.contribution.sourceId,
        selected.id,
      );
      expect(excerpts[0]).toMatch(/^target\(\d+\)$/);
      expect(groupedCallsFixture.source).toContain(excerpts[0] + ';');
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
  for (const [side, expectedSnapshot, sourceModule, excerpt] of [
    ['baseline', pair.baseline, moduleId, 'return 100'],
    ['target', pair.target, updated.moduleId, 'return 200'],
  ] as const) {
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
  const anonymous = await browser.newContext({ baseURL: new URL(page.url()).origin });
  try {
    const guest = await anonymous.newPage();
    await guest.goto('/');

    await expect(guest.getByRole('button', { name: 'Sign in with GitHub' })).toBeEnabled();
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

    await expect(guest.getByText(browserWorkspace.repository)).toHaveCount(0);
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

    await expect(guest.getByRole('button', { name: 'Sign in with GitHub' })).toBeEnabled();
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
  expect((await page.request.get(overviewPath)).status()).toBe(404);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Workspace unavailable' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Inspect / })).toHaveCount(0);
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
