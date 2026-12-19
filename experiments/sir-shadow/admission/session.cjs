'use strict';
const { DatabaseSync } = require('node:sqlite');
const {
  fs,
  path,
  hash,
  worker,
  assert,
  I,
} = require('../qualification/reference/baseline/env.cjs');
const { readNative } = require('../qualification/reference/receipt.cjs');
const { open } = require('../qualification/reference/reader.cjs');
const { scope } = require('../qualification/reference/identity.cjs');
const { binding } = require('../qualification/reference/binding.cjs');
const { release, plan } = require('../reuse/scope.cjs');
const { Scratch } = require('../assembly/scratch.cjs');
const { check } = require('./native.cjs');
const { verify } = require('./indexes.cjs');
const { TypeScriptBodyCache } = worker(
  './src/feature/semantic-model/infrastructure/analysis/typescript-body-cache.ts',
);
const { JenaSirOntology } = worker(
  './src/feature/semantic-model/infrastructure/ontology/jena-sir-ontology.ts',
);
const { CanonicalExtractionComponents } = worker(
  './src/feature/architecture/infrastructure/analysis/canonical-extraction-components.ts',
);

function code() {
  const files = [
    './session',
    './indexes',
    './native',
    '../assembly/edges',
    '../assembly/layout',
    '../assembly/scratch',
  ];
  return hash(
    JSON.stringify(files.map((file) => hash(fs.readFileSync(require.resolve(file + '.cjs'))))),
  );
}
const version = code();
async function environment() {
  const current = await release();
  assert.equal(code(), version, 'changed checker');
  return { ...current, adapter: hash(JSON.stringify([current.adapter, version])) };
}

// A read-only batch is a premise. A new archive, external write or new
// policy must start a new generation even if the latest roots still match.
function stamp(file, db) {
  const { dev, ino, size, ctimeNs, mtimeNs } = fs.statSync(file, { bigint: true });
  return [
    dev,
    ino,
    size,
    ctimeNs,
    mtimeNs,
    db.prepare('PRAGMA data_version').get().data_version,
  ].join('/');
}
function bytes(dir) {
  return fs
    .readdirSync(dir, { recursive: true })
    .reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0);
}

class Session {
  #options;
  #cold;
  #policy;
  #db;
  #file;
  #stamp;
  #env;
  #state;
  #next = 0;
  #busy = false;
  #closed = false;
  constructor(options) {
    const { dir, workspace, generation, cold = false } = options;
    this.#options = { ...options };
    this.#policy = Object.freeze({
      workspace,
      generation,
      resolution: 'pinned-inputs-only/1',
      producer: 'deterministic-typescript/1',
      validation: 'private-native/1',
    });
    this.#file = path.join(dir, 'blocks.sqlite');
    this.#db = new DatabaseSync(this.#file, { readOnly: true });
    this.#stamp = stamp(this.#file, this.#db);
    this.#cold = cold;
  }
  #reset() {
    const state = this.#state;
    this.#state = undefined;
    if (state) {
      JenaSirOntology.release(state.scope);
      state.scratch.close();
    }
  }
  close() {
    assert(!this.#busy, 'busy');
    if (this.#closed) return;
    this.#closed = true;
    this.#reset();
    this.#db.close();
  }
  async validate(index, input, signal) {
    assert(!this.#closed && !this.#busy, 'busy or closed');
    this.#busy = true;
    try {
      const answer = await this.#attempt(index, input, signal);
      this.#next++;
      if (this.#cold) this.#reset();
      return answer;
    } catch (error) {
      this.#busy = false;
      this.close();
      throw error;
    } finally {
      this.#busy = false;
    }
  }
  async #attempt(index, input, signal) {
    assert.equal(index, this.#next, 'noncontiguous input');
    const { dir, scratch, authorize } = this.#options;
    const marks = {};
    let t = performance.now();
    const mark = (key) => {
      const now = performance.now();
      marks[key] = now - t;
      t = now;
    };
    const guard = () => {
      signal?.throwIfAborted();
      const allow = (origin) =>
        assert(authorize({ ...origin }, { ...this.#policy }) === true, 'access denied');
      allow(input.origin);
      const state = this.#state;
      if (state?.origin) allow(state.origin);
      if (state?.basis && state.basis !== state.origin) allow(state.basis);
      assert.equal(stamp(this.#file, this.#db), this.#stamp, 'batch changed');
    };
    guard();
    const x = structuredClone(input);
    const env = await environment();
    if (this.#env) assert.deepEqual(env, this.#env, 'release changed');
    this.#env = env;
    const planned = plan(x, env, this.#policy);
    assert(planned, 'unsupported input');
    const { problem } = planned;
    const repository = x.origin.repository;
    guard();
    assert.deepEqual(plan(input, env, this.#policy), planned, 'input changed');
    const state = (this.#state ??= {
      scope: Object.freeze({ repository }),
      cache: new TypeScriptBodyCache(),
      files: [],
      cold: this.#cold,
      scratch: new Scratch(path.join(scratch, 'contributions-' + index + '.sqlite')),
    });
    assert.equal(state.scope.repository, repository, 'different repository');
    const view = open(dir, index, { privateView: true, maxMemo: 32768 });
    const folder = fs.mkdtempSync(path.join(scratch, 'check-'));
    try {
      view.db.db.exec('BEGIN');
      const native = readNative(view.db, index);
      const pin = binding(native, index);
      assert.equal(view.root, native.root);
      assert.deepEqual(view.origin, x.origin);
      assert.equal(native.run.startedAt, x.startedAt);
      assert(
        !view.db.db.prepare("SELECT 1 FROM sqlite_schema WHERE name='native_grants'").get(),
        'expected isolated staging',
      );
      const match = state.problem === problem;
      const identity = {
        index,
        revision: x.origin.revision,
        inputScope: scope(x),
        root: native.root,
        indexRoot: native.indexRoot,
        binding: pin,
      };
      mark('plan');
      let outcome;
      if (match) {
        assert.equal(native.root, state.prior.root, 'different content on hit');
        assert.equal(native.indexRoot, state.prior.indexRoot, 'different index on hit');
        assert.deepEqual(
          native.run,
          { ...state.prior.run, startedAt: x.startedAt },
          'different metadata on hit',
        );
        // A rebind is eligible to reuse the checked content only. Both
        // revision-dependent digests still belong to separate export.
        outcome = { kind: 'rebind', basis: state.basis.revision };
      } else {
        const result = check(
          view,
          x,
          folder,
          state.cache,
          native.indexRoot,
          (...args) => verify(...args, state),
          mark,
        );
        const { proof, metrics } = result;
        guard();
        global.gc?.();
        state.components ??= await CanonicalExtractionComponents.load(process.cwd());
        const { ontology } = state.components.admission({
          jena: process.env.NARYS_JENA_BIN,
          validationScope: state.scope,
          signal,
        });
        mark('prepared');
        await ontology.verifyGraph(result.graph);
        mark('ontology');
        const { checks, shapeChecks, graphChecks } = ontology;
        assert(checks && shapeChecks);
        const queries = [...checks.executed, ...checks.reused].sort();
        assert.equal(new Set(queries).size, queries.length);
        outcome = {
          kind: 'checked',
          proof,
          metrics: {
            ...metrics,
            queries: {
              executed: checks.executed.length,
              reused: checks.reused.length,
              roster: hash(I.serialize(queries)),
            },
            shapes: shapeChecks,
            graph: graphChecks ?? null,
          },
        };
      }
      assert.deepEqual(await environment(), env, 'release changed');
      guard();
      assert.deepEqual(plan(x, env, this.#policy), planned, 'copy changed');
      assert.deepEqual(plan(input, env, this.#policy), planned, 'input changed');
      assert.equal(binding(readNative(view.db, index), index), pin, 'stale binding');
      const size = bytes(scratch);
      mark('finish');
      state.prior = native;
      state.problem = problem;
      state.origin = x.origin;
      if (!match) state.basis = x.origin;
      return { ...identity, ...outcome, marks, scratchBytes: size, reads: view.db.reads };
    } finally {
      view.db.close();
      fs.rmSync(folder, { recursive: true });
    }
  }
}
module.exports = { Session };
