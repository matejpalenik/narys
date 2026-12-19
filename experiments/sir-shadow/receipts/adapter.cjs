'use strict';
// A test-only adapter for the pinned reference and admission experiment.
// No application code, require cache entry or target source is rewritten.
const { createRequire } = require('node:module');
const { fs, assert } = require('../qualification/reference/baseline/env.cjs');
const { Batch } = require('./receipts.cjs');

function adapt(file, changes, vars = {}) {
  const name = require.resolve(file);
  let code = fs.readFileSync(name, 'utf8');
  for (const [needle, patch] of changes) {
    assert.equal(code.split(needle).length, 2, 'moved boundary in ' + file);
    code = code.replace(needle, () => patch);
  }
  const context = { exports: {} };
  const run = new Function('module', 'require', ...Object.keys(vars), code);
  run(context, createRequire(name), ...Object.values(vars));
  return context.exports;
}

// Invoke the mapper's existing verifiedLocal callback. It is called only
// after recomputing the current inverse/association roster. Direct fields
// for misses are still produced by the independent canonical generator.
const { factIterator } = adapt('../qualification/reference/bridge.cjs', [
  [
    'return replace(src, "    return facts;", "    return;");',
    'src=replace(src,"      plans,\\n    )) {","      plans, snapshot.verifiedLocal,\\n    )) {"); return replace(src, "    return facts;", "    return;");',
  ],
]);

function integrity(body, x, mark, batch, collect) {
  const { integrity: verify } = adapt(
    '../qualification/reference/structural.cjs',
    [
      ['revisionChecks, factIterator', 'revisionChecks'],
      [
        'generate(body, body.provenance.runs[0].id)',
        'generate({...body, verifiedLocal:r=>batch.skip(r)}, body.provenance.runs[0].id)',
      ],
      [
        'const check = shapeChecks();',
        'const check=batch.prepare(body, collect); mark("record-schema");',
      ],
      ['const stats = series();', ''],
      ['stats.add(v);', 'batch.emit(v);'],
      ['facts: stats.finish()', 'facts: batch.finish(count)'],
      ['new SirGraphIntegrity(records),', 'batch.graph(new SirGraphIntegrity(records)),'],
    ],
    { batch, collect, factIterator },
  );
  return verify(body, x, mark);
}

const { check } = adapt(
  '../admission/native.cjs',
  [
    ['indexRoot, verifyIndexes, mark) {', 'indexRoot, verifyIndexes, mark, batch) {'],
    [
      "  const { integrity } = bind('structural', [['stats.add(v);', 'stats.add(v); collect(v);']], {\n    collect: (v) => facts.push(v),\n  });\n  const checks = integrity(body, x, mark);",
      '  const checks = integrity(body,x,mark,batch,(v)=>facts.push(v));',
    ],
    [
      'metrics: { body: cache.statistics,',
      'metrics: { validation: batch.counts, body: cache.statistics,',
    ],
  ],
  { integrity },
);

// Commit a bounded generation only after the final release, authorization,
// input, archive and ontology gates. A failed state is destroyed by Session.
// The caller cannot inject a prior receipt or the verification policy.
function session(disabled = false) {
  return adapt(
    '../admission/session.cjs',
    [
      ["const { check } = require('./native.cjs');", ''],
      ["'./session',", "'./session', '../receipts/adapter', '../receipts/receipts',"],
      ['let outcome;', 'let outcome, pending;'],
      [
        'const result = check(',
        'pending=new Batch(state.receipts, capacity); const result = check(',
      ],
      ['          mark,\n        );', '          mark, pending,\n        );'],
      ['state.prior = native;', 'if(pending)state.receipts=pending.next(); state.prior=native;'],
    ],
    { check, Batch, capacity: disabled ? 0 : undefined },
  ).Session;
}
module.exports = { session, adapt, integrity };
