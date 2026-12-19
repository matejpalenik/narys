'use strict';
const { worker, assert, fs, hash } = require('../qualification/reference/baseline/env.cjs');
const { acquired } = require('../qualification/reference/identity.cjs');
const { reuse } = require('../reuse/reuse.cjs');
const { verifyRanges } = require('./evidence.cjs');
const { CanonicalExtractionComponents } = worker(
  './src/feature/architecture/infrastructure/analysis/canonical-extraction-components.ts',
);
const { TypeScriptBodyCache } = worker(
  './src/feature/semantic-model/infrastructure/analysis/typescript-body-cache.ts',
);
const { JenaSirOntology } = worker(
  './src/feature/semantic-model/infrastructure/ontology/jena-sir-ontology.ts',
);
const { SirDraftSchema } = worker(
  '@narys/semantic-model/infrastructure/serialization/sir-draft-schema',
);
const { SirSnapshot } = worker('@narys/semantic-model/domain/sir-snapshot');

const adapter = hash(
  JSON.stringify(
    [__filename, require.resolve('./evidence.cjs')].map((f) => hash(fs.readFileSync(f))),
  ),
);
function bind(options) {
  const { environment, policy } = options;
  return {
    ...options,
    policy: Object.freeze({ ...policy }),
    environment: Object.freeze({
      ...environment,
      adapter: hash(JSON.stringify([environment.adapter, adapter])),
    }),
  };
}
class MeasuredSchema extends SirDraftSchema {
  validateDraft(draft) {
    const checks = super.validateDraft(draft);
    this.checks = checks;
    return checks;
  }
}

// A generation is private to one authorized producer and validator profile.
// None of its compiler or ontology objects are serialized as validation evidence.
class Generation {
  constructor(key, repository) {
    this.key = key;
    this.scope = Object.freeze({ repository });
    this.body = new TypeScriptBodyCache(undefined, { assembly: true });
    this.schema = new MeasuredSchema();
  }
  close() {
    JenaSirOntology.release(this.scope);
  }
  async analyze(x, authority, signal) {
    const start = performance.now();
    this.components ??= await CanonicalExtractionComponents.load(process.cwd());
    const deps = this.components.admission({
      jena: process.env.NARYS_JENA_BIN,
      signal,
      schema: this.schema,
      validationScope: this.scope,
      bodyCache: this.body,
    });
    const draft = deps.structure(
      x.origin,
      new Map(x.files.map((f) => [f.path, f.bytes])),
      x.startedAt,
      x.inventoryPaths,
      x.workspaceRoots,
    );
    const built = performance.now();
    signal?.throwIfAborted();
    const source = acquired(x);
    // The independently pinned derivation is a check, never an analysis input.
    const expected = authority();
    const primary = await SirSnapshot.admitNative(draft, expected.id, source, deps.ontology, {
      validate: (candidate) => deps.validate(candidate, draft),
      reproduce: () => expected,
    });
    const admitted = performance.now();
    assert(SirSnapshot.isAdmitted(primary));
    const { checks, shapeChecks, graphChecks } = deps.ontology;
    assert(checks && shapeChecks);
    return {
      primary,
      metrics: {
        extractMs: built - start,
        admitMs: admitted - built,
        body: this.body.statistics,
        assembly: draft.assembly,
        integrity: draft.integrity,
        schema: this.schema.checks,
        queries: { executed: checks.executed.length, reused: checks.reused.length },
        shapes: shapeChecks,
        graph: graphChecks,
      },
    };
  }
}

class Session {
  #generation;
  #busy = false;
  #reset() {
    const stale = this.#generation;
    this.#generation = undefined;
    stale?.close();
  }
  close() {
    assert(!this.#busy, 'session busy');
    this.#reset();
  }
  async run(options, x, { lookup, index, authority, signal }) {
    assert(!this.#busy, 'session busy');
    this.#busy = true;
    try {
      const { policy, environment, authorize } = options;
      const allow = (origin) => authorize({ ...origin }, { ...policy }) === true;
      const check = () => {
        signal?.throwIfAborted();
        assert(allow(x.origin), 'access denied');
      };
      check();
      const key = hash(JSON.stringify([x.origin.repository, environment, policy]));
      const prior = this.#generation;
      if (prior && (prior.key !== key || !allow(prior.origin))) this.#reset();
      const cache = reuse(options);
      let metrics;
      const selected = await cache.run(x, lookup, async (input) => {
        const generation = (this.#generation ??= new Generation(key, input.origin.repository));
        const result = await generation.analyze(input, authority, signal);
        metrics = result.metrics;
        return { index, primary: result.primary };
      });
      check();
      if (metrics) {
        const generation = this.#generation;
        const t = performance.now();
        const proof = cache.read(x, selected.receipt, (view, source) =>
          verifyRanges(view, source, x, generation.ranges),
        );
        metrics.ranges = { ...proof.metrics, ms: performance.now() - t };
        check();
        if (prior === generation) assert(allow(prior.origin), 'prior authorization lost');
        generation.ranges = proof.state;
        generation.origin = { ...x.origin };
      }
      return { selected, metrics };
    } catch (e) {
      // Extraction, schema and Jena can finish at different times. Never let a
      // later failure leave any of their positive results available to a retry.
      this.#reset();
      throw e;
    } finally {
      this.#busy = false;
    }
  }
}
module.exports = { Session, bind };
