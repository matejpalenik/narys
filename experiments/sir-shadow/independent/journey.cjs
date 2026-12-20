'use strict';
const { hash } = require('node:crypto');
const { app, assert } = require('../qualification/reference/baseline/env.cjs');
const { budget, wire, request } = require('../qualification/reference/requests.cjs');
const { checkSource } = require('../publication/citation.cjs');
const {
  ProjectionScopeError,
  ControlStructure,
  DirectCallers,
  BranchNavigation,
  WorkflowAccess,
  SqlAccess,
} = app('@narys/projection/engine');
const engines = {
  summary: ControlStructure,
  callers: DirectCallers,
  branch: BranchNavigation,
  workflow: WorkflowAccess,
  effects: SqlAccess,
};
const ordered = (k, v) =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(
        Object.keys(v)
          .sort()
          .map((key) => [key, v[key]]),
      )
    : v;
const digest = (value) => hash('sha256', JSON.stringify(value, ordered));

// Each arm obtains its own cursors, result handles and registered scenes.
// Compare the whole decoded scene/response. Exercise opaque handles locally.
async function journey(a, plan, source) {
  const { snapshotId, modules, revision, body, branch, selection, callee, samples, links } = plan;
  const { api, access, db } = a;
  const moduleCount = modules?.length ?? plan.moduleCount;
  const expectedOrder = modules ? digest(modules) : plan.order;
  const entries = [],
    errors = [];
  async function ask(label, fn, visible = (x) => x) {
    const start = performance.now(),
      control = budget({}),
      auth = a.permission(control);
    const item = { label };
    entries.push(item);
    a.reset?.();
    try {
      const answer = await fn(auth, control);
      assert(answer !== undefined, label + ' unavailable');
      item.hash = digest(visible(answer));
      item.status = answer.data?.status ?? answer.kind ?? 'served';
      return answer;
    } catch (e) {
      item.error = e.reason ?? e.code ?? e.name;
      errors.push({
        label,
        reason: item.error,
        message: e.message?.slice(0, 100),
        where: e.stack?.split('\n').find((l) => l.trim().startsWith('at ')),
      });
    } finally {
      item.ms = performance.now() - start;
      item.metrics = control.metrics();
      item.stats = a.stats?.();
      if (db.observed?.()) item.transport = db.observed();
    }
  }
  const page = (scope, cursor) =>
    ask(
      scope.kind,
      (auth) => api.overview(access, { scope, snapshotId, ...(cursor && { cursor }) }, auth),
      (value) => ({ ...value, nextCursor: !!value.nextCursor }),
    );
  const root = await page({ kind: 'overview' });
  if (root) assert.equal(root.revision, revision);
  const got = [];
  let cursor, first;
  do {
    const next = await page({ kind: 'modules' }, cursor);
    if (!next) break;
    assert.equal(next.snapshotId, snapshotId);
    for (const e of next.entries) got.push(e.recordId);
    assert(got.length <= moduleCount);
    cursor = next.nextCursor;
    first ??= cursor;
    assert(!cursor || next.entries.length > 0);
  } while (cursor);
  if (got.length === moduleCount) assert.equal(digest(got), expectedOrder);
  else errors.push({ label: 'modules', reason: 'incomplete' });
  if (first) await page({ kind: 'modules' }, first);
  for (const id of new Set([got[0], got.at(-1)]))
    if (id) {
      await page({ kind: 'structure', anchorId: id });
      await page({ kind: 'references', anchorId: id });
    }
  async function query(label, f) {
    return ask(label, async (auth, c) => {
      assert(await api.authorizeExactSnapshot(access, snapshotId, auth));
      const t = await db.resolve(access.workspaceId, snapshotId, c);
      assert.equal(t.kind, 'ready');
      const r = await db.read(t.value, c, (reader) => f(reader, c));
      assert(await api.authorizeExactSnapshot(access, snapshotId, auth));
      if (r.kind === 'failed') throw Object.assign(Error(r.reason), { reason: r.reason });
      return r;
    });
  }
  await query('records', async (r) => ({ kind: 'ready', value: await r.records(samples) }));
  await query('provenance', async (r) => ({
    kind: 'ready',
    value: await r.provenance({ subjectIds: samples.slice(0, 2), associationIds: links }),
  }));
  for (const [kind, id] of [
    ['callers', callee],
    ['summary', body],
    ['branch', branch],
    ['switch', selection],
    ['effects', plan.sql],
    ['workflow', body],
  ]) {
    if (id)
      await query(kind, (r, c) =>
        (engines[kind] ?? BranchNavigation).read(
          r,
          { targetId: id, snapshotId, context: { kind: 'contextless' } },
          c,
        ),
      );
  }
  const result = await ask(
    'body',
    (auth) => api.projectScoped(access, request(snapshotId, body, true), wire, auth),
    (r) =>
      r.kind === 'exact' ? { kind: r.kind, view: r.view } : { kind: r.kind, entries: r.entries },
  );
  if (result?.kind === 'exact' && result.view.kind === 'graph') {
    const v = result.view;
    const node = v.nodes.find((n) => n.identity === 'primary');
    const edges = v.edges.filter((e) => e.kind === 'control-flow');
    const edge = edges.find((e) => e.qualifier?.guardId) ?? edges[0];
    for (const [kind, pick, id] of [
      ['node', node, node?.primaryId],
      ['edge', edge, edge?.transitionId],
    ]) {
      if (!pick) continue;
      const r = await query(kind + '-record', async (f) => ({
        kind: 'ready',
        value: await f.records([id]),
      }));
      if (!r) continue;
      const rec = r.value[0];
      assert.equal(rec.id, id);
      const selection = {
        schemaVersion: result.schemaVersion,
        snapshotId,
        sceneId: v.sceneId,
        resultHandle: result.resultHandle,
        selection: { kind, id: pick.id },
      };
      const evidenceId = rec.evidenceIds[0];
      for (const section of ['overview', 'source']) {
        if (section === 'source' && !evidenceId) continue;
        const input = wire.inspectorRequest({
          ...selection,
          section,
          ...(section === 'source' && { citation: { kind: 'record', recordId: id }, evidenceId }),
        });
        const res = await ask(
          kind + '-' + section,
          (auth) => api.inspectScoped(access, input, wire, async () => undefined, auth),
          (r) => {
            assert.equal(r.resultId, result.resultId);
            const { resultId, ...content } = r;
            return content;
          },
        );
        if (section === 'source' && res) {
          assert.equal(res.data.location.id, evidenceId);
          assert.equal(res.data.location.revisionIdentifier, revision);
          if (source) checkSource(source, res.data);
        }
        if (section === 'overview' && res) {
          const stale = { ...input, sceneId: v.sceneId + '!' };
          const denied = await api
            .inspectScoped(access, stale, wire, async () => undefined, a.permission())
            .catch((e) => {
              if (!(e instanceof ProjectionScopeError)) throw e;
            });
          assert.equal(denied, undefined);
        }
      }
    }
  }
  return { entries, errors, moduleCount: got.length, first };
}
module.exports = { journey, digest };
