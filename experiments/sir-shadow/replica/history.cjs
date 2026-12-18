'use strict';
// A separate process for each selected revision. The archived full-control
// identifiers supply the independently obtained expected derivation.
const { assert, fs, log } = require('../qualification/reference/baseline/env.cjs');
const { input, revisions } = require('../qualification/reference/baseline/source.cjs');
const { trial } = require('./trial.cjs');
const { full } = require('./oracle.cjs');
const { compare } = require('./compare.cjs');

async function run(index) {
  const { S, E, DESTINATION } = process.env;
  const expected = JSON.parse(
    fs
      .readFileSync(E + '/previous-full.jsonl', 'utf8')
      .trim()
      .split('\n')[index],
  );
  const sourceInput = input(revisions[index]);
  assert.equal(expected.revision, sourceInput.origin.revision);
  const { primary, source, inputScope, ms } = await full(sourceInput, {
    id: expected.assembly.id,
    snapshotId: expected.snapshotId,
  });
  const replica = await trial({
    primary,
    source,
    inputScope,
    workspaceId: 'history',
    index,
    archive: S + '/persistent',
    directory: DESTINATION,
    pointRows: Number(process.argv[3] ?? 224),
    authorize: (scope) =>
      scope.workspaceId === 'history' &&
      scope.repository === sourceInput.origin.repository &&
      scope.revision === expected.revision &&
      scope.snapshotId === expected.snapshotId,
  });
  const { summary } = await compare(replica, primary, source);
  log({
    revision: expected.revision,
    primaryMs: ms,
    preparation: replica.preparation,
    ...summary,
    peakKiB: process.resourceUsage().maxRSS,
    sidecarBytes: fs.statSync(DESTINATION + '/blocks.sqlite').size,
  });
}
run(Number(process.argv[2])).catch((e) => {
  console.error(
    e.message,
    e.stack
      ?.split('\n')
      .filter((line) => line.startsWith('    at '))
      .slice(0, 4),
  );
  process.exitCode = 1;
});
