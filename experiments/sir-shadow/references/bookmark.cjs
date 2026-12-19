'use strict';
// A fresh process gets a signed binding and the compact databases only.
// Save one concrete navigation before a later revision can be attached.
const start = performance.now();
const { reader } = require('./reader.cjs');
const { tickets, digest } = require('./tickets.cjs');
const { assert, log, fs } = require('../qualification/reference/baseline/env.cjs');
const { OUTPUT: directory, ARCHIVE: archive } = process.env;

async function issue(index) {
  const { token, identity } = JSON.parse(fs.readFileSync(directory + '/' + index + '.binding'));
  const signer = tickets(fs.readFileSync(directory + '/secret'));
  const api = reader({
    identity,
    token,
    signer,
    archive,
    directory,
    authorize: (value) => digest(value) === digest(identity),
  });
  const limit = 2;
  const setupMs = performance.now() - start;
  const { value, stats } = await api.modules(limit);
  assert(value.cursor && value.entries.length === limit);
  const item = value.entries[0];
  const next = await api.modules(limit, value.cursor);
  const receipt = {
    limit,
    cursor: value.cursor,
    id: item.entry.recordId,
    ref: item.reference,
    proof: next.value.proof,
  };
  fs.writeFileSync(directory + '/' + index + '.visit', JSON.stringify(receipt), { flag: 'wx' });
  log({
    index,
    snapshotId: identity.snapshotId,
    setupMs,
    firstMs: stats.ms,
    nextMs: next.stats.ms,
    maxBlocks: Math.max(stats.blocks, next.stats.blocks),
    beforeNext: !fs.existsSync(directory + '/' + (index + 1) + '.binding'),
  });
}
issue(Number(process.argv[2])).catch((e) => {
  console.error(e.name, e.reason ?? e.code ?? '', 'cold start failed');
  process.exitCode = 1;
});
