import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { ProjectionScene } from '@narys/projection/model';
import type { InspectorRequest } from '@narys/projection/inspector-model';
import type { AccessGrant } from '@narys/shared/architecture/application/workspace-access';
import {
  SirWorkspaceReads,
  type ScopedStructureAccess,
  type ScopedStructureStore,
} from '../../src/feature/semantic-model/application/projection/sir-workspace-reads';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import { StructureReadBudget } from '@narys/projection/structural-projection-read';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SourceBindingPolicy } from '@narys/semantic-model/domain/source-binding-policy';
import {
  architectureComparisonPolicy,
  architectureComparisonVersion,
  type ArchitecturePairPreview,
} from '@narys/semantic-model/domain/architecture-comparison';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { ProjectionWire } from '@narys/projection/wire';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import scopedPins from '@narys/projection/scoped-policy-pins.json';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';

const sourceFile = new URL(import.meta.resolve('@narys/semantic-model/fixtures/bank-account.ts'));
const snapshot = new SirSnapshotSchema().decode(
  readFileSync(
    new URL(import.meta.resolve('@narys/semantic-model/fixtures/bank-account.sir.json')),
    'utf8',
  ),
);
const scene = JSON.parse(
  readFileSync(
    new URL(import.meta.resolve('@narys/projection/fixtures/contract/save-await.scene.json')),
    'utf8',
  ),
) as ProjectionScene;
const cases = JSON.parse(
  readFileSync(
    new URL(import.meta.resolve('@narys/projection/fixtures/inspector-cases.json')),
    'utf8',
  ),
) as Readonly<Record<string, { readonly request: InspectorRequest }>>;
const access: AccessGrant = {
  workspaceId: 'private-workspace',
  repositoryId: 'synthetic:bank-account-example',
  sessionId: 'session',
  userId: 'viewer',
  role: 'viewer',
  bootstrapMaintainer: false,
  repositoryVerifiedAt: 0,
  sessionExpiresAt: Number.MAX_SAFE_INTEGER,
};

describe('canonical workspace reads', () => {
  it.each([
    [['1'], '1'],
    [['2'], '2'],
    [['2', '2'], '2'],
    [['1', '2'], 'unknown'],
    [['future'], 'unknown'],
    [[], 'unrecorded'],
  ] as const)(
    'reports producer versions %j from the exact selected snapshot',
    async (versions, policy) => {
      const [producer] = snapshot.provenance.runs;
      if (producer === undefined) throw new Error('Expected fixture provenance.');
      const { snapshotId: fixtureSnapshot, ...base } = snapshot;
      const body = {
        ...base,
        provenance: {
          ...base.provenance,
          runs: [
            ...base.provenance.runs,
            ...versions.map((producerVersion, position) => ({
              ...producer,
              id: `recorded-admission-policy-${position}`,
              producer: SourceBindingPolicy.producer,
              producerVersion,
            })),
          ],
        },
      };
      const historical = { ...body, snapshotId: CanonicalIdentity.snapshotId(body) };
      if (versions.length === 0) expect(historical.snapshotId).toBe(fixtureSnapshot);
      const original = CanonicalIdentity.jsonBytes(historical);
      const request = {
        ...scene.request,
        scope: { ...scene.request.scope, snapshotId: historical.snapshotId },
      };
      const reads = new SirWorkspaceReads(new ProjectionWire(), {
        find: (workspaceId, id) =>
          workspaceId === access.workspaceId && id === historical.snapshotId
            ? historical
            : undefined,
        rememberScene: vi.fn(),
        sceneRequest: (workspaceId, id) =>
          workspaceId === access.workspaceId && id === historical.snapshotId ? request : undefined,
      });
      const projected = await reads.project(access, request);
      if (projected?.kind !== 'graph' || projected.nodes[0] === undefined)
        throw new Error('Expected the projected historical selection.');
      const provenance = vi.fn();
      const inspection = {
        schemaVersion: request.schemaVersion,
        snapshotId: historical.snapshotId,
        sceneId: projected.sceneId,
        selection: { kind: 'node' as const, id: projected.nodes[0].id },
        section: 'overview' as const,
      };
      await expect(
        reads.inspect(
          { ...access, workspaceId: 'unrelated-workspace' },
          inspection,
          () => Promise.resolve(undefined),
          undefined,
          undefined,
          provenance,
        ),
      ).resolves.toBeUndefined();
      expect(provenance).not.toHaveBeenCalled();
      await expect(
        reads.inspect(
          access,
          inspection,
          () => Promise.resolve(undefined),
          undefined,
          undefined,
          provenance,
        ),
      ).resolves.toMatchObject({ section: 'overview', snapshotId: historical.snapshotId });
      expect(provenance).toHaveBeenCalledWith({ policy, interpretedLabel: false });
      expect(CanonicalIdentity.jsonBytes(historical)).toEqual(original);
    },
  );

  it.each(['deadline', 'storage-failure', 'cancelled'] as const)(
    'retains a typed %s failure while resolving the scoped snapshot',
    async (reason) => {
      const read = vi.fn();
      const rememberIssued = vi.fn();
      const store: ScopedStructureStore = {
        resolve: () => Promise.resolve({ kind: 'failed', reason }),
        read,
        issuedRequest: vi.fn(),
        rememberIssued,
      };
      const wire = new ScopedProjectionWire();
      const request = wire.request({
        ...scene.request,
        schemaVersion: scopedPins.version,
        scope: {
          ...scene.request.scope,
          policyVersion: scopedPins.version,
          policyDigest: scopedPins.policyDigest,
        },
      });
      const reads = new SirWorkspaceReads(
        new ProjectionWire(),
        { find: vi.fn(), rememberScene: vi.fn(), sceneRequest: vi.fn() },
        'test-secret',
        undefined,
        store,
      );
      await expect(
        reads.projectScoped(access, request, wire, {
          control: new StructureReadBudget({
            statements: 40,
            rows: 1024,
            bytes: 2_000_000,
            items: 4096,
            timeoutMs: 3000,
          }),
          authorize: () => Promise.resolve(Date.now() + 1000),
          now: Date.now,
        }),
      ).rejects.toMatchObject({ reason });
      expect(read).not.toHaveBeenCalled();
      expect(rememberIssued).not.toHaveBeenCalled();
    },
  );

  it.each(['baseline', 'target'] as const)(
    'withholds an immutable pair after access to a %s-only origin is revoked',
    async (exclusive) => {
      const primary = snapshot.records.find(({ id }) => id === snapshot.sourceRevisionId);
      if (primary?.kind !== RecordKinds.SourceRevision)
        throw new Error('Missing primary fixture proof.');
      const origin = { repository: 'private/comparison-dependency', revision: 'd'.repeat(40) };
      const identity = CanonicalIdentity.revisionKey(origin);
      const dependency = {
        ...primary,
        id: CanonicalIdentity.recordId<typeof RecordKinds.SourceRevision>(origin, identity),
        identity,
        repositoryIdentifier: origin.repository,
        revisionIdentifier: origin.revision,
      };
      const pair = {
        pairId: `pair:${'a'.repeat(64)}`,
        baseline: snapshot.snapshotId,
        target: CanonicalIdentity.snapshotId('protected comparison target'),
      };
      const coverage = { scopeId: primary.id, completeKinds: [], completePredicates: [] };
      const preview = {
        ...pair,
        schemaVersion: architectureComparisonVersion,
        policyVersion: architectureComparisonPolicy,
        purpose: { kind: 'branch-landing', integrationId: 'published-merge' },
        nature: 'source-revision',
        outcome: 'compared',
        baselineCoverage: coverage,
        targetCoverage: coverage,
        subjectChanges: [],
        relationshipChanges: [],
        subjectCount: 0,
        relationshipCount: 0,
        changedSubjectCount: 0,
        changedRelationshipCount: 0,
      } satisfies ArchitecturePairPreview;
      let revokeDuringRead = false;
      let limitedDuringRead = false;
      let revoked = false;
      const architecturePreview = vi.fn(async () => {
        await Promise.resolve();
        if (revokeDuringRead) revoked = true;
        return limitedDuringRead
          ? { kind: 'failed' as const, reason: 'reader-limit' as const }
          : { kind: 'ready' as const, value: preview };
      });
      const issuedRequests = new Map<string, unknown>();
      const store: ScopedStructureStore = {
        architecturePair: () => Promise.resolve({ kind: 'ready', value: pair }),
        architecturePreview,
        resolve: (_workspace, snapshotId) =>
          Promise.resolve({
            kind: 'ready',
            value: {
              seal: {
                workspaceId: access.workspaceId,
                snapshotKey: snapshotId === pair.baseline ? '19' : '20',
                snapshotId,
                schemaVersion: snapshot.schemaVersion,
                sourceRevisionId: primary.id,
                headerDigest: 'a'.repeat(64),
                payloadVersion: '0',
                verifierVersion: 1,
              },
              snapshot: { ...snapshot, snapshotId },
              origins: snapshotId === pair[exclusive] ? [primary, dependency] : [primary],
            },
          }),
        read: (target, control, project) =>
          project(
            new InMemoryStructureFacts(
              { ...snapshot, snapshotId: target.snapshot.snapshotId },
              control,
            ),
          ),
        issuedRequest: (_workspace, _snapshot, sceneId) =>
          Promise.resolve({ kind: 'ready', value: issuedRequests.get(sceneId) }),
        rememberIssued: (_target, scene) => {
          issuedRequests.set(scene.sceneId, scene.request);
          return Promise.resolve({ kind: 'ready', value: undefined });
        },
      };
      const reads = new SirWorkspaceReads(
        new ProjectionWire(),
        { find: vi.fn(), rememberScene: vi.fn(), sceneRequest: vi.fn() },
        'comparison-secret',
        undefined,
        store,
      );
      const check = () => ({
        control: new StructureReadBudget({
          statements: 400,
          rows: 24_000,
          bytes: 24_000_000,
          items: 48_000,
          timeoutMs: 10_000,
        }),
        authorize: ({ repository }: { repository: string }) =>
          Promise.resolve(
            revoked && repository === origin.repository ? undefined : Date.now() + 60_000,
          ),
        now: Date.now,
      });
      await expect(reads.architectureComparison(access, pair.pairId, check())).resolves.toEqual(
        preview,
      );
      const comparison = {
        pairId: pair.pairId,
        side: exclusive === 'baseline' ? 'target' : 'baseline',
      } as const;
      const sourceModule = snapshot.records.find(({ kind }) => kind === RecordKinds.SourceModule);
      if (sourceModule === undefined) throw new Error('Missing fixture module.');
      const wire = new ScopedProjectionWire();
      const request = wire.request({
        schemaVersion: scopedPins.version,
        scope: {
          snapshotId: pair[comparison.side],
          anchor: { kind: 'record', recordId: sourceModule.id },
          lens: 'structure',
          perspective: 'implementation',
          context: { kind: 'contextless' },
          route: [],
          policyVersion: scopedPins.version,
          policyDigest: scopedPins.policyDigest,
        },
        detail: 'overview',
        mode: 'architecture',
        budget: { maxPrimary: 12, maxNodes: 24, maxEdges: 48 },
        expandedNodeIds: [],
      });
      const shown = await reads.projectComparisonSide(access, comparison, request, wire, check());
      if (shown?.kind !== 'exact') throw new Error('Missing authorized comparison side.');
      const selected =
        shown.view.kind === 'graph'
          ? shown.view.nodes[0]?.id
          : shown.view.page.entries[0]?.recordId;
      if (selected === undefined) throw new Error('Missing authorized comparison selection.');
      const read = vi.fn();
      const inspection = wire.inspectorRequest({
        schemaVersion: scopedPins.version,
        snapshotId: request.scope.snapshotId,
        sceneId: shown.view.sceneId,
        resultHandle: shown.resultHandle,
        selection: { kind: shown.view.kind === 'graph' ? 'node' : 'member', id: selected },
        section: 'overview',
      });
      await expect(
        reads.inspectScoped(access, inspection, wire, read, check(), comparison),
      ).resolves.toMatchObject({ section: 'overview', resultId: shown.resultId });
      if (shown.view.kind !== 'graph') throw new Error('Missing fixture graph.');
      const placedModule = shown.view.nodes.find(
        (node) => node.identity === 'primary' && node.primaryId === sourceModule.id,
      );
      const evidenceId = sourceModule.evidenceIds[0];
      if (!placedModule || !evidenceId) throw new Error('Missing versioned fixture citation.');
      const sourceRequest = wire.inspectorRequest({
        ...inspection,
        selection: { kind: 'node', id: placedModule.id },
        section: 'source',
        citation: { kind: 'record', recordId: sourceModule.id },
        evidenceId,
      });
      for (const [bytes, status] of [
        ['too-large', 'too-large'],
        [Buffer.from('different source bytes'), 'integrity-failure'],
        [undefined, 'unavailable'],
      ] as const) {
        await expect(
          reads.inspectScoped(
            access,
            sourceRequest,
            wire,
            () => Promise.resolve(bytes),
            check(),
            comparison,
          ),
        ).resolves.toMatchObject({
          section: 'source',
          resultId: shown.resultId,
          data: { status, location: { id: evidenceId } },
        });
      }
      await expect(
        reads.inspectScoped(access, inspection, wire, read, check()),
      ).resolves.toBeUndefined();
      await expect(
        reads.inspectScoped(access, inspection, wire, read, check(), {
          ...comparison,
          side: exclusive,
        }),
      ).resolves.toBeUndefined();

      limitedDuringRead = true;
      await expect(
        reads.architectureComparison(access, pair.pairId, check()),
      ).rejects.toHaveProperty('reason', 'reader-limit');
      revokeDuringRead = true;
      await expect(
        reads.architectureComparison(access, pair.pairId, check()),
      ).resolves.toBeUndefined();
      expect(architecturePreview).toHaveBeenCalledTimes(3);
      await expect(
        reads.inspectScoped(access, inspection, wire, read, check(), comparison),
      ).resolves.toBeUndefined();
      await expect(
        reads.architectureComparison(access, pair.pairId, check()),
      ).resolves.toBeUndefined();
      expect(architecturePreview).toHaveBeenCalledTimes(3);
    },
  );

  it('reauthorizes a compatibility result before registration and disclosure in pilot mode', async () => {
    const root = snapshot.records.find(({ kind }) => kind === RecordKinds.SourceModule);
    if (root === undefined) throw new Error('Missing fixture module.');
    const wire = new ProjectionWire();
    const request = wire.projectionRequest({
      ...scene.request,
      mode: 'membership',
      expandedNodeIds: [],
      scope: {
        ...scene.request.scope,
        anchor: { kind: 'record', recordId: root.id },
        lens: 'structure',
        perspective: 'implementation',
        route: [],
      },
    });
    const find = vi.fn(async () => {
      await Promise.resolve();
      revoked = true;
      return snapshot;
    });
    let revoked = false;
    const rememberScene = vi.fn();
    const reads = new SirWorkspaceReads(wire, {
      find,
      rememberScene,
      sceneRequest: () => undefined,
    });
    const control = new StructureReadBudget({
      statements: 40,
      rows: 1024,
      bytes: 2_000_000,
      items: 4096,
      timeoutMs: 3000,
    });
    const authorize = vi.fn(() => Promise.resolve(revoked ? undefined : Date.now() + 1000));
    await expect(
      reads.project(access, request, undefined, { control, authorize, now: Date.now }),
    ).resolves.toBeUndefined();
    expect(find).toHaveBeenCalledOnce();
    expect(authorize).toHaveBeenCalledOnce();
    expect(rememberScene).not.toHaveBeenCalled();
  });

  it('withholds a compatibility selection error when access changes during registry lookup', async () => {
    let revoked = false;
    const reads = new SirWorkspaceReads(new ProjectionWire(), {
      find: () => snapshot,
      rememberScene: vi.fn(),
      sceneRequest: async () => {
        await Promise.resolve();
        revoked = true;
        return scene.request;
      },
    });
    const control = new StructureReadBudget({
      statements: 40,
      rows: 1024,
      bytes: 2_000_000,
      items: 4096,
      timeoutMs: 3000,
    });
    const authorize = vi.fn(() => Promise.resolve(revoked ? undefined : Date.now() + 1000));
    const read = vi.fn(() => Promise.resolve(undefined));
    await expect(
      reads.inspect(
        access,
        {
          schemaVersion: scene.schemaVersion,
          snapshotId: snapshot.snapshotId,
          sceneId: scene.sceneId,
          section: 'overview',
          selection: { kind: 'member', id: snapshot.sourceRevisionId },
        },
        read,
        undefined,
        { control, authorize, now: Date.now },
      ),
    ).resolves.toBeUndefined();
    expect(authorize).toHaveBeenCalledOnce();
    expect(read).not.toHaveBeenCalled();
  });

  it.each(['revoked', 'expired'] as const)(
    'withholds a scoped result when origin access is %s before registration',
    async (state) => {
      const root = snapshot.records.find(({ kind }) => kind === RecordKinds.SourceModule);
      const primary = snapshot.records.find(({ id }) => id === snapshot.sourceRevisionId);
      if (root === undefined || primary?.kind !== RecordKinds.SourceRevision)
        throw new Error('Missing fixture records.');
      const origin = { repository: 'private/dependency', revision: 'd'.repeat(40) };
      const identity = CanonicalIdentity.revisionKey(origin);
      const dependency = {
        ...primary,
        id: CanonicalIdentity.recordId<typeof RecordKinds.SourceRevision>(origin, identity),
        identity,
        repositoryIdentifier: origin.repository,
        revisionIdentifier: origin.revision,
      };
      const find = vi.fn(() => snapshot);
      const rememberIssued = vi.fn(() =>
        Promise.resolve({ kind: 'ready' as const, value: undefined }),
      );
      const store: ScopedStructureStore = {
        resolve: () =>
          Promise.resolve({
            kind: 'ready',
            value: {
              seal: {
                workspaceId: access.workspaceId,
                snapshotKey: '19',
                snapshotId: snapshot.snapshotId,
                schemaVersion: snapshot.schemaVersion,
                sourceRevisionId: primary.id,
                headerDigest: 'a'.repeat(64),
                payloadVersion: '0',
                verifierVersion: 1,
              },
              snapshot,
              origins: [primary, dependency],
            },
          }),
        read: async (_target, control, project) =>
          await project(new InMemoryStructureFacts(snapshot, control)),
        issuedRequest: () => Promise.resolve({ kind: 'failed', reason: 'unavailable' }),
        rememberIssued,
      };
      const reads = new SirWorkspaceReads(
        new ProjectionWire(),
        { find, rememberScene: vi.fn(), sceneRequest: () => undefined },
        'test-secret',
        undefined,
        store,
      );
      const request = {
        ...scene.request,
        mode: 'architecture',
        expandedNodeIds: [],
        scope: {
          ...scene.request.scope,
          anchor: { kind: 'record', recordId: root.id },
          lens: 'structure',
          perspective: 'implementation',
          route: [],
        },
      } as const;
      const control = new StructureReadBudget({
        statements: 40,
        rows: 1024,
        bytes: 2_000_000,
        items: 4096,
        timeoutMs: 3000,
      });
      let now = 1000;
      const authorize = vi
        .fn<ScopedStructureAccess['authorize']>()
        .mockResolvedValueOnce(now + 100)
        .mockResolvedValueOnce(now + 100)
        .mockResolvedValueOnce(now + 1)
        .mockImplementationOnce(() => {
          now += 2;
          return Promise.resolve(state === 'revoked' ? undefined : now + 100);
        });
      await expect(
        reads.project(access, request, undefined, { control, authorize, now: () => now }),
      ).resolves.toBeUndefined();
      expect(authorize).toHaveBeenNthCalledWith(4, {
        repository: dependency.repositoryIdentifier,
        revision: dependency.revisionIdentifier,
      });
      expect(find).not.toHaveBeenCalled();
      expect(rememberIssued).not.toHaveBeenCalled();
    },
  );

  it('reserves live access checks before disclosing a deterministic reader limit', async () => {
    const root = snapshot.records.find(({ kind }) => kind === RecordKinds.SourceModule);
    const primary = snapshot.records.find(({ id }) => id === snapshot.sourceRevisionId);
    if (root === undefined || primary?.kind !== RecordKinds.SourceRevision)
      throw new Error('Missing fixture origin or module.');
    const rememberIssued = vi.fn();
    const store: ScopedStructureStore = {
      resolve: () =>
        Promise.resolve({
          kind: 'ready',
          value: {
            seal: {
              workspaceId: access.workspaceId,
              snapshotKey: '19',
              snapshotId: snapshot.snapshotId,
              schemaVersion: snapshot.schemaVersion,
              sourceRevisionId: primary.id,
              headerDigest: 'a'.repeat(64),
              payloadVersion: '0',
              verifierVersion: 1,
            },
            snapshot,
            origins: [primary],
          },
        }),
      read: (_target, control) => {
        control.charge('rows', control.remaining('rows'));
        return Promise.resolve({ kind: 'failed', reason: 'reader-limit' });
      },
      issuedRequest: () => Promise.resolve({ kind: 'failed', reason: 'unavailable' }),
      rememberIssued,
    };
    const wire = new ProjectionWire();
    const request = wire.projectionRequest({
      ...scene.request,
      mode: 'membership',
      expandedNodeIds: [],
      scope: {
        ...scene.request.scope,
        anchor: { kind: 'record', recordId: root.id },
        lens: 'structure',
        perspective: 'implementation',
        route: [],
      },
    });
    const reads = new SirWorkspaceReads(
      wire,
      { find: vi.fn(), rememberScene: vi.fn(), sceneRequest: () => undefined },
      undefined,
      undefined,
      store,
    );
    const control = new StructureReadBudget({
      statements: 40,
      rows: 1024,
      bytes: 2_000_000,
      items: 4096,
      timeoutMs: 3000,
    });
    const authorize = vi.fn(() => {
      control.charge('rows', 1);
      return Promise.resolve(Date.now() + 1000);
    });
    await expect(
      reads.project(access, request, undefined, { control, authorize, now: Date.now }),
    ).rejects.toMatchObject({ reason: 'reader-limit' });
    expect(authorize).toHaveBeenCalledTimes(2);
    expect(rememberIssued).not.toHaveBeenCalled();
    expect(control.metrics().rows).toBeLessThanOrEqual(1024);
  });

  it('projects only admitted modules in the exact authorized Files inventory', async () => {
    const inventoryId = 'c'.repeat(64);
    const rememberScene = vi.fn();
    const reads = new SirWorkspaceReads(
      new ProjectionWire(),
      {
        find: () => snapshot,
        rememberScene,
        sceneRequest: () => undefined,
      },
      'test-secret',
      () =>
        Promise.resolve({
          id: inventoryId,
          trackedPaths: new Set(['fixtures/bank-account.ts', 'outside-analysis.txt']),
        }),
    );
    const request = {
      ...scene.request,
      mode: 'membership',
      scope: {
        ...scene.request.scope,
        lens: 'workspace-index',
        perspective: 'implementation',
        route: [],
        anchor: { kind: 'workspace-index', inventoryId },
      },
    } as const;
    const result = await reads.project(access, request);
    if (result?.kind !== 'member-list') throw new Error('Expected an inventory membership page');
    expect(result.page.entries.map(({ recordKind }) => recordKind)).toEqual(['SourceModule']);
    await expect(
      reads.project(access, {
        ...request,
        scope: { ...request.scope, anchor: { kind: 'workspace-index', inventoryId: 'stale' } },
      }),
    ).rejects.toThrow(/inventory/i);
    expect(rememberScene).toHaveBeenCalledOnce();
  });

  it('starts on an unambiguous admitted component with a witnessed operation', async () => {
    const reads = new SirWorkspaceReads(new ProjectionWire(), {
      active: () => snapshot,
      find: () => snapshot,
      rememberScene: vi.fn(),
      sceneRequest: () => undefined,
    });
    const exposure = snapshot.associations.find(
      (record) => record.kind === AssociationKinds.ExposesOperation,
    );
    const initial = await reads.initial(access);
    expect(initial?.request.scope.lens).toBe('capabilities');
    expect(initial?.request.scope.anchor).toEqual({ kind: 'record', recordId: exposure?.sourceId });
  });

  it('opens the pinned module index when there is no unique starting component or body', async () => {
    const inventoryId = 'c'.repeat(64);
    const withoutCapabilities = new TypeScriptSirAnalysis()
      .extract({
        origin: { repository: access.repositoryId, revision: 'd'.repeat(40) },
        files: [
          { path: 'types.ts', bytes: Buffer.from('export interface Currency { code: string }') },
        ],
        startedAt: '2026-12-05T00:00:00Z',
      })
      .candidate();
    const reads = new SirWorkspaceReads(
      new ProjectionWire(),
      {
        active: () => withoutCapabilities,
        find: () => withoutCapabilities,
        rememberScene: vi.fn(),
        sceneRequest: () => undefined,
      },
      'test-secret',
      () =>
        Promise.resolve({
          id: inventoryId,
          trackedPaths: new Set(['types.ts']),
        }),
    );
    const initial = await reads.initial(access);
    expect(initial?.kind).toBe('member-list');
    expect(initial?.request.scope.anchor).toEqual({ kind: 'workspace-index', inventoryId });
  });

  it('withholds the scene when its snapshot contains source without a workspace read grant', async () => {
    const dependency = { repository: 'private/dependency', revision: 'git:1234' };
    const primary = snapshot.records.find((record) => record.id === snapshot.sourceRevisionId);
    if (primary?.kind !== RecordKinds.SourceRevision) throw new Error('Missing fixture origin');
    const identity = CanonicalIdentity.revisionKey(dependency);
    const rememberScene = vi.fn();
    const reads = new SirWorkspaceReads(new ProjectionWire(), {
      find: () => ({
        ...snapshot,
        records: [
          ...snapshot.records,
          {
            ...primary,
            id: CanonicalIdentity.recordId<typeof RecordKinds.SourceRevision>(
              { repository: primary.repositoryIdentifier, revision: primary.revisionIdentifier },
              identity,
            ),
            identity,
            repositoryIdentifier: dependency.repository,
            revisionIdentifier: dependency.revision,
          },
        ],
      }),
      rememberScene,
      sceneRequest: () => undefined,
    });
    await expect(reads.project(access, scene.request)).resolves.toBeUndefined();
    expect(rememberScene).not.toHaveBeenCalled();
  });

  it('only serves a scene issued for the authorized workspace and repository', async () => {
    const rememberScene = vi.fn();
    const readSource = vi.fn(() => Promise.resolve(readFileSync(sourceFile)));
    const reads = new SirWorkspaceReads(new ProjectionWire(), {
      find: () => snapshot,
      rememberScene,
      sceneRequest: (workspace) => (workspace === access.workspaceId ? scene.request : undefined),
    });
    await expect(
      reads.project({ ...access, repositoryId: 'different/repo' }, scene.request),
    ).resolves.toBeUndefined();
    const projected = await reads.project(access, scene.request);
    expect(projected?.sceneId).toBe(scene.sceneId);
    expect(rememberScene).toHaveBeenCalledOnce();
    const inspection = cases['claim-source']?.request;
    if (inspection === undefined) throw new Error('Missing fixture inspector case');
    await expect(
      reads.inspect({ ...access, workspaceId: 'different-workspace' }, inspection, readSource),
    ).resolves.toBeUndefined();
    expect(readSource).not.toHaveBeenCalled();
    const answer = await reads.inspect(access, inspection, readSource);
    expect(answer?.section).toBe('source');
    expect(readSource).toHaveBeenCalledOnce();
  });

  it('discloses dependency evidence only after an independent source grant', async () => {
    const dependency = { repository: 'sample/dependency', revision: 'b'.repeat(40) };
    const primary = snapshot.records.find((record) => record.id === snapshot.sourceRevisionId);
    if (primary?.kind !== RecordKinds.SourceRevision) throw new Error('Missing fixture origin');
    const identity = CanonicalIdentity.revisionKey(dependency);
    const revisionId = CanonicalIdentity.recordId<typeof RecordKinds.SourceRevision>(
      dependency,
      identity,
    );
    const dependent = {
      ...snapshot,
      records: [
        ...snapshot.records.map((record) =>
          record.kind === RecordKinds.SourceSpan ? { ...record, revisionId } : record,
        ),
        {
          ...primary,
          id: revisionId,
          identity,
          repositoryIdentifier: dependency.repository,
          revisionIdentifier: dependency.revision,
        },
      ],
    };
    const reads = new SirWorkspaceReads(new ProjectionWire(), {
      find: () => dependent,
      rememberScene: vi.fn(),
      sceneRequest: () => scene.request,
    });
    const request = cases['claim-source']?.request;
    if (request === undefined) throw new Error('Missing fixture inspector case');
    const source = vi.fn(() => Promise.resolve(readFileSync(sourceFile)));
    const denied = vi.fn(() => Promise.resolve(false));
    await expect(reads.inspect(access, request, source, denied)).resolves.toBeUndefined();
    expect(source).not.toHaveBeenCalled();
    const allowed = vi.fn(() => Promise.resolve(true));
    const response = await reads.inspect(access, request, source, allowed);
    expect(allowed).toHaveBeenCalledWith(dependency);
    expect(response).toMatchObject({
      section: 'source',
      data: {
        status: 'verified',
        location: {
          repositoryIdentifier: dependency.repository,
          revisionIdentifier: dependency.revision,
        },
      },
    });
  });
});
