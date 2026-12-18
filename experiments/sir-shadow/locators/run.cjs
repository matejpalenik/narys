'use strict';
const { assert, fs, log } = require('../qualification/reference/baseline/env.cjs');
const { sample } = require('../replica/input.cjs');
const { full } = require('../replica/oracle.cjs');
const { trial } = require('../replica/trial.cjs');
const { primaryIndex } = require('./primary.cjs');
const { catalog, shared } = require('./policies.cjs');
const { replay } = require('./replay.cjs');

const { inject, controls } = require('./faults.cjs');

function select(mode, index) {
  if (mode === 'check') return { data: sample(index) };
  assert.equal(mode, 'history');
  const { input, revisions } = require('../qualification/reference/baseline/source.cjs');
  const row = JSON.parse(
    fs
      .readFileSync(process.env.E + '/previous-full.jsonl', 'utf8')
      .trim()
      .split('\n')[index],
  );
  assert.equal(row.revision, revisions[index]);
  return { data: input(row.revision), prior: { id: row.assembly.id, snapshotId: row.snapshotId } };
}
async function run(mode, index) {
  const { S, DESTINATION } = process.env;
  const { data, prior } = select(mode, index);
  const { primary, source, inputScope, ms } = await full(data, prior);
  const snapshot = primary.serialize(),
    workspaceId = 'isolated-experiment';
  const sql = await primaryIndex(snapshot, workspaceId);
  try {
    const archive = S + (prior ? '/persistent' : '/native');
    const access = { granted: true };
    const options = {
      primary,
      source,
      inputScope,
      workspaceId,
      archive,
      index,
      authorize: (s) =>
        access.granted &&
        s.workspaceId === workspaceId &&
        s.repository === data.origin.repository &&
        s.revision === data.origin.revision &&
        s.snapshotId === snapshot.snapshotId,
    };
    const prep = {};
    async function load(name, policy) {
      global.gc?.();
      const directory = DESTINATION + '/' + name;
      const reader = await trial({ ...options, directory, policy });
      assert.equal(
        reader.preparation.count,
        snapshot.records.length + snapshot.associations.length,
      );
      prep[name] = {
        ...reader.preparation,
        fileBytes: fs.statSync(directory + '/blocks.sqlite').size,
      };
      return reader;
    }
    const cache = catalog();
    const control = await load('complete');
    const limited = await load('catalog', cache);
    const probe = prior ? sql : inject(sql);
    const paired = await load('shared', shared(probe));
    const candidates = {
      primary,
      source,
      cache,
      complete: control,
      catalog: limited,
      shared: paired,
    };
    const passes = await replay(candidates);
    const faults = prior ? undefined : await controls({ ...candidates, access, probe });
    log({
      index,
      revision: data.origin.revision,
      primaryMs: ms,
      pg: sql.metrics,
      prep,
      passes,
      faults,
      peakKiB: process.resourceUsage().maxRSS,
    });
  } finally {
    await sql.close();
  }
}
run(process.argv[2], Number(process.argv[3])).catch((e) => {
  console.error(
    e.message.slice(0, 200),
    e.stack
      ?.split('\n')
      .filter((l) => l.startsWith('    at '))
      .slice(0, 6),
  );
  process.exitCode = 1;
});
