'use strict';
// Post-study only. Inspect the cache key inputs without changing a match.
const path = require('node:path');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const { collect, environment } = require('./run.cjs');
const { targets } = require('./inputs.cjs');

function inspect(index) {
  const { TS, worker } = require('../qualification/reference/baseline/env.cjs');
  const { revisions, input } = require('../qualification/reference/git-input.cjs');
  const { TypeScriptBodyCache } = worker(
    './src/feature/semantic-model/infrastructure/analysis/typescript-body-cache.ts',
  );
  const { BodySyntax } = worker(
    './src/feature/semantic-model/infrastructure/analysis/typescript-body-dependencies.ts',
  );
  const ts = worker('typescript');
  const rows = collect(process.env.E);
  const fields = ['digest', 'syntax', 'languageVersion', 'languageVariant', 'format', 'external'];
  const changes = Object.fromEntries(fields.map((k) => [k, 0]));
  const cache = new TypeScriptBodyCache();
  function analyze(i) {
    const files = new Map(),
      x = input(revisions[i]);
    const monitor = {
      build: (repository, analyzeFiles) =>
        cache.build(repository, (run) =>
          analyzeFiles((source, digest, ...args) => {
            let f = files.get(source.fileName);
            if (!f) {
              f = {
                digest,
                syntax: new BodySyntax(source).fingerprint,
                languageVersion: source.languageVersion,
                languageVariant: source.languageVariant,
                format: source.impliedNodeFormat ?? null,
                external: ts.isExternalModule(source),
                bodies: 0,
              };
              files.set(source.fileName, f);
            }
            f.bodies++;
            return run(source, digest, ...args);
          }),
        ),
    };
    const draft = new TS(monitor).extract(x);
    assert.equal(draft.assembly.id, rows.cold[i].proof.assembly);
    assert.equal(draft.candidate().snapshotId, rows.cold[i].proof.snapshotId);
    return files;
  }
  const old = analyze(index - 1);
  global.gc();
  const current = analyze(index);
  let newOwners = 0,
    unchangedSourceBodies = 0,
    formatChangedBodies = 0;
  for (const [name, file] of current) {
    const prior = old.get(name);
    if (!prior) {
      newOwners++;
      continue;
    }
    for (const k of fields) if (file[k] !== prior[k]) changes[k]++;
    if (file.digest === prior.digest) {
      unchangedSourceBodies += file.bodies;
      if (file.format !== prior.format) formatChangedBodies += file.bodies;
    }
  }
  const { built, reused, invalidated } = cache.statistics;
  const { revision, sourceFiles, added } = rows.inputs[index];
  console.log(
    JSON.stringify({
      index,
      revision,
      added,
      sourceFiles,
      bodyFiles: current.size,
      newOwners,
      changes,
      unchangedSourceBodies,
      formatChangedBodies,
      built,
      reused,
      invalidated,
      writerBuilt: rows['first-writer'][index].built,
    }),
  );
}
function eligible(row) {
  return row.index > 0 && row.visited > 0 && row.built === row.visited;
}
function diagnose(root, list) {
  const pins = targets(fs.readFileSync(list, 'utf8'));
  for (const [id, pin] of pins.entries()) {
    const dir = path.join(root, String(id));
    const data = collect(dir);
    require('./verify.cjs').compare(pin, data.inputs.length, data);
    for (const row of data['first-writer'].filter(eligible)) {
      const result = spawnSync(
        process.execPath,
        [
          '--expose-gc',
          '--max-old-space-size=7850',
          '--import',
          './apps/worker/node_modules/tsx/dist/loader.mjs',
          __filename,
          '--pair',
          String(row.index),
        ],
        {
          env: environment(root, dir),
          stdio: ['ignore', 'inherit', 'inherit'],
          timeout: 600000,
        },
      );
      assert.equal(result.status, 0);
    }
  }
}
module.exports = { eligible };
if (require.main === module) {
  const [root, arg] = process.argv.slice(2);
  if (root === '--pair') inspect(Number(arg));
  else diagnose(path.resolve(root), arg ?? path.join(__dirname, 'targets.txt'));
}
