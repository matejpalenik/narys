import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BranchNavigation,
  InlineBranches,
  type BranchNavigationQuery,
  type BranchNavigationResult,
} from '@narys/projection/engine';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import { StructureReadBudget } from '@narys/projection/structural-projection-read';
import { SirLocalOrigins } from '@narys/semantic-model/domain/sir-local-origins';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { TypeScriptLocalValues } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-local-values';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

const sample = new TypeScriptSirAnalysis()
  .extract({
    origin: { repository: 'example/parcels', revision: '6'.repeat(40) },
    startedAt: '2026-12-05T00:00:00Z',
    files: [
      {
        path: 'dispatch.ts',
        bytes: Buffer.from(`
    function mark(value: string) {return value;}
    export function send(mode: string, paid: boolean) {
      switch (mode) {
        case 'air':
        case 'express': mark('priority'); break;
        case 'hold': return 0;
        default: throw 'unknown';
      }
      if (paid) return 1;
      return 2;
    }
    export function allowed(a: boolean, b: boolean) {
      if (a && b) { mark('ok'); return 1; }
      return 0;
    }
    export function clean(stop: boolean) {
      try { if (stop) return 0; mark('work'); } finally { mark('cleanup'); }
      return 1;
    }
    export function rejected(flag:boolean) {
      try { if(flag) throw 'lost'; return 1; } catch { return 0; }
    }
    export function opaque(flag:boolean) {
      if(flag) return 1;
      with({}) { mark('unknown'); }
    }
    export function unreachable(flag:boolean) {return 0; if(flag) return 1;}
    export function check(failed:boolean) { if(failed) throw 'failed'; }
  `),
      },
    ],
  })
  .candidate();
const board = new SirSnapshotSchema().decode(
  readFileSync(
    new URL('../../../storybook/fixtures/taskboard/taskboard.draft4.sir.json', import.meta.url),
    'utf8',
  ),
);
function select(
  name: string,
  snapshot = sample,
  kind: 'MultiWaySelection' | 'Decision' = 'Decision',
): BranchNavigationQuery {
  const owner = snapshot.records.find((r) => r.kind === 'Callable' && r.descriptiveName === name);
  const target = snapshot.records.find((r) => r.kind === kind && r.ownerId === owner?.id);
  if (!target) throw Error('Missing branch in ' + name);
  return { snapshotId: snapshot.snapshotId, targetId: target.id, context: { kind: 'contextless' } };
}
async function read(
  query: BranchNavigationQuery,
  snapshot = sample,
  rows = 16000,
  origins?: SirLocalOrigins,
) {
  const budget = new StructureReadBudget({
    statements: 350,
    items: 60000,
    bytes: 10000000,
    timeoutMs: 5000,
    rows,
  });
  return BranchNavigation.read(
    new InMemoryStructureFacts(snapshot, budget),
    query,
    budget,
    origins,
  );
}
type Path = BranchNavigationResult['paths'][number];
function kinds(path?: Path) {
  return path?.steps.map((s) => s.transitionKind);
}
function lines(path: Path, snapshot = sample) {
  return path.steps.flatMap((step) => {
    const row = snapshot.records.find((r) => r.id === step.targetId);
    if (!row || row.kind === 'ControlPoint' || row.kind === 'Evaluation') return [];
    const location = snapshot.records.find((r) => r.id === row.evidenceIds[0]);
    return [row.kind + '@' + (location?.kind === 'SourceSpan' && location.startLine)];
  });
}
describe('branch navigation', () => {
  it('projects only witnessed inline hops and preserves separate cases at a shared action', async () => {
    const query = select('send', sample, 'MultiWaySelection');
    const bounded = await read(query);
    if (bounded.kind !== 'ready') throw Error('Missing scoped result');
    const result = bounded.value;
    const [path] = result.paths;
    const queue = path?.steps.find((s) => s.recordKind === 'CallSite')?.recordId;
    if (!path || !queue) throw Error('Missing shared call');
    const paid = select('send').targetId;
    const scope = {
      ...query,
      ownerId: result.ownerId,
      recordIds: new Set([query.targetId, queue, paid]),
    };
    const paths = InlineBranches.project(result, scope);
    const [air, express, hold, other] = paths;
    expect(air?.map((s) => [s.source, s.target])).toEqual([
      [query.targetId, queue],
      [queue, paid],
    ]);
    expect(air?.[0]?.witnesses).toEqual(result.paths[0]?.steps.slice(0, 3).map((s) => s.id));
    expect(air?.[0]?.caseExpression).toBe("'air'");
    expect(express?.[0]?.caseExpression).toBe("'express'");
    expect(air?.[1]).toEqual(express?.[1]);
    expect(air?.[1]?.kind).toBe('break');
    expect(hold).toEqual([]);
    expect(other).toEqual([]);
    const collapsed = InlineBranches.project(result, {
      ...scope,
      recordIds: new Set([query.targetId, paid]),
    });
    expect(collapsed[0]?.[0]?.witnesses).toEqual(result.paths[0]?.steps.map((s) => s.id));
    expect(collapsed[2]).toEqual([]);
    for (const change of [
      { targetId: paid },
      { ownerId: queue },
      { snapshotId: board.snapshotId },
      { context: { kind: 'selected' as const, ids: ['elsewhere'] } },
    ])
      expect(() => InlineBranches.project(result, { ...scope, ...change })).toThrow();
    for (const steps of [
      path.steps.filter((_, i) => i !== 1),
      path.steps.map((s) => ({ ...s, evidenceIds: [] })),
    ])
      expect(() =>
        InlineBranches.project({ ...result, paths: [{ ...path, steps }] }, scope),
      ).toThrow();
  });
  it('keeps an explicit exit point distinct from its enclosing sequence', () => {
    const query = select('check');
    const result = BranchNavigation.project(sample, query);
    const exit = result.paths.find((path) => path.stop === 'exit')?.steps.at(-1);
    if (exit?.recordKind !== 'Sequence' || exit.pointKind !== 'exit')
      throw Error('Missing implicit return');
    const recordIds = new Set([query.targetId, exit.targetId]);
    const routes = InlineBranches.project(result, { ...query, ownerId: result.ownerId, recordIds });
    expect(routes).toEqual([
      [],
      [{ source: query.targetId, target: exit.targetId, kind: 'false', witnesses: [exit.id] }],
    ]);
  });
  it('keeps the decisive guard and all short-circuit witnesses when hiding operands', () => {
    const query = select('allowed');
    const result = BranchNavigation.project(sample, query);
    const recordIds = new Set([
      query.targetId,
      ...result.paths.flatMap((p) =>
        p.steps.filter((s) => s.recordKind === 'Return').map((s) => s.recordId),
      ),
    ]);
    const routes = InlineBranches.project(result, { ...query, ownerId: result.ownerId, recordIds });
    expect(routes.map((links) => links[0]?.kind)).toEqual(['true', 'false', 'false']);
    expect(routes[1]?.[0]?.target).toEqual(routes[2]?.[0]?.target);
    expect(routes[1]?.[0]?.witnesses).not.toEqual(routes[2]?.[0]?.witnesses);
  });
  it('distinguishes shared cases, break, return and default throw, stopping at the next choice', async () => {
    const query = select('send', sample, 'MultiWaySelection');
    const result = BranchNavigation.project(sample, query);
    expect(result.incomplete).toBe(false);
    expect(result.paths).toHaveLength(4);
    const route = (label: string) => result.paths.find((p) => p.steps[0]?.caseExpression === label);
    expect(kinds(route("'air'"))).toEqual(['case', 'normal', 'normal', 'normal', 'break']);
    expect(kinds(route("'express'"))).toEqual(['case', 'normal', 'normal', 'break']);
    expect(route("'express'")?.steps.at(-1)?.recordId).toBe(select('send').targetId);
    expect(route("'air'")?.stop).toBe('choice');
    expect(route("'air'")?.steps.filter((s) => s.fallthrough)).toHaveLength(1);
    expect(route("'express'")?.steps.some((s) => s.fallthrough)).toBe(false);
    expect(route("'air'")?.destinationId).toBe(route("'express'")?.destinationId);
    expect(route("'air'")?.exceptions.map((e) => e.pointKind)).toEqual(['exception-exit']);
    expect(kinds(route("'hold'"))).toEqual(['case', 'normal', 'return']);
    expect(result.paths.find((p) => p.steps[0]?.transitionKind === 'default')?.stop).toBe(
      'exception-exit',
    );
    expect(await read(query)).toEqual({ kind: 'ready', value: result });
    expect(
      BranchNavigation.project({ ...sample, records: [...sample.records].reverse() }, query),
    ).toEqual(result);
  });
  it('retains the two different ways to bypass a short-circuited operand', () => {
    const result = BranchNavigation.project(sample, select('allowed'));
    expect(
      result.paths
        .map((p) =>
          p.steps
            .filter((s) => s.guardId)
            .map((s) => s.guardExpression + ' ' + s.transitionKind)
            .join(', '),
        )
        .sort(),
    ).toEqual(['a false', 'a true, b false', 'a true, b true']);
    expect(result.paths.map((p) => lines(p))).toEqual(
      expect.arrayContaining([['CallSite@14', 'Return@14'], ['Return@15']]),
    );
    for (const { steps, stop } of result.paths) {
      expect(stop).toBe('exit');
      steps.forEach((s, i) => {
        expect(s.evidenceIds.length).toBeGreaterThan(0);
        if (i) expect(s.sourceId).toBe(steps[i - 1]?.targetId);
      });
    }
  });
  it('matches cleanup tokens and distinguishes an explicit caught throw from an exceptional exit', () => {
    const paths = BranchNavigation.project(sample, select('clean')).paths;
    expect(paths).toHaveLength(2);
    for (const path of paths) {
      const token = path.steps.find((s) => s.transitionKind === 'finally-enter')?.cleanup?.token;
      expect(token).toBeTruthy();
      expect(path.steps.find((s) => s.transitionKind === 'finally-resume')?.cleanup?.token).toBe(
        token,
      );
      expect(lines(path).filter((s) => s.startsWith('Return'))).toEqual([
        path.steps[0]?.transitionKind === 'true' ? 'Return@18' : 'Return@19',
      ]);
    }
    const caught = BranchNavigation.project(sample, select('rejected')).paths.find(
      (p) => p.steps[0]?.transitionKind === 'true',
    );
    expect(caught?.steps.find((s) => s.transitionKind === 'throw')?.recordKind).toBe('CatchClause');
    expect(caught?.stop).toBe('exit');
  });
  it('keeps unsupported and unreachable statements visible without inventing paths', () => {
    for (const name of ['opaque', 'unreachable']) {
      const result = BranchNavigation.project(sample, select(name));
      expect(result.paths).toEqual([]);
      expect(result.incomplete).toBe(true);
      if (name === 'opaque') expect(result.gapIds.length).toBeGreaterThan(0);
    }
  });
  it('refuses a reversed outcome, missing guard support, foreign endpoints and illegal fallthrough', () => {
    const query = select('allowed');
    const result = BranchNavigation.project(sample, query);
    const yes = result.paths.find(
      (p) => p.steps.filter((s) => s.transitionKind === 'true').length === 2,
    );
    const branch = yes?.steps.findLast((s) => s.transitionKind === 'true');
    const transfer = yes?.steps.at(-1);
    if (!branch || !transfer) throw Error('Missing test witness');
    const foreign = BranchNavigation.project(sample, select('send')).ownerId;
    for (const defect of ['polarity', 'guard', 'owner', 'evidence', 'support', 'return']) {
      const altered = {
        ...sample,
        provenance: {
          ...sample.provenance,
          facts: sample.provenance.facts.filter(
            (f) => defect !== 'support' || f.subjectId !== branch.id,
          ),
        },
        records: sample.records.map((r) => {
          if (r.kind === 'ControlFlowTransition' && r.id === branch.id) {
            if (defect === 'polarity') return { ...r, transitionKind: 'false' as const };
            if (defect === 'evidence') return { ...r, evidenceIds: [] };
          }
          if (defect === 'guard' && r.id === branch.guardId) return { ...r, evidenceIds: [] };
          if (defect === 'owner' && r.id === branch.targetId && r.kind === 'ControlPoint')
            return { ...r, ownerId: foreign };
          if (defect === 'return' && r.id === transfer.id && r.kind === 'ControlFlowTransition')
            return { ...r, targetId: branch.targetId, transitionKind: 'normal' as const };
          return r;
        }),
      };
      const value = BranchNavigation.project(altered, query);
      expect(value.incomplete, defect).toBe(true);
      expect(
        value.paths.flatMap((p) => p.steps.map((s) => s.id)),
        defect,
      ).not.toContain(defect === 'return' ? transfer.id : branch.id);
      expect(
        value.paths.some((p) => p.steps[0]?.transitionKind === 'false' && p.stop === 'exit'),
      ).toBe(true);
    }
  });
  it('stops at a missing middle transition and preserves the other routes', async () => {
    const query = select('send', sample, 'MultiWaySelection');
    const full = BranchNavigation.project(sample, query);
    const step = full.paths
      .find((p) => p.steps[0]?.caseExpression === "'air'")
      ?.steps.find((s) => s.fallthrough);
    if (!step) throw Error('Missing fallthrough');
    const cut = { ...sample, records: sample.records.filter((r) => r.id !== step.id) };
    const value = BranchNavigation.project(cut, query);
    expect(await read(query, cut)).toEqual({ kind: 'ready', value });
    expect(value.incomplete).toBe(true);
    const halted = value.paths.find((p) => p.steps[0]?.caseExpression === "'air'");
    expect(halted?.stop).toBe('gap');
    expect(kinds(halted)).toEqual(['case']);
    expect(halted?.destinationId).not.toBe(step.targetId);
    expect(value.paths.find((p) => p.steps[0]?.caseExpression === "'express'")?.stop).toBe(
      'choice',
    );
  });
  it('rejects stale scopes, invalid anchors and exhausted reads', async () => {
    const query = select('allowed');
    expect(await read(query, sample, 1)).toEqual({ kind: 'failed', reason: 'reader-limit' });
    expect(await read({ ...query, snapshotId: board.snapshotId })).toEqual({
      kind: 'failed',
      reason: 'unavailable',
    });
    expect(await read({ ...query, targetId: sample.sourceRevisionId })).toEqual({
      kind: 'failed',
      reason: 'invalid-selection',
    });
    expect(await read({ ...query, context: { kind: 'selected', ids: ['unavailable'] } })).toEqual({
      kind: 'failed',
      reason: 'unknown-context',
    });
  });
  it('retains the unmatched switch lane, actual rejoin, iteration gap and both skip paths', async () => {
    const query = select('execute', board, 'MultiWaySelection');
    const result = BranchNavigation.project(board, query);
    expect(await read(query, board)).toEqual({ kind: 'ready', value: result });
    expect(result.incomplete).toBe(true);
    expect(result.gapIds).toHaveLength(1);
    expect(
      result.paths.map((p) => [
        p.steps[0]?.caseExpression ?? p.steps[0]?.transitionKind,
        ...lines(p, board),
      ]),
    ).toEqual(
      expect.arrayContaining([
        ["'COMPLETE'", 'CallSite@76', 'Break@77', 'CallSite@83', 'Assignment@84'],
        ["'REOPEN'", 'CallSite@79', 'Break@80', 'CallSite@83', 'Assignment@84'],
        ['case-unmatched', 'CallSite@83', 'Assignment@84'],
      ]),
    );
    expect(result.paths.every((p) => p.stop === 'loop')).toBe(true);
    for (const [label, expected] of [
      ['Missing task or invalid operation?', 'continue'],
      ['Changes to persist?', 'return'],
    ] as const) {
      const id = board.records.find(
        (r) => r.kind === 'Decision' && r.descriptiveName === label,
      )?.id;
      if (!id) throw Error('Missing decision');
      const target = { ...query, targetId: id };
      const value = BranchNavigation.project(board, target);
      expect(await read(target, board)).toEqual({ kind: 'ready', value });
      expect(value.paths).toHaveLength(3);
      if (expected === 'continue') {
        expect(value.paths.filter((p) => kinds(p)?.includes('continue'))).toHaveLength(2);
        expect(value.paths.find((p) => p.stop === 'choice')?.steps.at(-1)?.recordId).toBe(
          query.targetId,
        );
      } else {
        expect(value.paths.every((p) => kinds(p)?.at(-1) === 'return')).toBe(true);
        expect(value.paths.filter((p) => lines(p, board).includes('Await@88'))).toHaveLength(1);
        const saving = value.paths.find((p) => lines(p, board).includes('Await@88'));
        const renamed = {
          ...board,
          records: board.records.map((r) =>
            r.kind === 'CallSite' ? { ...r, descriptiveName: 'same name' } : r,
          ),
        };
        expect(board.records.find((r) => r.id === saving?.destinationId)?.descriptiveName).toBe(
          'Save changed tasks',
        );
        expect(BranchNavigation.project(renamed, target)).toEqual(value);
      }
    }
  });
  it('witnesses the update and the two bypasses before the save test independently of its outcome', async () => {
    const revision = board.records.find(
      (r) => r.kind === 'SourceRevision' && r.id === board.sourceRevisionId,
    );
    const guard = board.records.find(
      (r) =>
        r.kind === 'GuardCondition' && r.guardExpression === 'processed > 0 && !command.dryRun',
    );
    const target = board.records.find((r) => r.kind === 'Decision' && r.guardId === guard?.id);
    if (revision?.kind !== 'SourceRevision' || !guard || !target)
      throw Error('Missing fixture guard');
    const bytes = readFileSync(
      new URL('../../../storybook/fixtures/taskboard/src/tasks.ts', import.meta.url),
    );
    const origins = new SirLocalOrigins(
      {
        primary: {
          repository: revision.repositoryIdentifier,
          revision: revision.revisionIdentifier,
        },
        dependencies: [],
        source: { read: (_, path) => (path === 'src/tasks.ts' ? bytes : undefined) },
      },
      new TypeScriptLocalValues(),
    );
    const query = {
      snapshotId: board.snapshotId,
      targetId: target.id,
      context: { kind: 'contextless' },
    } as const;
    const value = BranchNavigation.project(board, query, origins);
    expect(await read(query, board, 16000, origins)).toEqual({ kind: 'ready', value });
    expect(value.predicates).toMatchObject([
      { reference: 'processed', test: { kind: 'positive-count' }, positiveOn: 'true' },
      { reference: 'command.dryRun', test: { kind: 'boolean' }, positiveOn: 'false' },
    ]);
    const ref = value.references?.find((r) => r.name === 'processed');
    expect(ref?.steps).toMatchObject([{ kind: 'declaration', line: 64 }]);
    expect(ref?.changes).toMatchObject({
      readExpression: 'processed > 0',
      writes: [
        {
          kind: 'increment',
          line: 84,
          loopExit: { expression: 'command.operations', repeats: true },
        },
      ],
    });
    const write = ref?.changes?.writes[0];
    if (!write) throw Error('Missing update');
    const index = new Map(
      board.records.filter((r) => r.kind === 'ControlFlowTransition').map((r) => [r.id, r]),
    );
    const trace = (ids: typeof write.entryTransitionIds) =>
      ids.map((id, i) => {
        const t = index.get(id);
        if (!t?.evidenceIds.length) throw Error('Missing witness');
        const previous = ids[i - 1];
        if (previous) expect(t.sourceId).toBe(index.get(previous)?.targetId);
        return t;
      });
    const route = trace([...write.entryTransitionIds, ...write.toUse.map((s) => s.id)]);
    expect(route.at(-3)?.sourceId).toBe(write.recordId);
    expect(route.slice(-3).map((t) => t.transitionKind)).toEqual([
      'normal',
      'iteration-exhausted',
      'normal',
    ]);
    expect(route.some((t) => t.transitionKind === 'iteration-next')).toBe(true);
    expect(route.some((t) => t.transitionKind === 'continue')).toBe(false);
    const test = route.at(-1)?.targetId;
    expect(value.paths.every((path) => path.steps[0]?.sourceId === test)).toBe(true);
    for (const [ids, skip] of [
      [ref?.changes?.unchanged, false],
      [ref?.changes?.continued, true],
    ] as const) {
      const bypass = trace(ids ?? []);
      expect(bypass.at(-1)?.targetId).toBe(test);
      expect(bypass.some((t) => t.sourceId === write.recordId)).toBe(false);
      expect(bypass.some((t) => t.transitionKind === 'continue')).toBe(skip);
      expect(bypass.some((t) => t.transitionKind === 'iteration-next')).toBe(skip);
    }
    const save = value.paths.filter((p) => lines(p, board).includes('Await@88'));
    expect(save).toHaveLength(1);
    expect(
      save[0]?.steps
        .filter((s) => s.guardExpression)
        .map((s) => [s.guardExpression, s.transitionKind]),
    ).toEqual([
      ['processed > 0', 'true'],
      ['!command.dryRun', 'true'],
    ]);
  });
});
