import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium, expect, type Locator, type Page, type Response } from '@playwright/test';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import type {
  ScopedInspectorRequest,
  ScopedExactScene,
  ScopedProjectionRequest,
  ScopedProjectionResult,
} from '@narys/projection/scoped-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import type { RetainedSourceEvidence } from '@narys/semantic-model/domain/retained-source-evidence';
import type { SirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresQuery } from '@narys/shared/architecture/infrastructure/adapters/postgres/postgres-query';
import type { TrackedRepositoryEntry } from '@narys/shared/architecture/domain/repository-analysis';
import { LocalExtractionArtifacts } from '@narys/shared/architecture/infrastructure/analysis/local-extraction-artifacts';
import { PostgresIntegrationDiscoveryStore } from '@narys/shared/architecture/infrastructure/stores/integration-discovery-postgres';
import { PostgresSirStore } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-store';
import { sql } from 'drizzle-orm';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import type { RevisionComparisonInput } from '../../../worker/src/feature/semantic-model/domain/revision-comparison';
import { PostgresSirJobs } from '../../../worker/src/feature/semantic-model/infrastructure/persistence/postgres-sir-jobs';
import { StarterSettings } from '../fixtures/starter-settings';
import { CanonicalPublicationFixture } from '../support/canonical-publication-fixture';
import { PostgresTestDatabase } from '../support/postgres-test-database';
import { WorkspaceAuthFixture } from './workspace-auth';
import { browserWorkspace } from './workspace-data';

/** Source-backed inputs retained from the pinned offline admission run. */
interface ReplaySide {
  readonly snapshot: SirSnapshot;
  readonly declarations: RevisionComparisonInput;
  readonly entries: readonly TrackedRepositoryEntry[];
  readonly retained: RetainedSourceEvidence;
  readonly callableId: string;
}

/** The independently selected Marked method and its admitted target-side call witness. */
interface MethodJourney {
  readonly ownerName: string;
  readonly invocationName: string;
  readonly callId: string;
  readonly declarationId: string;
  readonly bindingId: string;
}

/** The checked branch interval and the module selected in the workspace. */
interface ReplayPair {
  readonly repository: string;
  readonly path: string;
  readonly committedAt: string;
  readonly before: ReplaySide;
  readonly after: ReplaySide;
  readonly methodJourney?: MethodJourney;
}

/** Graph and primary record occurrence issued by the protected endpoint. */
type Graph = Extract<ScopedExactScene, { kind: 'graph' }>;
type PrimaryNode = Extract<Graph['nodes'][number], { identity: 'primary' }>;
type ComparisonSide = 'baseline' | 'target';

/** Identifies one side of the immutable comparison displayed in the browser. */
interface ComparisonPosition {
  readonly pairId: string;
  readonly side: ComparisonSide;
}

/** The exact anchor and lens a rendered navigation control should open. */
interface GraphDestination {
  readonly lens: 'structure' | 'body' | 'referenced-target';
  readonly anchorId: string;
  readonly action: string;
}

const wire = new ScopedProjectionWire();
const workspaceId = browserWorkspace.id;
const api = '/api/workspaces/' + workspaceId;
const origin = new URL('http://127.0.0.1:4368');

/** Exercises the packaged workspace using public snapshots and a local GitHub transport double. */
export class PublicRepositoryBrowserReplay {
  static async run(pair: ReplayPair) {
    const before = this.revision(pair.before, pair.repository);
    const after = this.revision(pair.after, pair.repository);
    await this.requirePort();
    const fixture = await PostgresTestDatabase.create();
    const directory = mkdtempSync(join(tmpdir(), 'narys-public-browser-'));
    let control: Awaited<ReturnType<typeof this.signInControl>> | undefined;
    try {
      control = await this.signInControl(fixture.connectionString);
      const artifactsDirectory = join(directory, 'repository-artifacts');
      const repositoryInput = new URLSearchParams({
        repository: pair.repository,
        path: pair.path,
        before,
        after,
      }).toString();
      const app = spawn(
        process.execPath,
        [
          '--import',
          'tsx',
          '--import',
          './tests/browser/workspace-boundary.ts',
          fileURLToPath(import.meta.resolve('next/dist/bin/next')),
          'start',
          '--hostname',
          origin.hostname,
          '--port',
          origin.port,
        ],
        {
          env: {
            PATH: process.env.PATH,
            NODE_ENV: 'production',
            ...StarterSettings.create(await fixture.scopedReaderConnection(), origin.origin),
            NARYS_SCOPED_STRUCTURE_READS: 'pilot',
            NARYS_REPOSITORY_ARTIFACTS_DIR: artifactsDirectory,
            NARYS_WORKSPACE_ID: workspaceId,
            NARYS_REPOSITORY_ID: pair.repository,
            NARYS_REPOSITORY_BRANCH: 'main',
            NARYS_BOOTSTRAP_GITHUB_IDS: '401',
            NARYS_TEST_FIXTURE_DIRECTORY: directory,
            NARYS_TEST_PUBLIC_REPLAY: repositoryInput,
          },
          stdio: ['ignore', 'ignore', 'inherit'],
        },
      );
      const exited = once(app, 'exit');
      try {
        await this.ready(app);
        const browser = await chromium.launch();
        let page: Page | undefined;
        try {
          page = await browser.newPage({
            baseURL: origin.origin,
            viewport: { width: 1440, height: 900 },
          });
          await this.signIn(page, control.url, 'maintainer');
          await page.goto(origin.origin);
          await page.getByRole('button', { name: 'Analyze repository' }).click();
          await expect(page.getByText('Waiting for the first admitted snapshot.')).toBeVisible();
          rmSync(join(directory, 'upstream-source-requested'), { force: true });
          const pairId = await this.publish(fixture, artifactsDirectory, pair, before, after);
          await page.reload();
          await expect(
            page.getByRole('heading', { name: pair.repository, exact: true }),
          ).toBeVisible();
          await page.getByText('Latest comparison', { exact: true }).click();
          const changes = page.getByRole('region', { name: 'Architecture changes' });
          await expect(changes).toContainText('Branch landing');
          const method = pair.methodJourney;
          if (method !== undefined) {
            await expect(
              changes
                .getByRole('list', { name: 'Element changes' })
                .getByText(`${method.invocationName} · Undetermined · Coverage is incomplete`, {
                  exact: true,
                }),
            ).toBeVisible();
          }
          const { evidence: baseline } = await this.inspectSide(
            page,
            pair,
            { pairId, side: 'baseline' },
            pair.before,
          );
          const { evidence: target, sourceRequest } = await this.inspectSide(
            page,
            pair,
            { pairId, side: 'target' },
            pair.after,
          );
          assert.notEqual(baseline.excerptSha256, target.excerptSha256);

          const activeRead = this.projection(page);
          await page.getByRole('button', { name: 'Active map', exact: true }).click();
          const active = await this.exact(await activeRead, 'Return to the active map');
          assert.equal(
            active.view.request.scope.snapshotId,
            pair.after.snapshot.serialize().snapshotId,
          );
          const viewer = await browser.newPage({ baseURL: origin.origin });
          await this.signIn(viewer, control.url, 'viewer');
          const comparison = `${api}/comparison?format=architecture&pairId=${encodeURIComponent(pairId)}`;
          const viewerPair = await viewer.request.get(comparison);
          assert.equal(viewerPair.status(), 200);
          if (method !== undefined) {
            expect(await viewerPair.json()).toMatchObject({
              pairId,
              baseline: pair.before.snapshot.serialize().snapshotId,
              target: pair.after.snapshot.serialize().snapshotId,
              outcome: 'compared',
              subjectChanges: expect.arrayContaining([
                expect.objectContaining({
                  kind: 'undetermined',
                  reason: 'insufficient-coverage',
                  after: expect.objectContaining({ id: method.declarationId }),
                }),
              ]),
            });
          }
          const viewerSource = await this.source(viewer, pairId, 'target', sourceRequest);
          assert.equal(viewerSource.status(), 200);
          const viewerEvidence = wire.inspectionResponse(await viewerSource.json());
          assert.ok(
            viewerEvidence.section === 'source' && viewerEvidence.data.status === 'verified',
          );
          assert.equal(CanonicalIdentity.sha256(viewerEvidence.data.excerpt), target.excerptSha256);
          await control.auth.changeViewerAccess('none');
          const deniedPair = await viewer.request.get(comparison);
          const deniedSource = await this.source(viewer, pairId, 'target', sourceRequest);
          assert.equal(deniedPair.status(), 404);
          assert.equal(deniedSource.status(), 404);
          assert.equal(deniedSource.headers()['cache-control'], 'private, no-store');
          assert.deepEqual(await deniedSource.json(), { error: 'unavailable' });
          assert.equal(existsSync(join(directory, 'upstream-source-requested')), false);
          return {
            transport: 'local-github-fixture',
            activation: 'retained-then-selected-in-fixture',
            pairId,
            baseline,
            target,
            ...(method === undefined
              ? {}
              : {
                  methodComparison: {
                    declaration: method.declarationId,
                    reason: 'insufficient-coverage',
                  },
                }),
            activeSnapshot: active.view.request.scope.snapshotId,
            viewerRevocation: {
              pair: [viewerPair.status(), deniedPair.status()],
              source: [viewerSource.status(), deniedSource.status()],
            },
            upstreamSourceRequests: 0,
          };
        } catch (error) {
          const rendered = await page
            ?.locator('body')
            .ariaSnapshot({ timeout: 2000 })
            .catch(() => '');
          if (rendered) process.stderr.write(`${rendered.slice(0, 10000)}\n`);
          throw error;
        } finally {
          await browser.close();
        }
      } finally {
        if (app.exitCode === null && app.signalCode === null) app.kill('SIGTERM');
        await exited;
      }
    } finally {
      control?.server.close();
      try {
        await fixture.close();
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    }
  }

  private static async requirePort(): Promise<void> {
    const probe = createServer();
    probe.listen(Number(origin.port), origin.hostname);
    await once(probe, 'listening');
    await new Promise<void>((resolve, reject) => {
      probe.close((error) => (error === undefined ? resolve() : reject(error)));
    });
  }

  private static revision(side: ReplaySide, repository: string): string {
    const revision = side.snapshot.record(side.snapshot.serialize().sourceRevisionId);
    if (
      revision?.kind !== RecordKinds.SourceRevision ||
      revision.repositoryIdentifier !== repository
    )
      throw new Error('Public replay side does not match the workspace repository.');
    return revision.revisionIdentifier;
  }

  private static async signInControl(databaseUrl: string) {
    const auth = new WorkspaceAuthFixture({ origin, databaseUrl });
    const server = createServer((request, response) => {
      const identity = /^\/sign-in\/(maintainer|viewer)$/.exec(request.url ?? '')?.[1];
      const address = server.address();
      if (
        identity === undefined ||
        request.method !== 'POST' ||
        address === null ||
        typeof address === 'string' ||
        request.headers.origin !== `http://127.0.0.1:${address.port}`
      ) {
        response.writeHead(404).end();
        return;
      }
      void auth.signIn(identity, response).catch((error: unknown) => {
        process.stderr.write(`${String(error)}\n`);
        response.writeHead(500).end();
      });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    return { server, auth, url: `http://127.0.0.1:${address.port}` };
  }

  private static async signIn(page: Page, control: string, identity: 'maintainer' | 'viewer') {
    const response = await page.request.post(control + '/sign-in/' + identity, {
      headers: { Origin: control },
      maxRedirects: 0,
    });
    assert.equal(response.status(), 303);
  }

  private static async ready(app: ReturnType<typeof spawn>) {
    for (let attempt = 0; attempt < 60 && app.exitCode === null; attempt++) {
      try {
        const ready = await fetch(origin.origin + '/api/auth/ok', {
          signal: AbortSignal.timeout(1000),
        });
        if (ready.ok) return;
      } catch {
        // The packaged server can refuse connections while starting.
      }
      await delay(500);
    }
    throw new Error('The packaged public replay server did not start.');
  }

  private static async publish(
    fixture: PostgresTestDatabase,
    artifactsDirectory: string,
    pair: ReplayPair,
    before: string,
    after: string,
  ) {
    const writer = PostgresDatabase.open(await fixture.scopedWriterConnection());
    try {
      const artifacts = new LocalExtractionArtifacts(artifactsDirectory);
      const store = new PostgresSirStore(writer.db, new SirSnapshotSchema());
      const jobs = new PostgresSirJobs(writer.db, store);
      const target = { id: workspaceId, repository: pair.repository, revision: before };
      for (const [revision, side] of [
        [before, pair.before],
        [after, pair.after],
      ] as const) {
        if (revision === after) {
          const discovery = new PostgresIntegrationDiscoveryStore(writer.db);
          const lease = await discovery.claimScan(workspaceId, Date.now());
          assert.ok(lease, 'Expected a lease for the pinned interval.');
          assert.equal(
            await discovery.finishScan(
              lease,
              {
                frontier: after,
                integrations: [
                  {
                    revisions: { before, after },
                    attribution: {
                      kind: 'branch',
                      reason: 'Locally verified pinned Git ancestry.',
                    },
                    branch: 'main',
                    records: [],
                    committedAt: pair.committedAt,
                  },
                ],
              },
              Date.now(),
            ),
            true,
          );
        }
        await jobs.synchronize(target, Date.now());
        const job = await jobs.claim(workspaceId, Date.now());
        assert.ok(job && job.revision === revision);
        const binding = { workspaceId, repositoryId: pair.repository, commit: revision };
        const inventory = await artifacts.write(
          Buffer.from(
            JSON.stringify({
              ...binding,
              pathEncoding: 1,
              runId: `${workspaceId}/${revision}`,
              entries: side.entries,
            }),
          ),
        );
        await artifacts.pinInventory(binding, inventory);
        const { extraction, evidence } = CanonicalPublicationFixture.admitted(
          job,
          side.snapshot,
          inventory,
          side.entries.length,
        );
        await jobs.publish(
          job,
          side.snapshot,
          side.declarations,
          Date.now(),
          extraction,
          evidence,
          side.retained,
        );
        assert.equal(extraction.status().phase, 'retained');
        const desired = await store.desired(workspaceId);
        assert.ok(desired && desired.origin.revision === revision);
        // The fixture selects each admitted structural seal to exercise the read journey.
        await store.activate(desired, side.snapshot.serialize().snapshotId);
        process.stderr.write(`Activated the local structural replay seal for ${revision}.\n`);
      }
      assert.equal(await jobs.compareNext(workspaceId), true);
      const comparison = await PostgresQuery.first<{ pairId: string }>(
        writer.db,
        sql`SELECT pair_id AS "pairId" FROM sir_architecture_pair WHERE workspace_id = ${workspaceId}`,
      );
      assert.ok(comparison);
      return comparison.pairId;
    } finally {
      await writer.close();
    }
  }

  private static projection(
    page: Page,
    position?: ComparisonPosition,
    matches?: (input: ScopedProjectionRequest) => boolean,
  ) {
    return page.waitForResponse((response) => {
      const url = new URL(response.url());
      if (
        url.pathname !== api + '/projection' ||
        url.searchParams.get('pairId') !== (position?.pairId ?? null) ||
        url.searchParams.get('side') !== (position?.side ?? null)
      )
        return false;
      const request = response.request();
      return matches === undefined
        ? request.method() === 'GET'
        : request.method() === 'POST' && matches(wire.request(request.postDataJSON()));
    });
  }

  private static source(
    page: Page,
    pairId: string,
    side: ComparisonSide,
    data: ScopedInspectorRequest,
  ) {
    return page.request.post(api + '/inspector', { params: { pairId, side }, data });
  }

  private static async exact(
    response: Response,
    action: string,
  ): Promise<Extract<ScopedProjectionResult, { kind: 'exact' }>> {
    assert.equal(response.status(), 200, action);
    const result = wire.result(await response.json());
    if (result.kind !== 'exact') throw new Error(`${action} returned ${result.kind}.`);
    return result;
  }

  private static graph(scene: ScopedExactScene, action: string): Graph {
    if (scene.kind !== 'graph') throw new Error(`${action} returned ${scene.kind}.`);
    return scene;
  }

  private static async outline(page: Page): Promise<Locator> {
    const show = page.getByRole('button', { name: 'Map outline', exact: true });
    if (await show.isVisible()) await show.click();
    const outline = page.getByRole('region', { name: 'Map outline' });
    await expect(outline).toBeVisible();
    return outline;
  }

  private static graphRead(
    page: Page,
    position: ComparisonPosition,
    destination: GraphDestination,
    matches: (request: ScopedProjectionRequest) => boolean = () => true,
  ) {
    return this.projection(
      page,
      position,
      (request) =>
        request.scope.lens === destination.lens &&
        request.scope.anchor.kind === 'record' &&
        request.scope.anchor.recordId === destination.anchorId &&
        matches(request),
    );
  }

  private static async outlineRow(page: Page, node: PrimaryNode): Promise<Locator> {
    const outline = await this.outline(page);
    return outline.locator('li').filter({
      has: page.locator(`button[data-selection-id="${node.id}"]`),
    });
  }

  private static async navigate(
    page: Page,
    position: ComparisonPosition,
    node: PrimaryNode,
    destination: GraphDestination,
  ): Promise<Graph> {
    const row = await this.outlineRow(page, node);
    const pending = this.graphRead(page, position, destination);
    await row.getByRole('button', { name: destination.action, exact: true }).click();
    const result = await this.exact(await pending, destination.action);
    return this.graph(result.view, destination.action);
  }

  private static expandableAncestors(snapshot: SirSnapshot, callId: string): readonly string[] {
    let child = snapshot.record(CanonicalIdentity.decodeRecordId(callId));
    assert.ok(child, 'Expected the admitted call site.');
    const ancestors: string[] = [];
    while ('placement' in child && child.placement?.kind === 'child') {
      const parent = snapshot.record(child.placement.parentId);
      assert.ok(parent && 'placement' in parent && parent.placement);
      if (parent.placement.kind === 'root') break;
      assert.ok(!ancestors.includes(parent.id), 'The admitted placement path contains a cycle.');
      ancestors.unshift(parent.id);
      child = parent;
    }
    return ancestors;
  }

  private static async revealCall(
    page: Page,
    position: ComparisonPosition,
    destination: GraphDestination,
    initial: Graph,
    ancestors: readonly string[],
  ): Promise<Graph> {
    let graph = initial;
    for (const id of ancestors) {
      const placement = graph.nodes.find(
        (node) => node.identity === 'primary' && node.primaryId === id,
      );
      assert.ok(placement?.identity === 'primary' && placement.mode === 'collapsed');
      const row = await this.outlineRow(page, placement);
      const action = `Expand ${placement.label}`;
      const pending = this.graphRead(page, position, destination, ({ expandedNodeIds }) =>
        expandedNodeIds.includes(placement.id),
      );
      await row.getByRole('button', { name: action, exact: true }).click();
      graph = this.graph((await this.exact(await pending, action)).view, action);
      assert.equal(graph.scopeId, initial.scopeId);
      assert.deepEqual(graph.request.scope, initial.request.scope);
    }
    return graph;
  }

  private static async inspectMethod(
    page: Page,
    position: ComparisonPosition,
    expected: ReplaySide,
    classNode: PrimaryNode,
    methodNode: PrimaryNode,
    witness: MethodJourney,
  ) {
    const destination = {
      lens: 'body',
      anchorId: methodNode.primaryId,
      action: `Open ${methodNode.label} body`,
    } as const;
    const initial = await this.navigate(page, position, methodNode, destination);
    await expect(page.getByRole('heading', { name: methodNode.label, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Partial analysis', exact: true })).toBeVisible();
    assert.equal(initial.request.scope.snapshotId, expected.snapshot.serialize().snapshotId);
    const ancestors =
      position.side === 'baseline'
        ? []
        : this.expandableAncestors(expected.snapshot, witness.callId);
    if (position.side === 'target') {
      assert.ok(ancestors.length > 0, 'Expected a call inside a collapsed region.');
      assert.ok(
        !initial.nodes.some(
          (node) => node.identity === 'primary' && node.primaryId === witness.callId,
        ),
        'The call was exposed before the user expanded its containing regions.',
      );
    }
    const body = await this.revealCall(page, position, destination, initial, ancestors);
    const matches = body.nodes.filter((node): node is PrimaryNode => {
      if (node.identity !== 'primary' || node.recordKind !== RecordKinds.CallSite) return false;
      const call = expected.snapshot.record(CanonicalIdentity.decodeRecordId(node.primaryId));
      if (call?.kind !== RecordKinds.CallSite) return false;
      const target = expected.snapshot.record(call.targetReferenceId);
      return (
        target !== undefined &&
        'writtenReferenceText' in target &&
        target.writtenReferenceText === witness.invocationName
      );
    });
    const method = {
      owner: classNode.primaryId,
      initialBodyScene: initial.sceneId,
      bodyScene: body.sceneId,
      expandedAncestors: ancestors,
    };
    if (position.side === 'baseline') {
      assert.equal(matches.length, 0, 'Unexpected invocation in the baseline method graph.');
      return { ...method, matchingCallCount: matches.length };
    }

    assert.equal(matches.length, 1, 'Expected one invocation in the target method graph.');
    const [call] = matches;
    assert.ok(call && call.primaryId === witness.callId);
    const followed = await this.navigate(page, position, call, {
      lens: 'referenced-target',
      anchorId: witness.declarationId,
      action: `Follow ${call.label}`,
    });
    await expect(page.getByRole('heading', { name: call.label, exact: true })).toBeVisible();
    assert.equal(followed.request.scope.snapshotId, body.request.scope.snapshotId);
    const step = followed.request.scope.route.at(-1);
    assert.ok(step && step.kind === 'referenced-target');
    assert.equal(step.fromId, witness.callId);
    assert.equal(step.toId, witness.declarationId);
    assert.ok(step.supportIds.includes(witness.bindingId));

    const returned = this.graphRead(page, position, destination, ({ expandedNodeIds }) =>
      body.request.expandedNodeIds.every((id) => expandedNodeIds.includes(id)),
    );
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    const restored = await this.exact(await returned, 'Return to the renderer method body');
    assert.equal(restored.view.sceneId, body.sceneId);
    await expect(page.getByRole('heading', { name: methodNode.label, exact: true })).toBeVisible();
    return {
      ...method,
      matchingCallCount: matches.length,
      call: witness.callId,
      target: witness.declarationId,
      binding: witness.bindingId,
      followedScene: followed.sceneId,
      restoredScene: restored.view.sceneId,
    };
  }

  private static async inspectSide(
    page: Page,
    pair: ReplayPair,
    position: ComparisonPosition,
    expected: ReplaySide,
  ) {
    const { pairId, side } = position;
    const label = side === 'baseline' ? 'Before' : 'After';
    const sideRead = this.projection(page, position);
    const selector = page.getByRole('button', { name: label, exact: true });
    await selector.click();
    let index = await this.exact(await sideRead, `Open the ${side} workspace index`);
    const snapshotId = expected.snapshot.serialize().snapshotId;
    await expect(selector).toHaveAttribute('aria-pressed', 'true');
    const members = page.getByRole('region', { name: 'Scope members' });
    const openModule = members.getByRole('button', {
      name: `Open ${pair.path} structure`,
      exact: true,
    });
    let moduleId: string | undefined;
    for (let pageNumber = 1; ; pageNumber++) {
      assert.equal(index.view.request.scope.snapshotId, snapshotId);
      if (index.view.kind !== 'member-list')
        throw new Error('Expected the pinned workspace index.');
      moduleId = index.view.page.entries.find(({ label }) => label === pair.path)?.recordId;
      if (moduleId !== undefined) break;
      const continuation = index.continuation;
      assert.ok(continuation && pageNumber < 10, `Workspace index did not contain ${pair.path}.`);
      const pageRead = this.projection(
        page,
        position,
        (request) => request.continuation === continuation,
      );
      await members.getByRole('button', { name: 'Next page', exact: true }).click();
      index = await this.exact(await pageRead, `Continue the ${side} workspace index`);
    }
    const moduleRead = this.projection(
      page,
      position,
      ({ scope }) =>
        scope.lens === 'structure' &&
        scope.anchor.kind === 'record' &&
        scope.anchor.recordId === moduleId,
    );
    await openModule.click();
    const moduleScene = await this.exact(await moduleRead, `Open ${pair.path} on the ${side} side`);
    let graph = this.graph(moduleScene.view, `Open ${pair.path}`);
    assert.equal(graph.request.scope.snapshotId, snapshotId);
    const method = pair.methodJourney;
    let methodContext: { readonly owner: PrimaryNode; readonly witness: MethodJourney } | undefined;
    if (method !== undefined) {
      await expect(page.getByRole('heading', { name: pair.path, exact: true })).toBeVisible();
      const owner = graph.nodes.find(
        (node): node is PrimaryNode =>
          node.identity === 'primary' &&
          node.recordKind === RecordKinds.ClassDeclaration &&
          node.label === method.ownerName,
      );
      assert.ok(owner, `Expected ${method.ownerName} in the pinned module graph.`);
      methodContext = { owner, witness: method };
      graph = await this.navigate(page, position, owner, {
        lens: 'structure',
        anchorId: owner.primaryId,
        action: `Open ${owner.label} structure`,
      });
      await expect(page.getByRole('heading', { name: owner.label, exact: true })).toBeVisible();
      assert.equal(graph.request.scope.snapshotId, snapshotId);
    }
    const callable = graph.nodes.find(
      (node) => node.identity === 'primary' && node.primaryId === expected.callableId,
    );
    assert.ok(callable?.identity === 'primary', 'The pinned callable is missing from its scope.');
    const outline = await this.outline(page);
    await outline.locator(`[data-selection-id="${callable.id}"]`).click();
    const inspector = page.getByRole('complementary', { name: 'Inspector' });
    await inspector.getByRole('tab', { name: 'Source' }).click();
    const sourceRead = page.waitForResponse((response) => {
      const request = response.request();
      const url = new URL(response.url());
      if (
        url.pathname !== api + '/inspector' ||
        url.searchParams.get('pairId') !== pairId ||
        url.searchParams.get('side') !== side ||
        request.method() !== 'POST'
      )
        return false;
      const body: unknown = request.postDataJSON();
      return (
        typeof body === 'object' && body !== null && 'section' in body && body.section === 'source'
      );
    });
    await inspector
      .getByRole('button', { name: new RegExp(pair.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })
      .first()
      .click();
    const source = await sourceRead;
    assert.equal(source.status(), 200);
    assert.equal(source.headers()['cache-control'], 'private, no-store');
    const evidence = wire.inspectionResponse(await source.json());
    if (evidence.section !== 'source' || evidence.data.status !== 'verified')
      throw new Error('Expected verified source from the selected side.');
    const sourceRequest = wire.inspectorRequest(source.request().postDataJSON());
    assert.equal(sourceRequest.section, 'source');
    const spanId = CanonicalIdentity.decodeRecordId(sourceRequest.evidenceId);
    const excerptSha256 = CanonicalIdentity.sha256(evidence.data.excerpt);
    const record = expected.snapshot.record(CanonicalIdentity.decodeRecordId(expected.callableId));
    assert.ok(record?.evidenceIds.some((id) => id === spanId));
    assert.ok(
      expected.retained
        .entries()
        .some((entry) => entry.spanId === spanId && entry.excerptSha256 === excerptSha256),
    );
    await expect(inspector.locator('pre')).toHaveText(evidence.data.excerpt);
    const wrong = side === 'baseline' ? 'target' : 'baseline';
    const crossed = await this.source(page, pairId, wrong, sourceRequest);
    assert.equal(crossed.status(), 404);
    assert.deepEqual(await crossed.json(), { error: 'unavailable' });
    const methodEvidence =
      methodContext === undefined
        ? undefined
        : await this.inspectMethod(
            page,
            position,
            expected,
            methodContext.owner,
            callable,
            methodContext.witness,
          );
    return {
      sourceRequest,
      evidence: {
        snapshot: snapshotId,
        callable: expected.callableId,
        spanId,
        excerptSha256,
        crossedSide: crossed.status(),
        ...(methodEvidence === undefined ? {} : { method: methodEvidence }),
      },
    };
  }
}
