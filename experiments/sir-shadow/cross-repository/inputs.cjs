'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const sha = (x) => createHash('sha256').update(x).digest('hex');

function targets(text) {
  const seen = new Set();
  return text
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const match =
        /^([A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*) ([0-9a-f]{40})$/.exec(line);
      assert(match, 'expected public owner/name and full Git commit');
      const [, repository, tip] = match;
      assert(!seen.has(repository.toLowerCase()), 'duplicate target');
      seen.add(repository.toLowerCase());
      return { repository, tip };
    });
}

function prepare(root, { repository, tip }, count, folder) {
  const repo = path.resolve(root, repository + '.git');
  const read = (...args) =>
    execFileSync('git', ['--no-replace-objects', '--no-lazy-fetch', '-C', repo, ...args], {
      encoding: 'utf8',
    }).trim();
  assert.equal(read('rev-parse', '--is-bare-repository'), 'true');
  assert(Number.isSafeInteger(count) && count >= 2);
  const commits = read('rev-list', '--first-parent', '--max-count=' + count, tip)
    .split('\n')
    .reverse();
  assert.equal(commits.length, count, 'incomplete history');
  assert.equal(commits.at(-1), tip);
  const headers = commits.map((revision, index) => {
    const [tree, ...parents] = read(
      'show',
      '-s',
      '--no-show-signature',
      '--format=%T %P',
      revision,
    ).split(' ');
    if (index) assert.equal(parents[0], commits[index - 1], 'disconnected history');
    return { index, repository, revision, tree, parent: parents[0] ?? null };
  });
  // Keep the Git location and intermediate target descriptors private.
  const write = (f, data) =>
    fs.writeFileSync(path.join(folder, f), data, { flag: 'wx', mode: 0o600 });
  write('target.json', JSON.stringify({ repository, repo, workspaceRoots: [] }));
  write('headers.json', JSON.stringify(headers));
  write('revisions', commits.join('\n') + '\n');
}

function inventoryOf(x) {
  const files = new Map(x.files.map(({ path, bytes }) => [path, sha(bytes)]));
  const inventory = sha(JSON.stringify(x.inventoryPaths));
  const selection = sha(JSON.stringify([...files]));
  const problem = sha(
    JSON.stringify([x.origin.repository, x.workspaceRoots, inventory, selection]),
  );
  return { problem, inventory, selection, files };
}
function classify(x, meta, previous) {
  const { problem, inventory, selection, files } = inventoryOf(x);
  const source = (f) => !f.endsWith('.json');
  const paths = [...files.keys()];
  const changed = [...new Set([...paths, ...(previous?.files.keys() ?? [])])].filter(
    (p) => files.get(p) !== previous?.files.get(p),
  );
  const count = (re) => paths.filter((p) => re.test(p)).length;
  const row = {
    ...meta,
    inventory,
    selection,
    problem,
    kind: !previous
      ? 'seed'
      : previous.problem === problem
        ? 'unchanged'
        : previous.selection === selection
          ? 'inventory'
          : 'selected',
    selected: paths.length,
    sourceFiles: paths.filter(source).length,
    tsx: count(/\.tsx$/),
    packages: count(/(^|\/)package\.json$/),
    projects: count(/(^|\/)tsconfig\.json$/),
    paths: x.inventoryPaths.length,
    bytes: x.files.reduce((s, f) => s + f.bytes.length, 0),
    lines: x.files
      .filter((f) => source(f.path))
      .reduce(
        (s, f) =>
          s +
          (f.bytes.length
            ? f.bytes.toString().split('\n').length - Number(f.bytes.at(-1) === 10)
            : 0),
        0,
      ),
    changedSources: changed.filter(source).length,
    changedConfigs: changed.filter((p) => !source(p)).length,
    added: changed.filter((p) => !previous?.files.has(p)).length,
    removed: changed.filter((p) => !files.has(p)).length,
  };
  return { row, state: { files, problem, selection } };
}
module.exports = { targets, prepare, classify, inventoryOf };
if (require.main === module) {
  const { input, revisions } = require('../qualification/reference/git-input.cjs');
  const { scope } = require('../qualification/reference/identity.cjs');
  const headers = JSON.parse(fs.readFileSync(path.join(process.env.E, 'headers.json')));
  let state;
  for (const [index, revision] of revisions.entries()) {
    const x = input(revision);
    const next = classify(x, headers[index], state);
    state = next.state;
    console.log(JSON.stringify({ ...next.row, inputScope: scope(x) }));
  }
}
