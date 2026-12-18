"use strict";
const { open } = require("./reader.cjs");
const { input, revisions } = require("./baseline/source.cjs");
const { fs, assert, log } = require("./baseline/env.cjs");
const { footprint, append, width } = require("./baseline/store.cjs");
const { reduce } = require("./reduce.cjs");
const { check } = require("./compare.cjs");
const [arg, dir, folder] = process.argv.slice(2);
const index = Number(arg),
  x = input(revisions[index]),
  t = performance.now();
fs.mkdirSync(folder, { mode: 0o700 });
const view = open(dir, index, { privateView: true, maxMemo: 32768 });
const marks = [];
try {
  const output = reduce(x, folder, view, (label) =>
    marks.push({
      label,
      ms: performance.now() - t,
      peakKiB: process.resourceUsage().maxRSS,
      bytes: footprint(folder).size,
    }),
  );
  const elapsed = performance.now() - t;
  // No reference data is available to the decoder or identity calculation.
  const full = JSON.parse(
    fs
      .readFileSync(process.env.OUT + "/full.jsonl", "utf8")
      .trim()
      .split("\n")[index],
  );
  check(full, output);
  assert.equal(output.retainedBytes, view.m.logical);
  const alias = dir + "/bindings.bin";
  assert.equal(
    fs.existsSync(alias) ? fs.statSync(alias).size : 0,
    index * width,
  );
  append(dir, [
    2,
    view.root,
    view.origin.revision,
    output.stats.snapshotId,
    view.run,
  ]);
  log({
    index,
    ...output,
    matched: true,
    root: view.root,
    aliasBytes: width,
    ms: elapsed,
    marks,
    peakKiB: process.resourceUsage().maxRSS,
    scratch: Math.max(...marks.map((v) => v.bytes)),
  });
} finally {
  view.db.close();
}
