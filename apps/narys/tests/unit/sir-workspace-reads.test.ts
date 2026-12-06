import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { ProjectionScene } from '@narys/projection/model';
import type { InspectorRequest } from '@narys/projection/inspector-model';
import type { AccessGrant } from '@narys/workspace/architecture/application/workspace-access';
import { SirWorkspaceReads } from '../../src/feature/semantic-model/application/projection/sir-workspace-reads';
import { CanonicalIdentity } from '@narys/workspace/semantic-model/domain/canonical-identity';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { ProjectionWire } from '@narys/projection/wire';
import { SirSnapshotSchema } from '@narys/workspace/semantic-model/infrastructure/serialization/sir-snapshot-schema';

const sir = new URL('../../../../packages/sir/executable/', import.meta.url);
const sourceFile = new URL('fixtures/bank-account.ts', sir);
const snapshot = new SirSnapshotSchema().decode(
  readFileSync(new URL('generated/bank-account.sir.json', sir), 'utf8'),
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
    const exposure = snapshot.associations.find((record) => record.kind === 'ExposesOperation');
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
    if (primary?.kind !== 'SourceRevision') throw new Error('Missing fixture origin');
    const identity = CanonicalIdentity.revisionKey(dependency);
    const rememberScene = vi.fn();
    const reads = new SirWorkspaceReads(new ProjectionWire(), {
      find: () => ({
        ...snapshot,
        records: [
          ...snapshot.records,
          {
            ...primary,
            id: CanonicalIdentity.recordId<'SourceRevision'>(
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
    if (primary?.kind !== 'SourceRevision') throw new Error('Missing fixture origin');
    const identity = CanonicalIdentity.revisionKey(dependency);
    const revisionId = CanonicalIdentity.recordId<'SourceRevision'>(dependency, identity);
    const dependent = {
      ...snapshot,
      records: [
        ...snapshot.records.map((record) =>
          record.kind === 'SourceSpan' ? { ...record, revisionId } : record,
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
