import { WorkspaceBrowser } from './workspace-browser';
import { WorkspaceProjectionProvider } from '../../../storybook/fixtures/projection/workspace-provider';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import {
  scopedProjectionVersion,
  type ScopedProjectionRequest,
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

  await WorkspaceBrowser.setup(page);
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

  const wire = new ScopedProjectionWire();
  const read = async (request: ScopedProjectionRequest) => {
    const response = await page.request.post(api, { data: request });
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('private, no-store');
    return wire.result(await response.json());
  };
  const index = await read(indexRequest);
  if (index.kind !== 'exact' || index.view.kind !== 'member-list')
    throw new Error('Missing workspace index.');
  const actions = new WorkspaceProjectionProvider(browserWorkspace.id).actions(index.view);
  const open = (path: string) => {
    const action = actions.find((a) => a.label === 'Open ' + path + ' structure');
    if (!action) throw new Error('Missing module ' + path);
    return wire.request(action.destination.request);
  };
  const request = open(structureLimitFixture.path);
  const prefixFor = async (input: ScopedProjectionRequest) => {
    const result = await read(input);
    if (result.kind !== 'limited') throw new Error('Expected limited prefix.');
    expect(result.extent).toBe('unmeasured');
    expect(result).not.toHaveProperty('totalKnown');
    expect(result.request.scope).toEqual(request.scope);
    return result;
  };
  let prefix = await prefixFor(request);
  expect(prefix.entries).toHaveLength(pageSize);
  const seen = new Set(prefix.entries.map(({ recordId }) => recordId));
  const pages = Math.ceil(structureLimitFixture.memberCount / pageSize);
  for (let i = 1; i < pages; i++) {
    if (!prefix.continuation) throw new Error('Missing authorized prefix.');
    const current = await prefixFor({ ...request, continuation: prefix.continuation });
    expect(current.scopeId).toBe(prefix.scopeId);
    expect(current.resultId).not.toBe(prefix.resultId);
    for (const { recordId } of current.entries) {
      expect(seen.has(recordId)).toBe(false);
      seen.add(recordId);
    }
    prefix = current;
  }
  expect(seen.size).toBe(structureLimitFixture.memberCount);
  expect(prefix.continuation).toBeUndefined();
  const smaller = await read(open(browserWorkspace.path));
  expect(smaller.kind).toBe('exact');
});
