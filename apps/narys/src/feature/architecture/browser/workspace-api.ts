import type { OverviewPage } from '@narys/projection/overview-model';
import type { OverviewRequest } from '@narys/ui/components/architecture-overview';
import type { SetupSelection, SetupSource } from '@narys/ui/components/repository-setup';
import { RepositoryChoiceSchema } from '@narys/shared/architecture/repository-selection-contract';
import { z } from 'zod';

const choices = z.strictObject({ repositories: z.array(RepositoryChoiceSchema) });
const branches = z.strictObject({ branches: z.array(z.string().min(1).max(255)) });
const accepted = z.strictObject({
  kind: z.enum(['queued', 'already-configured']),
  revision: z.string().optional(),
});
const location = z.object({
  id: z.string(),
  path: z.string(),
  startLine: z.int(),
  endLine: z.int(),
});
const scope = z.object({
  kind: z.enum([
    'overview',
    'modules',
    'structure',
    'references',
    'dependencies',
    'capabilities',
    'implementations',
    'participants',
  ]),
  anchorId: z.string().optional(),
});
const entry = z.object({
  node: z.object({
    id: z.string(),
    identity: z.literal('primary'),
    label: z.string(),
    recordKind: z.string(),
    kind: z.string(),
    variant: z.string(),
  }),
  recordId: z.string(),
  interpreted: z.boolean(),
  destinations: z.array(scope),
  locations: z.array(location),
  gapReasons: z.array(z.string()),
  gapIds: z.array(z.string()),
  referenceSupportIds: z.array(z.string()),
});
// The engine validates canonical nodes. Check the browser-facing fields and page membership here.
const envelope = z.object({
  snapshotId: z.string().regex(/^urn:narys:sir:snapshot:[a-f0-9]{64}$/),
  scope,
  scopeId: z.string(),
  pageId: z.string(),
  context: z.strictObject({ kind: z.literal('contextless') }),
  repository: z.string(),
  revision: z.string(),
  anchor: entry.optional(),
  entries: z.array(entry),
  limitations: z.array(z.string()),
  nextCursor: z.string().optional(),
  relationshipSources: z.record(z.string(), z.array(location)),
  edges: z.array(
    z.object({
      id: z.string(),
      kind: z.literal('relation'),
      family: z.string(),
      sourceNodeId: z.string(),
      targetNodeId: z.string(),
      contributions: z.array(z.object({ witness: z.object({ kind: z.string() }) })),
    }),
  ),
  unresolvedReferences: z.array(
    z.object({ id: z.string(), specifier: z.string(), locations: z.array(location) }),
  ),
});
const overview = z.custom<OverviewPage>((input) => {
  const result = envelope.safeParse(input);
  if (!result.success) return false;
  const { entries, anchor, edges } = result.data;
  const nodes = new Set(entries.map((e) => e.node.id));
  if (anchor) nodes.add(anchor.node.id);
  return edges.every((edge) => nodes.has(edge.sourceNodeId) && nodes.has(edge.targetNodeId));
});

export class WorkspaceApi implements SetupSource {
  readonly #base: string;
  public constructor(workspaceId: string) {
    this.#base = '/api/workspaces/' + encodeURIComponent(workspaceId);
  }
  public async repositories(signal: AbortSignal) {
    return choices.parse(await this.#get('/setup/choices', signal)).repositories;
  }
  public async branches(repositoryId: string, signal: AbortSignal) {
    return branches.parse(
      await this.#get('/setup/choices?' + new URLSearchParams({ repositoryId }).toString(), signal),
    ).branches;
  }
  public async submit(selection: SetupSelection): Promise<string | undefined> {
    const response = await fetch(this.#base + '/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(selection),
      redirect: 'error',
    });
    if (!response.ok) throw Error('Workspace unavailable');
    return accepted.parse(await response.json()).revision;
  }
  public async open(signal: AbortSignal): Promise<OverviewPage | 'pending' | 'failed'> {
    const response = await fetch(this.#base + '/overview?scope=overview', {
      cache: 'no-store',
      signal,
      redirect: 'error',
    });
    if (response.status === 202) return 'pending';
    if (response.status === 409) return 'failed';
    if (!response.ok) throw Error('Workspace unavailable');
    return overview.parse(await response.json());
  }
  public async read(request: OverviewRequest, signal: AbortSignal): Promise<OverviewPage> {
    const { scope, snapshotId, cursor } = request;
    if (!snapshotId) throw Error('Missing snapshot');
    const params = new URLSearchParams({ scope: scope.kind, snapshotId });
    if ('anchorId' in scope) params.set('anchorId', scope.anchorId);
    if (cursor) params.set('cursor', cursor);
    return overview.parse(await this.#get('/overview?' + params.toString(), signal));
  }
  async #get(path: string, signal: AbortSignal): Promise<unknown> {
    const response = await fetch(this.#base + path, {
      cache: 'no-store',
      signal,
      redirect: 'error',
    });
    if (response.status !== 200) throw Error('Workspace unavailable');
    return response.json();
  }
}
