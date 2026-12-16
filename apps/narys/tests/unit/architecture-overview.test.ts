import { describe, expect, it } from 'vitest';
import { ArchitectureOverview, type OverviewQuery } from '@narys/projection/engine';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import { StructureReadBudget } from '@narys/projection/structural-projection-read';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

function analyze(files: Record<string, string>, workspaceRoots?: string[]) {
  return new TypeScriptSirAnalysis()
    .extract({
      origin: { repository: 'example/packages', revision: '8'.repeat(40) },
      startedAt: '2026-12-10T00:00:00Z',
      ...(workspaceRoots && { workspaceRoots }),
      files: Object.entries(files).map(([path, text]) => ({ path, bytes: Buffer.from(text) })),
    })
    .candidate();
}
const modules = analyze({
  'a.ts': "import {sum} from './b'; export function calc(){return sum()}",
  'b.ts': 'export function sum(){return 2}',
  'c.ts': 'export function sum(){return 3}',
});
const paging = { workspaceId: 'test', cursorSecret: 'test-only' };
const context = { kind: 'contextless' } as const;
const request = { snapshotId: modules.snapshotId, context, scope: { kind: 'overview' } } as const;
async function read(snapshot: typeof modules, query: OverviewQuery, rows = 5000) {
  const budget = new StructureReadBudget({
    statements: 150,
    items: 16000,
    bytes: 6000000,
    timeoutMs: 5000,
    rows,
  });
  return ArchitectureOverview.read(
    new InMemoryStructureFacts(snapshot, budget),
    query,
    budget,
    paging,
  );
}
describe('architecture overview', () => {
  it('uses the admitted module path with the right same-name target and no synthetic root', async () => {
    const result = await read(modules, request);
    if (result.kind !== 'ready') throw Error(result.reason);
    expect(result.value.scope.kind).toBe('modules');
    const { entries } = result.value;
    expect(entries.map((e) => e.node.label).sort()).toEqual(['a.ts', 'b.ts', 'c.ts']);
    const moduleId = entries.find((e) => e.node.label === 'a.ts')?.recordId;
    if (!moduleId) throw Error('missing source');
    expect(result.value.edges).toHaveLength(0);
    const page = await read(modules, {
      ...request,
      scope: { kind: 'references', anchorId: moduleId },
    });
    if (page.kind !== 'ready') throw Error(page.reason);
    const { edges } = page.value;
    expect(page.value.entries.map((e) => e.node.label)).toEqual(['b.ts']);
    expect(edges).toHaveLength(1);
    const written = modules.records.find((r) => r.kind === 'WrittenModuleReference');
    const resolution = modules.records.find((r) => r.kind === 'ModuleReferenceResolution');
    if (!resolution || !written) throw Error('missing reference');
    expect(page.value.relationshipSources[resolution.id]).toMatchObject([
      { id: written.evidenceIds[0], path: 'a.ts', startLine: 1 },
    ]);
    expect(edges[0]).toMatchObject({
      family: 'module-reference',
      sourceNodeId: page.value.anchor?.node.id,
      targetNodeId: page.value.entries[0]?.node.id,
      contributions: [{ witness: { kind: 'qualified', recordKind: 'ModuleReferenceResolution' } }],
    });
    const selected = entries.find((e) => e.node.label === 'a.ts');
    if (!selected) throw Error('missing module');
    const children = await read(modules, {
      ...request,
      scope: { kind: 'structure', anchorId: selected.recordId },
    });
    if (children.kind !== 'ready') throw Error(children.reason);
    expect(children.value.entries.map((e) => e.node.label)).toContain('calc');
    expect(children.value.entries.every((e) => e.node.membershipSupportIds.length)).toBe(true);
  });
  it('keeps pages scoped, rejects stale inputs and cannot turn a work limit into an empty map', async () => {
    const first = await read(modules, { ...request, limit: 1 });
    if (first.kind !== 'ready' || !first.value.nextCursor) throw Error('missing continuation');
    const cursor = first.value.nextCursor;
    const next = await read(modules, { ...request, limit: 1, cursor });
    if (next.kind !== 'ready') throw Error(next.reason);
    expect(next.value.entries[0]?.recordId).not.toEqual(first.value.entries[0]?.recordId);
    expect(next.value.scopeId).toBe(first.value.scopeId);
    expect(await read(modules, { ...request, cursor, limit: 2 })).toEqual({
      kind: 'failed',
      reason: 'invalid-selection',
    });
    expect(
      await read(modules, { ...request, cursor, limit: 1, scope: { kind: 'modules' } }),
    ).toEqual({ kind: 'failed', reason: 'invalid-selection' });
    const id = first.value.entries[0]?.recordId;
    if (!id) throw Error('missing module');
    expect(
      await read(modules, { ...request, scope: { kind: 'implementations', anchorId: id } }),
    ).toEqual({ kind: 'failed', reason: 'invalid-selection' });
    expect(await read(modules, { ...request, cursor: cursor + 'a', limit: 1 })).toMatchObject({
      kind: 'failed',
      reason: 'invalid-selection',
    });
    expect(
      await read(modules, { ...request, context: { kind: 'selected', ids: ['absent'] } }),
    ).toMatchObject({ kind: 'failed', reason: 'unknown-context' });
    expect(await read(modules, request, 1)).toMatchObject({
      kind: 'failed',
      reason: 'reader-limit',
    });
  });
  it('keeps declarations available without promoting an unresolved import to a dependency', async () => {
    const input = analyze({
      'entry.ts': "import {rate} from 'not-linked'; export function quote(){return rate()}",
    });
    const issuer = input.records.find((r) => r.kind === 'SourceModule');
    if (!issuer) throw Error('missing module');
    const query = { ...request, snapshotId: input.snapshotId };
    const result = await read(input, {
      ...query,
      scope: { kind: 'references', anchorId: issuer.id },
    });
    if (result.kind !== 'ready') throw Error(result.reason);
    expect(result.value.entries).toEqual([]);
    expect(result.value.edges).toEqual([]);
    expect(result.value.limitations).toContain('unresolved-reference');
    expect(result.value.unresolvedReferences).toMatchObject([
      { specifier: 'not-linked', locations: [{ path: 'entry.ts', startLine: 1 }] },
    ]);
    const declarations = await read(input, {
      ...query,
      scope: { kind: 'structure', anchorId: issuer.id },
    });
    if (declarations.kind !== 'ready') throw Error(declarations.reason);
    expect(declarations.value.entries.map((e) => e.node.label)).toContain('quote');
  });
  it('withholds a route whose exposing association lost its evidence, even when both endpoint records remain', async () => {
    const source = analyze({
      'package.json': '{"dependencies":{"next":"16"}}',
      'app/api/status/route.ts': 'export function GET(){return Response.json({})}',
    });
    const exposure = source.associations.find((a) => a.kind === 'ExposesOperation');
    if (!exposure) throw Error('missing operation');
    const missing = {
      ...source,
      provenance: {
        ...source.provenance,
        associations: source.provenance.associations.map((a) =>
          a.associationId === exposure.id
            ? { ...a, supports: a.supports.map((s) => ({ ...s, evidenceIds: [] })) }
            : a,
        ),
      },
    };
    const result = await read(missing, {
      ...request,
      snapshotId: missing.snapshotId,
      scope: { kind: 'capabilities', anchorId: exposure.sourceId },
    });
    if (result.kind !== 'ready') throw Error(result.reason);
    expect(result.value.entries).toEqual([]);
    expect(result.value.edges).toEqual([]);
    expect(result.value.limitations).toContain('missing-evidence');
  });
  it('keeps identical routes under separate applications with their own implementation and evidence', async () => {
    const roots = ['east', 'west'];
    const apps = analyze(
      Object.fromEntries(
        roots.flatMap((root) => [
          [root + '/package.json', '{"dependencies":{"next":"16"}}'],
          [
            root + '/app/api/status/route.ts',
            'export function GET(){return Response.json({ok:true})}',
          ],
        ]),
      ),
      roots,
    );
    const query = { ...request, snapshotId: apps.snapshotId };
    expect(await read(apps, request)).toMatchObject({ kind: 'failed', reason: 'unavailable' });
    const result = await read(apps, query);
    if (result.kind !== 'ready') throw Error(result.reason);
    expect(result.value.entries.map((e) => e.node.label).sort()).toEqual(roots);
    const targets = new Set<string>();
    for (const entry of result.value.entries) {
      const operations = await read(apps, {
        ...query,
        scope: { kind: 'capabilities', anchorId: entry.recordId },
      });
      if (operations.kind !== 'ready') throw Error(operations.reason);
      const [op] = operations.value.entries;
      if (!op) throw Error('missing handler');
      expect(op.node.label).toBe('GET /api/status');
      expect(operations.value.edges[0]?.contributions[0]?.witness).toMatchObject({
        kind: 'association',
        associationKind: 'ExposesOperation',
      });
      const implementations = await read(apps, {
        ...query,
        scope: { kind: 'implementations', anchorId: op.recordId },
      });
      if (implementations.kind !== 'ready') throw Error(implementations.reason);
      const [handler] = implementations.value.entries;
      if (!handler) throw Error('missing implementation');
      targets.add(handler.recordId);
      expect(handler.locations[0]?.path).toBe(entry.node.label + '/app/api/status/route.ts');
    }
    expect(targets.size).toBe(2);
  });
});
