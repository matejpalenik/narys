'use strict';
const { createRequire } = require('node:module');
const { fs, TS, SirDraft, I, assert } = require('../qualification/reference/baseline/env.cjs');
const { Sorted, root } = require('../qualification/reference/sorted.cjs');

// Dedicated test process only. Read two fixed, hash-pinned reference modules.
// Open a tap on the checked fact stream and substitute the index verifier.
// No application module, acquired file or require cache entry is rewritten.
function bind(name, edits, args) {
  const file = require.resolve('../qualification/reference/' + name + '.cjs');
  let code = fs.readFileSync(file, 'utf8');
  for (const [needle, patch] of edits) {
    assert.equal(code.split(needle).length, 2, 'reference boundary moved');
    code = code.replace(needle, () => patch);
  }
  const context = { exports: {} };
  const load = new Function('module', 'require', ...Object.keys(args), code);
  load(context, createRequire(file), ...Object.values(args));
  return context.exports;
}

// Return just the domain producer structure. Returning normally lets the
// standard TypeScript cache finish. Failure later discards the entire scope.
function reproduce(x, cache) {
  const previous = SirDraft.deterministic;
  let observed;
  SirDraft.deterministic = (value) => {
    assert(!observed && !('snapshotId' in value) && !('facts' in value.provenance));
    assert.equal(value.provenance.runs.length, 1);
    assert.equal(value.contexts.length, 0, 'contexts unsupported');
    for (const r of value.records) {
      assert(
        !r.contextId &&
          !r.kind.startsWith('frontend.') &&
          !r.facets?.some((f) => f.kind.startsWith('frontend.')),
        'unsupported profile',
      );
    }
    observed = I.freeze(value);
    return observed;
  };
  try {
    const body = new TS(cache).extract(x);
    assert(body && body === observed && Object.isFrozen(body.records));
    return body;
  } finally {
    SirDraft.deterministic = previous;
  }
}

// Compute the real public digest, never the projection alias. Sort the large
// arrays on disk and keep only a bounded window of generated assertions.
function publicId(folder, body, facts) {
  const records = new Sorted(folder, 'records', 8 * 1024 * 1024);
  for (const r of body.records) records.push(r);
  records.seal();
  facts.seal();
  const id =
    'urn:narys:sir:snapshot:' +
    root({
      ...body,
      records,
      provenance: { ...body.provenance, facts },
    });
  return { id, written: records.written + facts.written };
}

function check(view, x, folder, cache, indexRoot, verifyIndexes, mark) {
  const body = reproduce(x, cache);
  mark('producer');
  const facts = new Sorted(folder, 'assertions');
  const { integrity } = bind('structural', [['stats.add(v);', 'stats.add(v); collect(v);']], {
    collect: (v) => facts.push(v),
  });
  const checks = integrity(body, x, mark);
  assert.equal(facts.length, checks.facts.n);
  const digest = publicId(folder, body, facts);
  mark('publicId');
  const { inspectNative } = bind(
    'audit-native',
    [
      [
        'const clean = cleanIndex(view, dir, indexRoot);',
        'const clean = verifyIndexes(view, dir, body, indexRoot);',
      ],
      ['const snapshotId = alias(assembly.id);', 'const snapshotId = draftId;'],
    ],
    { verifyIndexes, draftId: digest.id },
  );
  const result = inspectNative(view, x, folder, body, checks, indexRoot, mark);
  return {
    graph: { ontology: body.ontology, records: body.records, associations: body.associations },
    proof: {
      assembly: result.assembly.id,
      snapshotId: digest.id,
      ordered: result.ordered,
      lanes: result.lanes,
      verified: result.verified,
      retained: result.retained,
      excerpts: result.excerpts,
    },
    metrics: { body: cache.statistics, sortedBytes: digest.written, indexes: result.clean },
  };
}
module.exports = { check };
