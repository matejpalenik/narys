import { describe, expect, it } from 'vitest';
import { BranchNavigation, type BranchNavigationQuery } from '@narys/projection/engine';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import { StructureReadBudget } from '@narys/projection/structural-projection-read';
import { SirLocalOrigins } from '@narys/semantic-model/domain/sir-local-origins';
import type { Snapshot } from '@narys/semantic-model';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { TypeScriptLocalValues } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-local-values';

const path = 'src/inventory.ts';
const origin = { repository: 'example/inventory', revision: '8'.repeat(40) };
const bytes = Buffer.from(
  `// dépôt 📦
export async function inspect(batch: {entries: {sku: string}[]}) {
  const bins = await load();
  const slot = 8;
  for (const entry of batch.entries) {
    const slot = bins.find(b => b.key === entry.sku);
    if (!slot || !slot.accepts(entry.sku)) continue;
    switch (entry.sku) {case 'A': return slot;}
  }
}
function decide(limit: number) {
  let total = 0;
  total++;
  if (total > limit) return true;
}
function nested(limit: number) {
  return function inner() { if (limit) return 1; };
}
function copy(order: {paid:boolean}) {
  const current = order;
  if (current.paid) return current;
}
function tally(rows: boolean[]) {
  let count = 0;
  let other = 0;
  for (const row of rows) {
    if (!row) { other++; continue; }
    { let count = 2; count--; }
    count++;
  }
  switch (count) { case 0: return other; }
}
function replace(quick: boolean, flag: boolean) {
  let score = 1;
  score++;
  if (quick) { score = 9; return score; }
  score = 4;
  if (flag) ++score; else --score;
  switch (score) {case 1: return 1;}
  score = 8;
}
function captured() {
  let seen = 0;
  const change = () => seen++;
  change();
  if (seen) return true;
}
function safe(n: number) {
  try { n++; return true; }
  catch { if (n) return false; }
}
function reset(n: number) {
  n = 0;
  if (n === 0) return true;
}
function cleaned(n: number) {
  try { n++; } finally { audit(); }
  if (n) return true;
}
function logical(flag: boolean) {
  let items = 1;
  items--;
  if (flag && items > 0) return true;
}
function adjust(amount: number) {
  let total = 0;
  total += amount;
  total -= 1;
  if (total > 0) return true;
}
function unresolved() {
  let qty = 0;
  qty++;
  qty += missing;
  if (qty) return true;
}
function indirect() {
  let items = 1;
  items++;
  eval("items = 0");
  if (items) return true;
}
function outer() {
  let qty = 0;
  function reset() { (qty) = 0; }
  qty++;
  reset();
  if (qty) return true;
}
// Same shapes in an unrelated repository, without authored descriptions.
function ship(options: { previewOnly: boolean }, parcels: string[]) {
  let packed = 0;
  for (const parcel of parcels) {
    if (!parcel) continue;
    packed++;
  }
  if (packed > 0 && !options.previewOnly) return 'send';
  return 'hold';
}
function approve(item: { isReady: boolean } | undefined) {
  if (!item || !item.isReady) return 'wait';
  return 'go';
}
function unsafe(value: string | undefined, flag: boolean | undefined, count: number) {
  if (!value || !flag || count > 0) return 1;
  return 0;
}
function negative(options: {previewOnly: unknown}, reverse: boolean) {
  let packed = 0;
  packed++;
  if (reverse) packed--;
  if (packed > 0 && !options.previewOnly) return 1;
  return 0;
}
function nonzero() {
  let packed = -1;
  packed++;
  if (packed > 0) return 1;
}
function empty(items: string[], user: {length: number}) {
  if (items.length === 0 || user.length === 0) return 1;
  return 0;
}
function late(retryCount: number, maxRetries: number) {
  if (retryCount >= maxRetries) return 1;
}
function publish(status: string, note: string) {
  if (status !== 'ready' || !note.trim()) return 0;
  return 1;
}
function validated(record: any) {
  if (typeof record.name !== 'string' || !record.name.trim()) return 0;
}
function wrongSide(record: any) {
  if (typeof record.name === 'string' || !record.name.trim()) return 0;
}
function otherField(record: any) {
  if (typeof record.name !== 'string' || !record.alias.trim()) return 0;
}
function custom(value: {trim(): number}) {
  if (!value.trim()) return 0;
}
function repeated(settings: { enabled: boolean }) {
  if (settings.enabled && settings.enabled) return 1;
  return 0;
}
function optional(options: { active?: boolean }) {
  if (!options.active) return 0;
}
function shadowed() {
  let packed = 0;
  { let packed = 2; packed++; }
  if (packed > 0) return 1;
}
`.replaceAll('\n', '\r\n'),
);
const snapshot = new TypeScriptSirAnalysis()
  .extract({ origin, files: [{ path, bytes }], startedAt: '2026-12-05T00:00:00Z' })
  .candidate();
function values(input: Buffer | undefined) {
  return new SirLocalOrigins(
    {
      primary: origin,
      dependencies: [],
      source: { read: (_, file) => (file === path ? input : undefined) },
    },
    new TypeScriptLocalValues(),
  );
}
function query(
  name = 'inspect',
  kind: 'Decision' | 'MultiWaySelection' = 'Decision',
  expression?: string,
): BranchNavigationQuery {
  const owner = snapshot.records.find((r) => r.kind === 'Callable' && r.callableName === name);
  const target = snapshot.records.find(
    (r) =>
      r.kind === kind &&
      r.ownerId === owner?.id &&
      (!expression ||
        (r.kind === 'Decision' &&
          snapshot.records.some(
            (g) =>
              g.id === r.guardId && g.kind === 'GuardCondition' && g.guardExpression === expression,
          ))),
  );
  if (!target) throw Error('Missing fixture control ' + name);
  return { snapshotId: snapshot.snapshotId, targetId: target.id, context: { kind: 'contextless' } };
}
function project(selection = query(), s: Snapshot = snapshot) {
  return BranchNavigation.project(s, selection, values(bytes));
}
function read(selection = query(), s: Snapshot = snapshot, size = 10000000) {
  const budget = new StructureReadBudget({
    statements: 350,
    items: 60000,
    bytes: size,
    timeoutMs: 5000,
    rows: 16000,
  });
  return BranchNavigation.read(
    new InMemoryStructureFacts(s, budget),
    selection,
    budget,
    values(bytes),
  );
}
describe('Interpreting witnessed tests', () => {
  const request = () => query('ship', 'Decision', 'packed > 0 && !options.previewOnly');
  it('uses the exact guards, verified counter and typed flag without changing either path', async () => {
    const sel = request();
    const result = project(sel);
    expect(result.predicates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          reference: 'packed',
          test: { kind: 'positive-count' },
          positiveOn: 'true',
        }),
        expect.objectContaining({
          reference: 'options.previewOnly',
          test: { kind: 'boolean' },
          positiveOn: 'false',
        }),
      ]),
    );
    expect(result.predicates).toHaveLength(2);
    for (const fact of result.predicates ?? []) {
      const witnesses = result.paths
        .flatMap((path) => path.steps)
        .filter((step) => step.guardId === fact.guardId);
      expect(witnesses.length).toBeGreaterThan(0);
      expect(
        witnesses.every(
          (s) => s.sourceId === fact.pointId && s.guardExpression === fact.expression,
        ),
      ).toBe(true);
      const point = snapshot.records.find((r) => r.id === fact.pointId);
      expect(point?.evidenceIds).toEqual([fact.evidenceId]);
    }
    const basic = BranchNavigation.project(snapshot, sel);
    expect(result.paths).toEqual(basic.paths);
    expect(basic.predicates).toBeUndefined();
    expect(await read(sel)).toEqual({ kind: 'ready', value: result });
    expect(await read(sel, snapshot, 1)).toEqual({ kind: 'failed', reason: 'reader-limit' });
    expect(
      BranchNavigation.project(snapshot, sel, values(Buffer.from('different source'))).predicates,
    ).toBeUndefined();
    const write = result.references?.find((r) => r.name === 'packed')?.changes?.writes[0];
    if (!write) throw Error('Missing witness');
    const missing = {
      ...snapshot,
      records: snapshot.records.filter((r) => r.id !== write.recordId),
    };
    expect(project(sel, missing).predicates?.map((p) => p.test.kind)).toEqual(['boolean']);
  });
  it('keeps Boolean flags distinct from presence, array length, and numeric limits', async () => {
    const result = project(query('approve'));
    expect(result.predicates).toMatchObject([
      { reference: 'item', test: { kind: 'present' }, positiveOn: 'false' },
      { reference: 'item.isReady', test: { kind: 'boolean' }, positiveOn: 'false' },
    ]);
    expect(await read(query('approve'))).toEqual({ kind: 'ready', value: result });
    expect(project(query('empty')).predicates).toMatchObject([
      { reference: 'items.length', test: { kind: 'empty' } },
    ]);
    expect(project(query('late')).predicates).toMatchObject([
      { reference: 'retryCount', test: { kind: 'at-least', limit: 'maxRetries' } },
    ]);
  });
  it('recognizes strict literal comparisons and trimming strings, without guessing at user methods', () => {
    expect(project(query('publish')).predicates).toMatchObject([
      { reference: 'status', test: { kind: 'equals', value: 'ready' }, positiveOn: 'false' },
      { reference: 'note', test: { kind: 'blank' }, positiveOn: 'true' },
    ]);
    expect(project(query('validated')).predicates?.map((p) => p.test.kind)).toEqual([
      'type',
      'blank',
    ]);
    for (const owner of ['wrongSide', 'otherField']) {
      expect(project(query(owner)).predicates?.map((p) => p.test.kind)).toEqual(['type']);
    }
    expect(project(query('custom')).predicates).toBeUndefined();
  });
  it('separates repeated checks by operand and evidence, even for one field', () => {
    const { predicates } = project(query('repeated'));
    expect(predicates).toHaveLength(2);
    expect(new Set(predicates?.map((p) => p.pointId)).size).toBe(2);
    expect(new Set(predicates?.map((p) => p.evidenceId)).size).toBe(2);
  });
  it('does not assume a count, presence or a flag from syntax or spelling', () => {
    for (const name of ['unsafe', 'optional', 'shadowed', 'nonzero'])
      expect(project(query(name)).predicates, name).toBeUndefined();
    const sel = query('negative', 'Decision', 'packed > 0 && !options.previewOnly');
    expect(project(sel).predicates).toBeUndefined();
  });
});
describe('Local value origins', () => {
  it('traces an exact receiver, loop binding and input even with a shadowing declaration', async () => {
    const result = project();
    const refs = result.references ?? [];
    expect(refs.map((r) => r.name)).toEqual(['slot', 'entry.sku']);
    expect(refs.map((r) => r.steps.map((s) => [s.kind, s.name, s.line]))).toEqual([
      [
        ['initializer', 'bins', 3],
        ['initializer', 'slot', 6],
      ],
      [
        ['parameter', 'batch', 2],
        ['iteration', 'entry', 5],
      ],
    ]);
    expect(
      refs[0]?.uses.map((u) => bytes.subarray(u.startByte, u.endByteExclusive).toString()),
    ).toEqual(['slot', 'slot']);
    expect(
      refs[1]?.uses.map((u) => bytes.subarray(u.startByte, u.endByteExclusive).toString()),
    ).toEqual(['entry.sku']);
    expect(refs[1]?.field).toBe(true);
    expect(await read()).toEqual({ kind: 'ready', value: result });
    const sel = query('inspect', 'MultiWaySelection');
    expect(project(sel).references?.[0]?.steps).toEqual(refs[1]?.steps);
    expect(await read(sel)).toEqual({ kind: 'ready', value: project(sel) });
    expect(await read(sel, snapshot, 1)).toEqual({ kind: 'failed', reason: 'reader-limit' });
  });
  it('keeps declarations separate from current values and stops at callable boundaries', () => {
    expect(project(query('decide')).references?.map((r) => r.steps.map((s) => s.kind))).toEqual([
      ['declaration'],
      ['parameter'],
    ]);
    expect(project(query('inner')).references?.[0]?.steps).toEqual([]);
    expect(project(query('copy')).references?.[0]?.steps.map((s) => s.name)).toEqual([
      'order',
      'current',
    ]);
  });
  it('stops at the loop when the input relationship has no source evidence', async () => {
    const original = project();
    const association = snapshot.associations.find(
      (r) => r.kind === 'CallableHasInput' && r.sourceId === original.ownerId,
    );
    if (!association) throw new Error('Missing input relationship');
    const withoutInput = {
      ...snapshot,
      provenance: {
        ...snapshot.provenance,
        associations: snapshot.provenance.associations.map((a) =>
          a.associationId !== association.id
            ? a
            : {
                ...a,
                supports: a.supports.map((support) => ({ ...support, evidenceIds: [] })),
              },
        ),
      },
    };
    const result = project(query(), withoutInput);
    expect(result.references?.[1]).toMatchObject({
      partial: true,
      steps: [{ kind: 'iteration', name: 'entry' }],
    });
    expect(result.paths).toEqual(original.paths);
    expect(await read(query(), withoutInput)).toEqual({ kind: 'ready', value: result });
  });
  it('will not read a different revision or bind the same text from a different guard', () => {
    const sel = query();
    const unrelated = new SirLocalOrigins(
      {
        primary: { ...origin, repository: 'other/inventory' },
        dependencies: [],
        source: {
          read() {
            throw Error('wrong origin');
          },
        },
      },
      new TypeScriptLocalValues(),
    );
    expect(BranchNavigation.project(snapshot, sel, unrelated).references).toEqual([]);
    const guard = snapshot.records.find(
      (r) => r.kind === 'GuardCondition' && r.guardExpression === 'total > limit',
    );
    if (!guard) throw new Error('Missing test guard');
    const altered = {
      ...snapshot,
      records: snapshot.records.map((r) =>
        r.id === guard.id
          ? { ...r, guardExpression: '!slot || !slot.accepts(entry.sku)' }
          : r.id === sel.targetId
            ? { ...r, guardId: guard.id }
            : r,
      ),
    } as Snapshot;
    expect(project(sel, altered).references).toEqual([]);
  });
  it('binds only the reachable local update, with a successful route through the loop exit and a bypass', async () => {
    const sel = query('tally', 'MultiWaySelection');
    const result = project(sel);
    const ref = result.references?.[0];
    const change = ref?.changes?.writes[0];
    expect(ref?.changes?.writes).toMatchObject([{ kind: 'increment', line: 29 }]);
    if (!change) throw Error('Missing local increment');
    const transitions = snapshot.records.filter((r) => r.kind === 'ControlFlowTransition');
    const entry = change.entryTransitionIds.map((id) => transitions.find((t) => t.id === id));
    expect(entry.at(-1)?.targetId).toBe(change.recordId);
    expect(entry.map((e) => e?.transitionKind)).toContain('iteration-next');
    expect(entry.map((e) => e?.transitionKind)).not.toContain('continue');
    expect(change.toUse.map((e) => e.transitionKind)).toEqual(['normal', 'iteration-exhausted']);
    expect(change.toUse[0]?.sourceId).toBe(change.recordId);
    expect(change.toUse.at(-1)?.recordId).toBe(sel.targetId);
    expect(ref?.changes?.unchanged?.length).toBeGreaterThan(0);
    expect(
      ref?.changes?.continued?.some(
        (id) => transitions.find((t) => t.id === id)?.transitionKind === 'continue',
      ),
    ).toBe(true);
    expect(await read(sel)).toEqual({ kind: 'ready', value: result });
    for (const id of [change.recordId, change.toUse[0]?.id, change.toUse.at(-1)?.id]) {
      const bad = {
        ...snapshot,
        records: snapshot.records.map((r) => (r.id === id ? { ...r, evidenceIds: [] } : r)),
      } as Snapshot;
      const invalid = project(sel, bad);
      expect(invalid.references?.[0]?.changes?.writes ?? []).toEqual([]);
      expect(invalid.references?.[0]?.steps[0]?.kind).toBe('declaration');
      expect(await read(sel, bad)).toEqual({ kind: 'ready', value: invalid });
    }
  });
  it('stops at overwrites, respects exits and retains mutually exclusive updates', () => {
    const value = project(query('replace', 'MultiWaySelection')).references?.[0];
    const writes = value?.changes?.writes;
    expect(writes?.map((w) => w.kind)).toEqual(['assignment', 'increment', 'decrement']);
    expect(writes?.map((w) => w.line)).toEqual([37, 38, 38]);
    expect(value?.changes?.unchanged).toBeUndefined();
    expect(project(query('reset')).references?.[0]?.changes?.writes).toMatchObject([
      { kind: 'assignment' },
    ]);
  });
  it('targets the actual short-circuit test and excludes failed and captured writes', () => {
    const changes = project(query('logical')).references?.[1]?.changes;
    const update = changes?.writes[0];
    expect(update?.kind).toBe('decrement');
    expect(update?.toUse.map((t) => t.transitionKind)).toEqual(['normal', 'true', 'normal']);
    expect(project(query('captured')).references?.[0]?.changes).toBeUndefined();
    expect(project(query('safe')).references?.[0]?.changes?.writes ?? []).toEqual([]);
    const cleaned = project(query('cleaned')).references?.[0]?.changes;
    expect(
      cleaned?.writes[0]?.toUse
        .filter((e) => e.cleanup)
        .map((e) => [e.transitionKind, e.cleanup?.completionKind]),
    ).toEqual([
      ['finally-enter', 'normal'],
      ['finally-resume', 'normal'],
    ]);
    expect(cleaned?.unchanged).toBeUndefined();
  });
  it('links simple compound updates and stops at unresolved operands or untracked writes', async () => {
    const sel = query('adjust');
    const full = project(sel);
    const writes = full.references?.[0]?.changes?.writes;
    expect(writes?.map((w) => w.kind)).toEqual(['compound', 'compound']);
    expect(writes?.[0]?.toUse[0]?.targetId).toBe(writes?.[1]?.recordId);
    expect(await read(sel)).toEqual({ kind: 'ready', value: full });
    for (const name of ['unresolved', 'indirect', 'outer']) {
      const ref = project(query(name)).references?.[0];
      expect(ref?.steps[0]?.kind).toBe('declaration');
      expect(ref?.changes, name).toBeUndefined();
    }
  });
  it('refuses stale scopes and never substitutes another declaration for missing evidence', async () => {
    const sel = query();
    const slot = project().references?.[0]?.steps.at(-1);
    if (!slot) throw new Error('Missing local slot origin');
    const altered = {
      ...snapshot,
      records: snapshot.records.map((r) =>
        r.id === slot.recordId ? { ...r, evidenceIds: [] } : r,
      ),
    } as Snapshot;
    const result = project(sel, altered);
    expect(result.references?.[0]?.steps).toEqual([]);
    expect(result.references?.[1]?.steps).toHaveLength(2);
    expect(await read(sel, altered)).toEqual({ kind: 'ready', value: result });
    for (const input of [undefined, Buffer.concat([bytes, Buffer.from(' ')])]) {
      const missing = BranchNavigation.project(snapshot, sel, values(input));
      expect(missing.references ?? []).toEqual([]);
      expect(missing.paths).toEqual(project().paths);
    }
    expect(() => project({ ...sel, snapshotId: 'wrong' as Snapshot['snapshotId'] })).toThrow();
    expect(BranchNavigation.project(snapshot, sel).references).toBeUndefined();
  });
});
