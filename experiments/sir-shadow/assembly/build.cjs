'use strict';
const { fs, assert, path, hash } = require('../qualification/reference/baseline/env.cjs');
const { pack, footprint } = require('../qualification/reference/baseline/store.cjs');
const { Blocks } = require('../qualification/reference/blocks.cjs');
const { ledger } = require('../qualification/reference/directory.cjs');
const { readNative } = require('../qualification/reference/receipt.cjs');
const { assemble } = require('../qualification/reference/activate.cjs');
const { plan } = require('../reuse/scope.cjs');
const { compile, TypeScriptBodyCache } = require('./compiler.cjs');
const { compose } = require('./compose.cjs');
const { Scratch } = require('./scratch.cjs');

const parts = ['compiler', 'scratch', 'compose', 'edges', 'layout', 'build'];
const adapter = hash(
  JSON.stringify(parts.map((p) => hash(fs.readFileSync(path.join(__dirname, p + '.cjs'))))),
);
const sum = (db, k) => Object.values(db.counts).reduce((a, v) => a + v[k], 0);
const bytes = (f) => (fs.existsSync(f) ? fs.statSync(f).size : 0);

// One process-local authorized generation. Staged rows are never admitted.
// No cold oracle, grant or target root is an argument to this writer.
class Builder {
  #cache = new TypeScriptBodyCache();
  #last;
  #scratch;
  #closed = false;
  #busy = false;
  #environment;
  #policy;
  #options;
  #release;
  constructor(folder, options) {
    this.#options = options;
    const { environment, workspace, generation } = options;
    this.#release = JSON.stringify(environment);
    this.#environment = Object.freeze({
      ...environment,
      adapter: hash(JSON.stringify([environment.adapter, adapter])),
    });
    this.#policy = Object.freeze({
      workspace,
      generation,
      resolution: 'pinned-inputs-only/1',
      producer: 'deterministic-typescript/1',
      validation: 'unadmitted/1',
    });
    this.dir = path.join(folder, 'archive');
    fs.mkdirSync(this.dir, { mode: 0o700 });
    this.staging = path.join(folder, 'scratch.sqlite');
    this.edgeFile = path.join(folder, 'edges.sqlite');
    assert(!fs.existsSync(this.staging) && !fs.existsSync(this.edgeFile), 'reused worker');
    this.#scratch = new Scratch(this.staging);
  }
  close() {
    assert(!this.#busy, 'busy');
    if (this.#closed) return;
    this.#closed = true;
    this.#scratch.close();
    this.#last = this.#cache = undefined;
  }
  add(input) {
    assert(!this.#busy && !this.#closed, 'busy or closed');
    this.#busy = true;
    try {
      return this.#run(input);
    } catch (e) {
      this.#busy = false;
      this.close();
      throw e;
    } finally {
      this.#busy = false;
    }
  }
  #run(input) {
    const t = performance.now(),
      cpu = process.cpuUsage();
    const previous = this.#last;
    const check = () => {
      const opt = this.#options;
      assert.equal(JSON.stringify(opt.environment), this.#release, 'changed release');
      assert(
        opt.workspace === this.#policy.workspace && opt.generation === this.#policy.generation,
        'changed policy',
      );
      if (previous) {
        assert.equal(previous.origin.repository, input.origin.repository, 'different repository');
        assert(opt.authorize({ ...previous.origin }, this.#policy) === true, 'prior denied');
        if (previous.basis.revision !== previous.origin.revision)
          assert(opt.authorize({ ...previous.basis }, this.#policy) === true, 'basis denied');
      }
      assert(opt.authorize({ ...input.origin }, this.#policy) === true, 'access denied');
    };
    check();
    const x = structuredClone(input);
    const current = plan(x, this.#environment, this.#policy);
    assert(current, 'unsupported input');
    const index = (previous?.index ?? -1) + 1;
    const reuse = previous?.problem === current.problem;
    const stats = {
      index,
      revision: x.origin.revision,
      reuse,
      programs: 0,
      visited: 0,
      built: 0,
      skipped: 0,
      rebound: 0,
      emitted: 0,
      recounted: 0,
      encoded: 0,
      verified: 0,
      excerpts: 0,
      retained: 0,
      removed: 0,
      edgeFiles: 0,
      contributions: 0,
    };
    const db = new Blocks(this.dir, true);
    const stage = this.#scratch;
    let state, edgeBytes;
    try {
      db.begin();
      db.db.exec('CREATE TABLE IF NOT EXISTS revisions(n INTEGER PRIMARY KEY,b BLOB NOT NULL)');
      const table = ledger(db, true);
      assert.equal(db.db.prepare('SELECT count(*) n FROM revisions').get().n, index);
      const prior = previous && readNative(db, index - 1);
      if (previous) {
        assert.equal(prior.root, previous.root, 'stale content');
        assert.equal(prior.indexRoot, previous.indexRoot, 'stale index');
        assert.equal(prior.revision, previous.origin.revision, 'stale revision');
        assert.deepEqual(prior.run, previous.run, 'stale producer');
      }
      stats.planMs = performance.now() - t;
      if (reuse) {
        state = { ...previous, run: { ...prior.run, startedAt: x.startedAt } };
      } else {
        stage.db.exec('BEGIN');
        const started = performance.now();
        const result = compile(x, this.#cache, stage, previous?.bodies ?? new Map(), stats);
        const compiled = performance.now();
        stats.compileMs = compiled - started;
        const { root, m, files } = compose(
          db,
          stage,
          x,
          result,
          previous?.files ?? [],
          stats,
          this.edgeFile,
        );
        edgeBytes = bytes(this.edgeFile);
        const built = performance.now();
        stats.composeMs = built - compiled;
        stats.contentBlocks = sum(db, 'added');
        let indexRoot = table.lookup(root);
        const work = {
          changedFiles: 0,
          touched: 0,
          records: 0,
          relations: 0,
          coverage: 0,
          pages: 0,
        };
        if (!indexRoot) {
          indexRoot = assemble(db, { db, m, root }, prior?.idx, work);
          table.insert(root, indexRoot);
        }

        stats.postings = work;
        stats.indexMs = performance.now() - built;
        stats.indexBlocks = sum(db, 'added') - stats.contentBlocks;
        stage.finish();
        state = {
          root,
          indexRoot,
          run: result.meta.run,
          files,
          bodies: result.bodies,
          basis: x.origin,
        };
      }
      const { root, indexRoot, run } = state;
      const row = [3, root, x.origin.revision, indexRoot, run];
      db.db.prepare('INSERT INTO revisions VALUES(?,?)').run(index, pack(row));
      const saved = readNative(db, index);
      assert.equal(saved.root, root);
      assert.equal(saved.indexRoot, indexRoot);
      check();
      assert.deepEqual(plan(input, this.#environment, this.#policy), current, 'changed input');
      db.commit();
      this.#last = { ...state, index, origin: x.origin, problem: current.problem };
      Object.assign(stats, {
        root,
        indexRoot,
        blocks: sum(db, 'added'),
        payloadBytes: sum(db, 'bytes'),
        reads: db.reads,
      });
    } finally {
      db.close();
      if (fs.existsSync(this.edgeFile)) fs.unlinkSync(this.edgeFile);
    }
    const used = process.cpuUsage(cpu);
    return {
      ...stats,
      ms: performance.now() - t,
      cpuMs: (used.user + used.system) / 1000,
      peakKiB: process.resourceUsage().maxRSS,
      archiveBytes: footprint(this.dir).size,
      stageBytes: bytes(this.staging),
      edgeBytes: edgeBytes ?? 0,
    };
  }
}
module.exports = { Builder };
