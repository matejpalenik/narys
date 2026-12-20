'use strict';
const { sign, verify } = require('node:crypto');
const { zstdCompressSync, zstdDecompressSync } = require('node:zlib');
const { assert, dir, fs } = require('../publication/common.cjs');
const { pack, unpack } = require('../integration/receipts.cjs');
// The reader needs one bounded, signed manifest. Reject a larger contribution
// until there is an indexed format for it. Never silently omit a fact.
const max = 4 * 1024 * 1024;
function record(publication, issuer) {
  const { delta, ...head } = publication;
  const { plan, ...metadata } = delta;
  const { facts, ...parts } = plan;
  const raw = Buffer.from(
    JSON.stringify(
      pack({
        ...head,
        delta: { ...metadata, plan: { ...parts, facts: { slices: facts.slices } } },
        facts: facts.rows,
      }),
    ),
  );
  assert(raw.length <= max, 'unindexed contribution exceeds manifest budget');
  const body = zstdCompressSync(raw);
  const signature = sign(null, body, issuer ?? fs.readFileSync(dir + '/issuer.pem'));
  return { body, signature };
}
function decode(key, row, space, workspace, snapshot, control) {
  assert(verify(null, row.body, key, row.signature), 'native signature');
  const raw = zstdDecompressSync(row.body, { maxOutputLength: max });
  control?.charge('bytes', raw.length);
  const { facts, ...p } = unpack(JSON.parse(raw.toString('utf8')));
  assert.equal(p.version, 'native-worker/1');
  assert.equal(p.snapshot, snapshot);
  assert.equal(p.space, space);
  assert.equal(p.workspace, workspace);
  assert.equal(p.target.seal.workspaceId, workspace);
  assert.equal(p.target.seal.snapshotId, snapshot);
  assert.equal(p.target.snapshot.snapshotId, snapshot);
  for (const k of ['snapshot', 'base', 'space', 'workspace', 'revision'])
    assert.equal(p[k], row[k]);
  p.delta.plan.facts.rows = facts;
  return p;
}
function overlay(p) {
  assert(p.delta.readable, 'unsupported compact reader contribution');
  const { plan, runs, extraBytes } = p.delta;
  return {
    revision: p.revision,
    base: p.base,
    originalRun: p.originalRun,
    target: p.target,
    runs,
    gaps: plan.records.rows.filter((x) => x.kind === 'AnalysisGap'),
    records: plan.records.rows.filter((x) => x.kind !== 'AnalysisGap'),
    coverage: plan.coverage.rows,
    facts: plan.facts.rows,
    extraBytes,
    binding: p.binding,
  };
}
module.exports = { decode, record, overlay };
