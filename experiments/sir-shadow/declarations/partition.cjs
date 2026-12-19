'use strict';
const { assert } = require('../qualification/reference/baseline/env.cjs');
const { all } = require('../qualification/reference/blocks.cjs');
const { adapt } = require('../receipts/adapter.cjs');
const { slot } = require('./store.cjs');

const terminal = new Set([
  'SourceModule',
  'Callable',
  'TypeDeclaration',
  'ClassDeclaration',
  'InterfaceDeclaration',
]);
const local = new Set([
  ...terminal,
  'OperationInput',
  'DeclaredOutcome',
  'AnalysisGap',
  'WrittenModuleReference',
  'ModuleReferenceResolution',
]);
const relations = new Set(['Declares', 'StructuralPart', 'CallableHasInput', 'CallableHasOutcome']);

// Classify in the body planner's existing pass, once per changed owner.
// The only short cuts are typed endpoints whose complete *local* closure
// is a set of source spans. Resolution chains never qualify.
function declarationGraph(db, p, rows, declarations, references) {
  const ends = new Map();
  let global = false;
  const modules = [];
  for (const i of declarations) {
    const r = rows[i];
    if (r.kind === 'SourceSpan') {
      ends.set(i, []);
      continue;
    }
    if (!local.has(r.kind) || r.facets?.length || r.extensions?.length) global = true;
    if (!terminal.has(r.kind)) continue;
    const support = new Set();
    let closed = true;
    references(r, (j) => {
      if (!Number.isInteger(j) || rows[j]?.kind !== 'SourceSpan') closed = false;
      else support.add(j);
    });
    if (r.kind === 'SourceModule') {
      // SHACL ModuleIdentity and ModuleKey apply even to hidden files.
      // Only local, independently reproduced paths may use the shortcut.
      const pinned =
        closed && support.size > 0 && [...support].every((j) => rows[j].path === p.path);
      modules.push(pinned ? p.path : null);
    }
    if (closed) ends.set(i, [...support]);
  }
  for (const [a, support] of all(db, 'relations', p.vectors.relations)) {
    // Retain every cross-file association and all specialized registration
    // obligations. Structural cycles confined to one owner stay together.
    if (!relations.has(a.kind)) global = true;
    for (const term of [a, support])
      references(term, (r) => {
        if (!Number.isInteger(r)) global = true;
      });
  }
  return { global, ends, modules };
}

const base = adapt(
  '../graph-delta/partition.cjs',
  [
    [
      'return { declarations, external, coverage, reason, spans, remoteCitations };',
      'return { declarations, external, coverage, reason, spans, remoteCitations, graph:reason?null:declarationGraph(db,p,rows,declarations,references) };',
    ],
    ["at(db, 'members', view.file(to.s).members, to.i)", 'slot(db, view.file(to.s).members, to.i)'],
    ['if (!metrics.skippable)', 'if (!metrics.reused)'],
  ],
  { declarationGraph, slot },
);

// Reopen changed owners, direct consumers of changed targets and all
// components connected by a nonterminal reference (including nextResolution).
// A shared SourceRevision is always present. Its identifier is rebound by
// the pinned decoder, so it must not connect every file into one component.
function select(plan, files, previous, primary) {
  const {
    next: { parts },
    metrics,
  } = plan;
  const headers = new Set([primary.s, ...plan.active]);
  const peers = new Map(),
    byKey = new Map();
  let joined = 0;
  function join(a, b) {
    if (!peers.has(a)) peers.set(a, new Set());
    peers.get(a).add(b);
  }
  for (const p of files) {
    byKey.set(p.s, p);
    const here = parts.get(p.s);
    if (here.cut.graph.global) headers.add(p.s);
    here.visible = new Set();
    for (const { s, i } of p.dependencies.values()) {
      const target = parts.get(s);
      if (previous.parts.get(s)?.key !== target.key) headers.add(p.s);
      if (s === primary.s && i === primary.i) continue;
      if (!target.cut.graph.ends.has(i) && !target.extra.has(i)) {
        join(p.s, s);
        join(s, p.s);
        joined++;
      }
    }
  }
  const seeds = headers.size;
  for (const s of headers) for (const peer of peers.get(s) ?? []) headers.add(peer);
  let ports = 0;
  for (const s of headers) {
    for (const to of byKey.get(s).dependencies.values()) {
      if (headers.has(to.s)) continue;
      const part = parts.get(to.s);
      const support = part.extra.has(to.i) ? [] : part.cut.graph.ends.get(to.i);
      assert(support, 'unclosed declaration reference');
      ports++;
      part.visible.add(to.i);
      for (const i of support) part.visible.add(i);
    }
  }
  Object.assign(metrics, { joined, propagated: headers.size - seeds, ports });
  return headers;
}
// Each generation has one pinned repository and revision. A path is
// the remaining component of the graph-wide module key.
function moduleCount(parts) {
  const paths = new Set();
  for (const { cut } of parts.values())
    for (const path of cut.graph.modules) {
      if (typeof path !== 'string' || !path || paths.has(path)) return null;
      paths.add(path);
    }
  return paths.size;
}
function partitions(view, x, env, files, previous) {
  const plan = base.partitions(view, x, env, files, previous);
  if (!plan.next) return plan;
  const { parts } = plan.next;
  const modules = moduleCount(parts);
  if (modules === null) return { full: 'ambiguous module scope' };
  plan.metrics.modules = modules;
  const headers = plan.full ? new Set(parts.keys()) : select(plan, files, previous, view.m.primary);
  plan.headers = headers;
  let declarations = 0,
    checked = 0,
    hiddenRelations = 0,
    hiddenAssessments = 0,
    endpoints = 0,
    ownersSkipped = 0;
  for (const p of files) {
    const part = parts.get(p.s);
    const count = part.cut.declarations.size + part.extra.size;
    declarations += count;
    if (headers.has(p.s)) checked += count;
    else {
      checked += part.visible.size;
      endpoints += part.visible.size;
      if (!part.visible.size) ownersSkipped++;
      hiddenRelations += p.vectors.relations[0];
      hiddenAssessments += part.cut.coverage.length;
    }
  }
  Object.assign(plan.metrics, {
    headers: headers.size,
    ownersSkipped,
    declarations,
    checked,
    endpoints,
    hiddenRelations,
    hiddenAssessments,
  });
  return plan;
}
module.exports = { partitions, select, moduleCount };
