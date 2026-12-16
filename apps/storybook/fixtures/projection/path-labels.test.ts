import { expect, it } from 'vitest';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { captureBranches } from '../../scripts/capture-branches.mts';
import { branchViews } from './branches';
import { callableScene, inlineChoices } from './inline-branches';
import { BranchAlternatives } from '../../src/Journeys/branch-alternatives';

it('labels two ways to hold a batch from extracted source alone', async () => {
  const files = new Map([
    [
      'src/release.ts',
      Buffer.from(`export function release(settings: { testMode: boolean }, lines: string[]) {
      let accepted = 0;
      for (const line of lines) {
        if (!line) continue;
        accepted++;
      }
      if (accepted > 0 && !settings.testMode) return 'send';
      return 'hold';
    }`),
    ],
  ]);
  const snapshot = new TypeScriptSirAnalysis()
    .extract({
      files: [...files].map(([path, bytes]) => ({ path, bytes })),
      origin: { repository: 'sample/release', revision: '7'.repeat(40) },
      startedAt: '2026-12-05T00:00:00.000Z',
    })
    .candidate();
  const recorded = await captureBranches(snapshot, files);
  const catalog = branchViews(recorded);
  const decision = [...catalog.entries.values()].find(
    (c) => c.result.expression === 'accepted > 0 && !settings.testMode',
  );
  if (!decision) throw Error('Missing release decision');
  const scene = callableScene(catalog, decision.result.ownerId);
  expect(decision.canvasLabel).toBe('Anything accepted and test mode off?');
  expect(decision.condition).toBe('accepted > 0 && !settings.testMode');
  expect(scene.data.columns.flat()[0]?.children?.map((item) => item.label)).toContain(
    'Anything accepted and test mode off?',
  );
  expect(decision.paths.map((path) => path.destination?.label)).toEqual([
    'Return “send”',
    'Return “hold”',
    'Return “hold”',
  ]);
  const selection = inlineChoices(scene.data, catalog, catalog.inspectionFor).get(
    decision.root.node.id,
  );
  if (!selection) throw Error('Missing callable placement');
  const held = selection.paths.flatMap(([edge], i) => (edge?.kind === 'false' ? [i] : []));
  const targets = new Set(held.map((i) => selection.paths[i]?.[0]?.target));
  const [target] = targets;
  if (!target || targets.size !== 1) throw Error('Expected one shared return');
  const fork = BranchAlternatives.forEdge(selection, target, held);
  expect(fork?.paths).toMatchObject([
    {
      title: 'Nothing accepted',
      detail: 'Test mode check skipped',
      description: 'accepted > 0 is false',
    },
    {
      title: 'Test mode enabled',
      detail: 'At least one accepted',
      description: 'accepted > 0 is true, then !settings.testMode is false',
    },
  ]);
  // A test with the same spelling at a different point must not borrow this reading.
  const result = decision.result;
  const stale = result.predicates?.map((p) => ({ ...p, pointId: 'stale' })) ?? [];
  for (const predicates of [[], stale]) {
    const unverified = { ...selection, branch: { ...decision, result: { ...result, predicates } } };
    const literal = BranchAlternatives.forEdge(unverified, target, held);
    expect(literal?.paths.map((p) => p.title)).toEqual([
      'accepted > 0 → false',
      '!settings.testMode → false',
    ]);
    expect(literal?.paths.map((p) => p.description)).toEqual(fork?.paths.map((p) => p.description));
  }
  for (const path of fork?.paths ?? []) {
    expect(path.witnesses).toEqual(selection.paths[path.index]?.[0]?.witnesses);
  }
});
