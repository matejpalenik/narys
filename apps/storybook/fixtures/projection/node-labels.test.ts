import { expect, it } from 'vitest';
import { SemanticNodeLabels } from '@narys/projection/engine';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { TypeScriptNodeSyntax } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-node-syntax';
import { prepareBranches } from '../../scripts/capture-branches.mts';
import { captureSources } from '../../scripts/capture-sources.mts';

const code = `export function transmit(settings: { testMode: boolean }, lines: string[]) {
  // αβγ
  let accepted = 0;
  for (const line of lines) {
    if (!line) continue;
    accepted++;
  }
  if (accepted > 0 && !settings.testMode) return new Response(null, {status: 202});
  return Response.json({}, {status: 409});
}
export function other(accepted: number, mirror: boolean) {
  accepted--;
  if (accepted > 0 || !mirror) return new Response(null, {status: accepted});
  return accepted;
}
export function shadow(Response: any) {
  return new Response(null, {status: 202});
}
export function choose(config: { regionCode: string }) {
  switch (config.regionCode) { case 'north': return 'fast'; default: throw new Error('region'); }
}
export function uncertain(x: string | undefined) {
  if (!x) return 'empty';
  return x;
}
export function conflict(x: object) {
  return Response.json(null, {status: 202, ...x});
}
export function valid(config: object) {
  if (!('regionCode' in config) || typeof config.regionCode !== 'number') return false;
  return true;
}
export function unrelated(config: { regionCode?: number, paused: boolean }) {
  if (!('regionCode' in config) || typeof config.regionCode !== 'number' || config.paused) return false;
  return true;
}
export function audit(lines: string[]) {
  let dropped = 0;
  for (const line of lines) {
    if (!line) { dropped++; continue; }
  }
  return dropped;
}`;

class Example {
  public static readonly path = 'src/transmit.ts';
  public static readonly primary = { repository: 'sample/outbox', revision: '4'.repeat(40) };
  public static readonly files = new Map([[Example.path, Buffer.from(code)]]);
  public static readonly snapshot = new TypeScriptSirAnalysis()
    .extract({
      origin: Example.primary,
      files: [{ path: Example.path, bytes: Buffer.from(code) }],
      startedAt: '2026-12-05T00:00:00Z',
    })
    .candidate();

  public static sources() {
    const ids = Example.snapshot.records.filter((r) =>
      [
        'Decision',
        'MultiWaySelection',
        'Return',
        'Continue',
        'CollectionIteration',
        'Assignment',
        'Throw',
      ].includes(r.kind),
    );
    return captureSources(Example.snapshot, Example.files, new Set(ids.map((r) => r.id)));
  }
}

it('projects syntax and witnessed local counts without a map, display names or source line rules', async () => {
  const { labels } = await prepareBranches(Example.snapshot, Example.files);
  const rows = Example.sources();
  const captions = rows.map((row) => [
    row.binding.startLine,
    labels.project(row.binding.target, row.response),
  ]);
  expect(captions).toEqual(
    expect.arrayContaining([
      [3, 'Initialize accepted count'],
      [4, 'For each line'],
      [5, 'Continue to next iteration'],
      [6, 'Increment accepted count'],
      [8, 'Anything accepted and test mode off?'],
      [8, 'Return HTTP 202'],
      [9, 'Return HTTP 409'],
      [12, 'Decrement accepted'],
      [13, 'accepted > 0 || !mirror'],
      [20, 'Select config region code'],
      [20, 'Return “fast”'],
      [20, 'Throw Error'],
      [23, 'X check failed?'],
      [30, 'Missing or invalid region code?'],
      [34, 'Check condition'],
    ]),
  );
  for (const line of [13, 17, 27]) {
    const row = rows.find(
      (r) => r.binding.startLine === line && r.binding.target.node.recordKind === 'Return',
    );
    if (!row) throw Error('Missing unsupported HTTP example');
    expect(labels.project(row.binding.target, row.response)).not.toContain('HTTP');
  }
});

it('summarizes only the witnessed steps of the same collapsed branch', async () => {
  const { labels, results } = await prepareBranches(Example.snapshot, Example.files);
  const steps = Example.sources().filter((row) => row.binding.startLine === 40);
  const decision = steps.find((row) => row.binding.target.node.recordKind === 'Decision');
  if (!decision) throw Error('Missing audit decision');
  const id = decision.binding.target.node.primaryId;
  const path = results
    .find((r) => r.targetId === id)
    ?.paths.find((p) => p.steps[0]?.recordKind === 'BranchRegion');
  if (!path) throw Error('Missing audit path');
  const [region, update, transfer] = path.steps;
  if (!region || !update || !transfer) throw Error('Missing witnessed steps');
  const members = [update.recordId, transfer.recordId];
  expect(labels.branchSummary(id, region.recordId, members)).toBeUndefined();
  for (const row of steps) labels.project(row.binding.target, row.response);
  expect(labels.branchSummary(id, region.recordId, members)).toBe('Increment dropped · Continue');
  expect(labels.branchSummary(id, region.recordId, [...members].reverse())).toBeUndefined();
  expect(labels.branchSummary(id, 'other', members)).toBeUndefined();
});

it('withholds interpretations for mismatched evidence, scopes, stale predicates and missing source', async () => {
  const { labels, results } = await prepareBranches(Example.snapshot, Example.files);
  const found = Example.sources().find(
    (r) => r.binding.startLine === 8 && r.binding.target.node.recordKind === 'Decision',
  );
  if (!found) throw Error('Missing decision');
  const {
    binding: { target },
    response,
  } = found;
  const { data } = response;
  if (data.status !== 'verified') throw Error('Missing verified source');
  expect(labels.project(target, { ...response, resultId: 'stale' })).toBeUndefined();
  expect(labels.project(target, { ...response, snapshotId: 'stale' })).toBeUndefined();
  expect(labels.project(target, { ...response, scopeId: 'stale' })).toBeUndefined();
  expect(
    labels.project(target, { ...response, selection: { kind: 'node', id: 'other' } }),
  ).toBeUndefined();
  expect(
    labels.project(target, { ...response, data: { ...data, excerpt: 'if (wrong) return;' } }),
  ).toBeUndefined();
  expect(
    labels.project(target, { ...response, data: { ...data, status: 'unavailable' } }),
  ).toBeUndefined();
  const scope = {
    snapshotId: Example.snapshot.snapshotId,
    context: { kind: 'contextless' } as const,
  };
  const source = {
    primary: Example.primary,
    dependencies: [],
    source: { read: () => Buffer.from(code) },
  };
  for (const bytes of [undefined, Buffer.from(code + ' ')]) {
    const invalid = new SemanticNodeLabels(
      scope,
      { ...source, source: { read: () => bytes } },
      new TypeScriptNodeSyntax(),
      results,
    );
    expect(invalid.project(target, response)).toBeUndefined();
  }
  for (const branches of [
    [],
    results.map((r) => ({ ...r, scopeId: 'stale' })),
    results.map((r) => ({
      ...r,
      paths: r.paths.map((path) => ({
        ...path,
        steps: path.steps.map((step) => ({
          ...step,
          evidenceIds: step.evidenceIds.filter(
            (id) => !r.predicates?.some((f) => f.evidenceId === id),
          ),
        })),
      })),
    })),
    results.map((r) => ({
      ...r,
      predicates: (r.predicates ?? []).map((p) => ({ ...p, expression: 'unrelated check' })),
    })),
  ]) {
    const literal = new SemanticNodeLabels(scope, source, new TypeScriptNodeSyntax(), branches);
    expect(literal.project(target, response)).toBe('accepted > 0 && !settings.testMode');
  }
});
