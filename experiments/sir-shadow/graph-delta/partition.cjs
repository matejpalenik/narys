'use strict';
const { assert, hash, M } = require('../qualification/reference/baseline/env.cjs');
const { all, at } = require('../qualification/reference/blocks.cjs');
const { publishedClaims } = require('../qualification/reference/bridge.cjs').terms();
const { mapBody } = require('../qualification/reference/baseline/codec.cjs');

// The only inverse field in the audited producer profile must remain
// wholly within a file body. All associations stay in the global check.
const body = new Set([
  'Sequence',
  'ControlPoint',
  'ControlFlowTransition',
  'Return',
  'WrittenCallTargetReference',
  'CallSite',
  'Evaluation',
  'Assignment',
  'Await',
  'TargetBinding',
  'GuardCondition',
  'Decision',
  'BranchRegion',
  'CollectionIteration',
  'Continue',
  'Throw',
  'MultiWaySelection',
  'Loop',
  'Break',
  'ExceptionBoundary',
  'CatchClause',
  'FinallyClause',
]);
const globalKinds = new Set([
  'SourceRevision',
  'SourceModule',
  'Callable',
  'OperationInput',
  'DeclaredOutcome',
  'TypeDeclaration',
  'ClassDeclaration',
  'InterfaceDeclaration',
  'WrittenModuleReference',
  'ModuleReferenceResolution',
  'TargetBinding',
  'Application',
  'Operation',
  'WrittenCallableReference',
  'backend.MountContext',
  'backend.RouteDeclaration',
  'backend.RouteRegistration',
  'nextjs_app_router.FrameworkRegistrationEvidence',
]);

// Pin the actual rule sources separately from runtime budgets. Session
// still checks the complete trusted installation (including JVM options)
// before and after each request.
const { fs, path } = require('../qualification/reference/baseline/env.cjs');
function ruleDigest() {
  const files = [];
  for (const root of ['packages/semantic-model/src', 'apps/worker/src/feature/semantic-model']) {
    for (const name of fs.readdirSync(root, { recursive: true }).sort())
      if (/\.(ts|java|json)$/.test(name))
        files.push([root, name, hash(fs.readFileSync(path.join(root, name)))]);
  }
  return hash(JSON.stringify(files));
}
const rules = ruleDigest();
function qualified(env, m) {
  return (
    env.ontology === '616bb2fa43903d35cf40bcda4e5f27dcb22ded6ade8203ede03f949b7a40b503' &&
    env.schema === '68202633a017cc6450aea40feb823b3f7e2567a32d90f89bc538474a9e159ccb' &&
    rules === '884de7f87cb99a107d27f740cd4a24d521e40b7b43bd2388bfb687baca96f4fc' &&
    !m.contexts &&
    m.ontology.modules.every((k) => ['software', 'backend', 'nextjs_app_router'].includes(k)) &&
    JSON.stringify(M.fields.filter((f) => f.inverse).map((f) => [f.path, f.kinds])) ===
      JSON.stringify([['regionId', ['ControlPoint']]])
  );
}

function atom(v, ref) {
  if (!Array.isArray(v)) return;
  if (v[0] === 'r') ref(v[1]);
  else if (v[0] === 'h') for (const part of v[1]) atom(part, ref);
  else assert.deepEqual(v, ['v']);
}
function references(r, ref) {
  if (r.identity) for (const v of r.identity.key) atom(v, ref);
  mapBody(r, ref, (v) => atom(v, ref));
}

// Compute the cut once per changed content vector. A gap and its
// assessment travel with their subject. An unclassified edge disables
// the optimization instead of inventing an endpoint.
function describe(db, p) {
  const rows = [...all(db, 'members', p.vectors.members)];
  assert.equal(rows.length, p.n);
  const local = (i) => {
    const row = rows[i];
    if (!Number.isInteger(i) || !body.has(row?.kind)) return false;
    return (
      row.kind !== 'TargetBinding' || rows[row.referenceId]?.kind !== 'WrittenCallableReference'
    );
  };
  const hidden = (i) => local(i) || (rows[i]?.kind === 'AnalysisGap' && local(rows[i].subjectId));
  const declarations = new Set(),
    external = new Set(),
    coverage = [];
  const remoteCitations = [];
  function cite(ref) {
    if (typeof ref === 'object') remoteCitations.push(ref);
  }
  let reason,
    spans = 0;
  const boundary = (ref) => {
    if (typeof ref === 'object') return; // checked below against the complete file roster
    if (hidden(ref)) reason = 'global reference into body';
    if (rows[ref]?.kind === 'SourceSpan') declarations.add(ref);
  };
  for (const [i, r] of rows.entries()) {
    if (r.kind === 'SourceSpan') {
      spans++;
      continue;
    }
    if (publishedClaims.has(r.kind)) r.evidenceIds.forEach(cite);
    if (hidden(i)) {
      if (r.placement?.kind === 'child' && !local(r.placement.parentId))
        reason = 'containment crosses cut';
      if (r.ownerId !== undefined && rows[r.ownerId]?.kind !== 'Callable')
        reason = 'nonlocal owner';
      if (r.kind === 'ControlPoint' && !local(r.regionId)) reason = 'inverse crosses cut';
      references(r, (ref) => {
        if (typeof ref === 'object') {
          if (
            r.kind !== 'TargetBinding' ||
            !(
              ref === r.callableId ||
              r.evidenceIds.includes(ref) ||
              (r.callableId?.s === ref.s && r.callableId.i === ref.i)
            )
          )
            reason = 'nonlocal body reference';
          else external.add(ref.s);
        } else if (!hidden(ref) && !['Callable', 'SourceSpan'].includes(rows[ref]?.kind)) {
          reason = 'unqualified body endpoint';
        }
      });
    } else {
      if (!globalKinds.has(r.kind) && r.kind !== 'AnalysisGap') reason = 'unqualified kind';
      declarations.add(i);
      references(r, boundary);
    }
  }
  for (const [a, support] of all(db, 'relations', p.vectors.relations)) {
    references(a, boundary);
    references(support, boundary);
    for (const entry of support.supports) entry.evidenceIds.forEach(cite);
  }
  let i = 0;
  for (const a of all(db, 'assessments', p.vectors.assessments)) {
    if (typeof a.subjectId === 'object') reason = 'nonlocal coverage';
    if (!hidden(a.subjectId)) {
      coverage.push(i);
      references(a, boundary);
    } else if (!a.gapIds.every(hidden)) reason = 'split assessment';
    i++;
  }
  return { declarations, external, coverage, reason, spans, remoteCitations };
}

const digest = (value) => hash(JSON.stringify(value));
function partitions(view, x, env, files, previous) {
  const { m, db } = view;
  if (!qualified(env, m)) return { full: 'unqualified policy' };
  const profile = digest([
    m.schemaVersion,
    m.ontology,
    m.workspaceRoots,
    m.producer,
    m.version,
    x.origin.revision.length,
  ]);
  const inputs = new Map(x.files.map((f) => [f.path, hash(f.bytes)]));
  const parts = new Map(),
    metrics = {
      classified: 0,
      owners: files.length,
      dependencies: 0,
      changed: 0,
      skippable: 0,
      indirect: 0,
      reused: 0,
    };
  for (const p of files) {
    const key = digest([p.content, p.vectors, p.evidence, inputs.get(p.path)]);
    const old = previous?.parts.get(p.s);
    const same = old?.key === key;
    const cut = same ? old.cut : describe(db, p);
    if (!same) metrics.classified += p.n;
    if (cut.reason) return { full: cut.reason };
    parts.set(p.s, { key, cut, extra: new Set(), cited: new Set() });
  }
  const active = new Set();
  for (const p of files) {
    for (const to of parts.get(p.s).cut.remoteCitations) parts.get(to.s).cited.add(to.i);
    for (const to of p.dependencies.values()) {
      metrics.dependencies++;
      const target = parts.get(to.s);
      assert(target, 'undefined target owner');
      if (!target.cut.declarations.has(to.i)) {
        const row = at(db, 'members', view.file(to.s).members, to.i);
        if (row.kind !== 'SourceSpan') return { full: 'incoming body reference' };
        target.extra.add(to.i);
      }
    }
  }
  for (const p of files) {
    const here = parts.get(p.s);
    here.shared = digest([here.extra, here.cited].map((set) => [...set].sort((a, b) => a - b)));
    const before = previous?.parts.get(p.s);
    if (before?.key !== here.key || before.shared !== here.shared) {
      metrics.changed++;
      active.add(p.s);
    } else if (
      [...here.cut.external].some((s) => previous.parts.get(s)?.key !== parts.get(s)?.key)
    ) {
      metrics.indirect++;
      active.add(p.s);
    } else {
      metrics.reused++;
      if (here.cut.declarations.size + here.extra.size < p.n) metrics.skippable++;
    }
  }
  const next = { profile, parts };
  if (profile !== previous?.profile)
    return { full: previous ? 'changed profile' : 'initial', next, metrics };
  if (!metrics.skippable) return { full: 'no reusable owner', next, metrics };
  return { active, next, metrics };
}
module.exports = { partitions, qualified, describe };
