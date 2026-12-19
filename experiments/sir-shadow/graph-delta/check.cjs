'use strict';
const { assert, hash } = require('../qualification/reference/baseline/env.cjs');
const { check: complete } = require('../export-split/native.cjs');
const { integrity } = require('../receipts/adapter.cjs');
const { openReplay } = require('./replay.cjs');
const { partitions } = require('./partition.cjs');
const { slice, account } = require('./slice.cjs');

function partial(view, x, mark, batch, replay, plan, previous) {
  const { body, locations } = slice(view, plan, replay, x);
  mark('slice');
  const checks = integrity(body, x, mark, batch, () => assert.fail('unexpected fact sink'));
  checks.envelope();
  const { ontology, records, associations } = body;
  const result = {
    graph: { ontology, records, associations },
    proof: { current: checks.facts, checkedSpans: checks.verified },
    metrics: { validation: batch.counts, coverage: body.coverage.length },
  };
  account(result, plan, replay, batch, previous, locations);
  mark('account');
  return result;
}

function check(view, x, folder, cache, indexRoot, verify, mark, batch, state, options, env) {
  const previous = state.partition;
  // Seed with the original whole-graph check, including the independent
  // monolithic producer, evidence set and global ordering. A profile that
  // cannot be decomposed continues to receive that full check.
  const full = () => complete(view, x, folder, cache, indexRoot, verify, mark, batch);
  let result;
  if (!previous) result = full();
  state.replay ??= openReplay({ ...options, environment: env });
  const replay = state.replay.reproduce(x, view, indexRoot);
  mark('replay');
  const plan = partitions(view, x, env, replay.files, previous);
  mark('partition');
  if (!result) result = plan.full ? full() : partial(view, x, mark, batch, replay, plan, previous);
  if (plan.full) account(result, plan, replay, batch);
  // All pending state is process-private and exclusive. The enclosing
  // session discards the entire generation on any later failure.
  state.partition = plan.next;
  result.metrics.replay = replay.work;
  result.metrics.partition = {
    ...plan.metrics,
    full: plan.full ?? null,
    visited: result.graph.records.length,
  };
  if (!plan.full) {
    // No false claim of a whole-document sequence or an assembly-v1 ID.
    // The full ordered manifest, support templates and private index
    // are committed by the rederived roots. Whole wire identities must
    // still be computed by the original consumer.
    result.proof.basis = state.prior.root;
    result.proof.commitment = hash(
      JSON.stringify([
        view.root,
        indexRoot,
        view.run,
        x.origin,
        env,
        result.proof.basis,
        result.proof.inventory,
        result.proof.current,
      ]),
    );
  }
  return result;
}
module.exports = { check };
