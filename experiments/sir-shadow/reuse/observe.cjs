'use strict';
const { TS, worker, SirDraft } = require('../qualification/reference/baseline/env.cjs');
const { TypeScriptBodyAnalysis } = worker(
  './src/feature/semantic-model/infrastructure/analysis/typescript-body-analysis.ts',
);
const { JenaSirOntology } = worker(
  './src/feature/semantic-model/infrastructure/ontology/jena-sir-ontology.ts',
);
const { SirDraftSchema } = worker(
  '@narys/semantic-model/infrastructure/serialization/sir-draft-schema',
);
const { SirSnapshot } = worker('@narys/semantic-model/domain/sir-snapshot');

// Only instrument the local qualification process. Restore descriptors, even
// after an exception. Only the original functions can perform these operations.
async function observe(run, forbid = false) {
  const calls = {},
    undo = [];
  function watch(host, name, key) {
    const old = Object.getOwnPropertyDescriptor(host, name);
    if (typeof old?.value !== 'function') throw Error('missing measurement ' + key);
    calls[key] = 0;
    Object.defineProperty(host, name, {
      ...old,
      value: function (...args) {
        calls[key]++;
        if (forbid) throw Error('unexpected ' + key);
        return Reflect.apply(old.value, this, args);
      },
    });
    undo.push(() => Object.defineProperty(host, name, old));
  }
  try {
    watch(TS.prototype, 'extract', 'analyses');
    watch(TypeScriptBodyAnalysis.prototype, 'analyze', 'bodies');
    watch(SirDraft, 'deterministic', 'drafts');
    watch(SirSnapshot, 'admitNative', 'admissions');
    watch(SirDraftSchema.prototype, 'validateDraft', 'schemas');
    watch(SirDraft.prototype, 'verifyEvidence', 'evidence');
    watch(JenaSirOntology.prototype, 'verifyGraph', 'jena');
    const start = performance.now(),
      cpu = process.cpuUsage();
    const value = await run();
    const elapsed = process.cpuUsage(cpu);
    return {
      value,
      calls,
      ms: performance.now() - start,
      cpuMs: (elapsed.user + elapsed.system) / 1000,
    };
  } finally {
    for (const restore of undo.reverse()) restore();
  }
}
function fail(error) {
  console.error(
    error.name,
    error.code ?? 'failure',
    error.stack
      ?.split('\n')
      .filter((l) => l.trim().startsWith('at '))
      .slice(0, 7),
  );
  process.exitCode = 1;
}
module.exports = { observe, fail };
