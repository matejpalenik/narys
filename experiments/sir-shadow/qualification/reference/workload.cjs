"use strict";
const { assert, worker } = require("./baseline/env.cjs");
const { RecordKinds: K } = worker("@narys/semantic-model/vocabulary");
const contextless = (s) => s.contexts.length === 0;
// All cases are chosen from the current input. No filenames, names or known IDs.
async function workload(s, visit) {
  const snapshotId = s.snapshotId;
  const ask = (kind, p = {}) => visit({ kind, snapshotId, ...p });
  const page = (scope, cursor, limit = 8) =>
    ask("page", { scope, limit, ...(cursor && { cursor }) });
  if (!contextless(s)) {
    const ctx = s.contexts.slice(0, 12).map((v) => v.id);
    await ask("contexts", { ids: [...ctx, ctx[0], "missing"] });
    const ids = s.records
      .filter((v) => v.contextId)
      .slice(0, 12)
      .map((v) => v.id);
    await ask("record", { ids });
    await ask("provenance", { subjectIds: ids, associationIds: [] });
    await ask("indexes", { ids });
    // A request without an explicit resolution context may legitimately fail.
    await page({ kind: "overview" });
    return;
  }
  const overview = await page({ kind: "overview" });
  const modules = await page({ kind: "modules" });
  assert.equal(overview.kind, "ready");
  assert.equal(modules.kind, "ready");
  let next = modules.value.nextCursor;
  const initial = next;
  for (let n = 0; next && n < 3; n++)
    next = (await page({ kind: "modules" }, next)).value?.nextCursor;
  for (const entry of overview.value.entries.slice(0, 3)) {
    for (const action of entry.destinations ?? []) await page(action);
  }
  for (const item of modules.value.entries.slice(0, 6)) {
    for (const kind of ["structure", "references"]) {
      const scope = { kind, anchorId: item.recordId },
        r = await page(scope);
      if (r.value?.nextCursor) await page(scope, r.value.nextCursor);
    }
  }
  const modulesSorted = s.records
    .filter((x) => x.kind === K.SourceModule)
    .sort((a, b) => a.id.localeCompare(b.id));
  const roots = new Set(),
    sizes = new Map(),
    types = new Map(),
    callHits = new Map(),
    matches = new Map(),
    examples = new Map();
  for (const r of s.records) {
    if (!examples.has(r.kind)) examples.set(r.kind, r.id);
    if (r.kind === K.TargetBinding) matches.set(r.id, r);
    if (!r.ownerId) continue;
    if (r.placement?.kind === "root") roots.add(r.ownerId);
    sizes.set(r.ownerId, (sizes.get(r.ownerId) ?? 0) + 1);
    if (!types.has(r.ownerId)) types.set(r.ownerId, new Set());
    types.get(r.ownerId).add(r.kind);
  }
  for (const c of s.records)
    if (c.kind === K.CallSite)
      for (const id of c.applicableBindingIds) {
        const b = matches.get(id);
        if (b?.referenceId === c.targetReferenceId)
          callHits.set(b.callableId, (callHits.get(b.callableId) ?? 0) + 1);
      }
  const targets = s.records
    .filter((r) => r.kind === K.Callable && roots.has(r.id))
    .map((r) => r.id)
    .sort((a, b) => sizes.get(a) - sizes.get(b) || a.localeCompare(b));
  const choices = new Set();
  if (targets.length) {
    for (const q of [0.1, 0.45, 0.75, 0.93, 0.97])
      choices.add(targets[Math.floor(q * targets.length)]);
    for (const kind of [
      K.Loop,
      K.MultiWaySelection,
      K.CollectionIteration,
      K.Decision,
    ]) {
      const id = targets.find(
        (a) => types.get(a).has(kind) && sizes.get(a) < 300,
      );
      if (id) choices.add(id);
    }
    for (const id of targets
      .filter(
        (a) => callHits.has(a) && sizes.get(a) < 250 && callHits.get(a) < 20,
      )
      .slice(-3))
      choices.add(id);
  }
  for (const targetId of choices) {
    await ask("body", { targetId });
    await ask("summary", { targetId });
    await ask("callers", { targetId });
  }
  for (const row of modulesSorted.slice(0, 3))
    await ask("architecture", { targetId: row.id });
  for (const r of s.records.filter((x) => x.kind === K.Operation).slice(0, 3))
    await page({ kind: "implementations", anchorId: r.id });
  for (const r of s.records
    .filter((x) =>
      [
        K.SqlDatabase.Table,
        K.SqlDatabase.NamedRelation,
        K.SqlDatabase.View,
      ].includes(x.kind),
    )
    .slice(0, 3))
    await ask("sql", { targetId: r.id });
  for (const r of s.records.filter((x) => x.kind === K.SourceModule).slice(-2))
    await page({ kind: "references", anchorId: r.id }, undefined, 2);
  const subjectIds = [...examples.values()];
  const associationIds = s.associations.slice(0, 20).map((a) => a.id);
  await ask("provenance", { subjectIds, associationIds });
  await ask("record", {
    ids: [
      ...subjectIds,
      ...subjectIds.slice(0, 3),
      "urn:narys:sir:record:" + "0".repeat(64),
    ],
  });
  await ask("indexes", { ids: subjectIds });
  if (initial) {
    for (const q of [
      { scope: { kind: "overview" }, limit: 8, cursor: initial },
      { scope: { kind: "modules" }, limit: 7, cursor: initial },
      { scope: { kind: "modules" }, limit: 8, cursor: initial + "!" },
    ]) {
      assert.equal((await ask("page", q)).kind, "failed");
    }
  }
  for (const q of [
    { scope: { kind: "modules" }, limit: 8, limits: { rows: 0 } },
    { scope: { kind: "modules" }, limit: 0 },
    {
      scope: { kind: "modules" },
      limit: 8,
      snapshotId: "urn:narys:sir:snapshot:" + "0".repeat(64),
    },
    { scope: { kind: "structure", anchorId: s.sourceRevisionId }, limit: 8 },
  ]) {
    assert.equal((await ask("page", q)).kind, "failed");
  }
}
module.exports = { workload };
