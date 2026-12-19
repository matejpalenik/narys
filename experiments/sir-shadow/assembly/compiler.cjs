'use strict';
const { createRequire } = require('node:module');
const { worker, fs, assert, I, hash } = require('../qualification/reference/baseline/env.cjs');
const { ts, root } = require('../qualification/reference/bridge.cjs');
const { storeFor } = require('../qualification/reference/ledger.cjs');
const { TypeScriptBodyAnalysis } = worker(root + 'typescript-body-analysis.ts');
const { TypeScriptBodyCache } = worker(root + 'typescript-body-cache.ts');

// Compile only the pinned worker, never the acquired program. Keep the actual
// selection, syntax and symbol guards, compiler and all declaration barriers.
// The substitutions expose two constructors and count program construction.
function load() {
  const file = worker.resolve(root + 'typescript-sir-analysis.ts');
  let code = fs.readFileSync(file, 'utf8');
  for (const [from, to] of [
    ['new StructuralKnowledge(', 'new Sink('],
    ['new TypeScriptBodyAnalysis(', 'new Body('],
    [
      'const program = this.#program(files, project, links);',
      'tick(); const program = this.#program(files, project, links);',
    ],
  ]) {
    assert.equal(code.split(from).length, 2, 'compiler boundary moved');
    code = code.replace(from, to);
  }
  const out = ts.transpileModule(code, {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  assert.equal(out.diagnostics.length, 0);
  const bootstrap = new Function('exports', 'require', 'Sink', 'Body', 'tick', out.outputText);
  return (sink, cache) => {
    const api = {};
    bootstrap(
      api,
      createRequire(file),
      storeFor(sink),
      instrument(sink),
      () => sink.stats.programs++,
    );
    return new api.TypeScriptSirAnalysis(cache);
  };
}
const create = load();
const lanes = { records: 'members', associations: 'relations', coverage: 'assessments' };

// Consecutive runs preserve the exact order between files. Each body has
// separate runs so an unchanged body contributes just its descriptors.
class Segment {
  rows = new Map();
  tail = new Map();
  pages = [];
  constructor(sink) {
    this.sink = sink;
  }
  emit(kind, row) {
    const lane = lanes[kind];
    assert(lane, 'unsupported context');
    const { sink } = this;
    const owner = kind === 'records' ? row : sink.find(row.sourceId ?? row.subjectId);
    if (!owner && kind === 'associations' && this === sink.head) {
      // A declaration can refer to an application established after its routes.
      if (this.tail.has(lane)) this.seal(this.tail.get(lane));
      this.tail.delete(lane);
      this.pages.push({ lane, late: row });
      return;
    }
    assert(owner, 'missing emission owner');
    const span =
      owner.kind === 'SourceSpan'
        ? owner
        : owner.evidenceIds.length
          ? sink.find(owner.evidenceIds[0])
          : null;
    assert(span?.kind === 'SourceSpan' || !owner.evidenceIds.length, 'unknown primary evidence');
    const file = sink.scratch.file(span?.path ?? null);
    if (kind === 'records') {
      assert(
        !row.contextId &&
          !row.kind.startsWith('frontend.') &&
          !row.facets?.some((f) => f.kind.startsWith('frontend.')),
        'unsupported contextual or frontend record',
      );
      this.rows.set(row.id, row);
      sink.stats.emitted++;
    }
    let pending = this.tail.get(lane);
    if (!pending || pending.file !== file || pending.values.length >= 128) {
      if (pending) this.seal(pending);
      pending = { lane, file, values: [] };
      this.tail.set(lane, pending);
    }
    pending.values.push(row);
  }
  seal({ lane, file, values }) {
    const id = this.sink.scratch.store(values);
    // Browser resolution runs after body emission. Keep only the rows its
    // producer can look up, as addresses into compressed worker fragments.
    const lookups =
      lane === 'members' && this === this.sink.section
        ? values
            .filter(
              (r) =>
                r.kind === 'CallSite' || r.kind === 'TargetBinding' || r.kind === 'GuardCondition',
            )
            .map((r) => r.id)
        : [];
    this.pages.push({ lane, file, id, lookups });
  }
  finish() {
    for (const pending of this.tail.values()) this.seal(pending);
    this.tail.clear();
    return this.pages;
  }
}

// Current call resolution is essential even when local syntax is reusable.
// The producer also emits receiver spans during resolution. Compare their
// complete rows and keep the original insertion points on an exact match.
function instrument(sink) {
  return class {
    constructor(...args) {
      const [, , owner, , resolve, implementations, , sql] = args;
      assert.equal(implementations.size, 0, 'unsupported application context');
      const prior = sink.previous.get(owner);
      const visits = [];
      const observe = (node) => {
        const emitted = [];
        sink.receiver = emitted;
        let target;
        try {
          target = resolve(node);
        } finally {
          sink.receiver = null;
        }
        const statement = sql?.invocations.get(node);
        const accessor =
          target?.receiverEvidence !== undefined && sql?.accessors.has(target.callableId)
            ? sink.find(target.callableId)
            : null;
        visits.push([target ?? null, emitted, statement ?? null, accessor ?? null]);
        return target;
      };
      args[4] = observe;
      const real = new TypeScriptBodyAnalysis(...args);
      const save = () => {
        const pages = sink.section.finish();
        sink.install(owner, { witness: hash(JSON.stringify(visits)), pages });
      };
      this.analyze = (body) => {
        sink.start();
        const coverage = real.analyze(body);
        save();
        return coverage;
      };
      this.replay = (fragment, syntax, establish) => {
        sink.start();
        // This method is reached only through the actual BodyReplay.matches.
        if (prior) {
          sink.probe = true;
          for (const step of fragment.steps)
            if (step.data.kind === 'CallSite') observe(syntax.node(step.anchor));
          sink.probe = false;
          if (prior.witness === hash(JSON.stringify(visits))) {
            sink.stats.skipped++;
            sink.install(owner, prior);
            return;
          }
          visits.length = 0;
        }
        sink.stats.rebound++;
        real.replay(fragment, syntax, establish);
        save();
      };
    }
  };
}
class Emissions {
  names = new Set(['software']);
  bodies = new Map();
  tokens = new Map();
  pages = [];
  constructor(scratch, previous, stats) {
    this.scratch = scratch;
    this.previous = previous;
    this.stats = stats;
    this.head = new Segment(this);
  }
  references = new Map();
  find(id) {
    const value = this.section?.rows.get(id) ?? this.head.rows.get(id);
    if (value || !this.references.has(id)) return value;
    const row = this.scratch.read(this.references.get(id)).find((r) => r.id === id);
    assert(row, 'missing lookup row');
    return row;
  }
  emit(kind, v) {
    if (kind === 'module') {
      assert(!this.section, 'unexpected body ontology dependency');
      this.names.add(v);
      return;
    }
    if (this.receiver) {
      assert(kind === 'records' && v.kind === 'SourceSpan', 'unexpected receiver effect');
      this.receiver.push(v);
      if (this.probe) return;
    }
    (this.section ?? this.head).emit(kind, v);
  }
  flush() {
    for (const page of this.head.finish()) this.pages.push(page);
    this.head.pages = [];
  }
  start() {
    assert(!this.section);
    this.flush();
    this.section = new Segment(this);
  }
  install(owner, value) {
    assert(!this.bodies.has(owner), 'duplicate body owner');
    this.bodies.set(owner, value);
    for (const page of value.pages) {
      this.pages.push(page);
      for (const id of page.lookups) this.references.set(id, page.id);
      this.scratch.live.add(page.id);
    }
    this.section = null;
  }
}

function compile(x, cache, scratch, previous, stats) {
  const events = new Emissions(scratch, previous, stats);
  // Only private compiler keys use this namespace. No revision-independent
  // ID is a serving ID. The compact codec emits explicit binding slots.
  const origin = { repository: x.origin.repository, revision: hash('scratch-identity/1') };
  const compiler = create(events, cache);
  const sha = I.sha256;
  // Same typed cleanup-token preimages as the reference streaming producer.
  I.sha256 = function (value) {
    const h = sha.call(this, value);
    if (
      typeof value === 'string' &&
      value.startsWith('["urn:narys:sir:record:') &&
      value.length < 1024
    ) {
      const t = JSON.parse(value);
      if (
        t.length === 5 &&
        typeof t[3] === 'string' &&
        t[3].startsWith('urn:narys:sir:record:') &&
        (t[4] === null || /^[a-f0-9]{64}$/.test(t[4]))
      )
        events.tokens.set(h, t);
    }
    return h;
  };
  let meta;
  try {
    meta = compiler.extract({ ...x, origin });
  } finally {
    I.sha256 = sha;
  }
  events.flush();
  for (const p of events.pages)
    if (p.late) {
      const from = events.find(p.late.sourceId);
      assert(from, 'unresolved association source');
      p.file = scratch.file(from.evidenceIds.length ? events.find(from.evidenceIds[0]).path : null);
      p.id = scratch.store([p.late]);
      delete p.late;
    }
  const { built, reused, invalidated } = cache.statistics;
  assert.equal(events.bodies.size, built + reused);
  assert.equal(stats.skipped + stats.rebound, reused);
  Object.assign(stats, {
    built,
    invalidated,
    visited: events.bodies.size,
    header: events.head.rows.size,
  });
  return { meta, origin, pages: events.pages, bodies: events.bodies, tokens: events.tokens };
}
module.exports = { compile, TypeScriptBodyCache };
