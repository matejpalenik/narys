"use strict";
const { assert, fs, log } = require("./baseline/env.cjs");
const { inspect } = require("./inspect.cjs");
const { connect } = require("./direct.cjs");
const { budget } = require("./requests.cjs");
const { cases, dir, pin, SRCSTORE, guard } = require("./check.cjs");

async function run() {
  const mode = process.argv[3] ?? "direct";
  const i = pin.index,
    results = [];
  let active;
  function localFile(view) {
    const target = process.env.STUDY_TARGET
      ? JSON.parse(fs.readFileSync(process.env.STUDY_TARGET, "utf8"))
      : undefined;
    return {
      read(o, path) {
        assert.deepEqual(o, view.origin);
        assert.match(o.revision, /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);
        if (target?.examples) return Buffer.from(target.examples[i][path]);
        return require("node:child_process").execFileSync(
          "git",
          [
            "--no-lazy-fetch",
            "--no-replace-objects",
            "-C",
            target?.repo ?? process.cwd(),
            "cat-file",
            "blob",
            o.revision + ":" + path,
          ],
          { maxBuffer: 256 * 1024 * 1024 },
        );
      },
    };
  }
  assert.equal(mode, "direct");
  guard();
  const saved = require("./check.cjs").hints();
  const t = performance.now();
  for (const { q, status } of cases.filter(
    (v) =>
      v.status === "graph" &&
      (v.q.kind === "body" || v.q.kind === "architecture"),
  )) {
    active = budget(q);
    const handle = connect(SRCSTORE, dir, pin, active, {
      hint: saved[cases.findIndex((t) => t.q === q)],
    });
    try {
      results.push(
        ...(await inspect(handle.reader, active, q, {
          ...handle,
          source: localFile(handle),
        })),
      );
    } finally {
      handle?.close();
    }
  }
  log({
    mode,
    index: i,
    snapshotId: pin.snapshotId,

    results,
    ms: performance.now() - t,
  });
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
