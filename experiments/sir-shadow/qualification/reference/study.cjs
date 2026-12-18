#!/usr/bin/env node
"use strict";
// Offline comparison only. Never connects to the application database or publishes a snapshot.
const { parseArgs } = require("node:util"),
  fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string" },
    repo: { type: "string" },
    repository: { type: "string" },
    scope: { type: "string" },
    pinned: { type: "string" },
    batch: { type: "string", default: "1024" },
    slots: { type: "string", default: "4" },
    pair: { type: "boolean" },
    export: { type: "boolean" },
    monitor: { type: "boolean" },
    cold: { type: "boolean" },
    example: { type: "boolean" },
    help: { type: "boolean" },
    keep: { type: "boolean" },
  },
});
if (o.help || !o.out) {
  console.log(
    "Run at the Narys workspace root with its installed dependencies.\nnode study.cjs --out NEW_DIR (--repo GIT_DIR --repository OWNER/NAME [--scope FILE] REV... | --example | --pinned ARTIFACT_DIR) [--batch N] [--slots N] [--pair] [--export] [--monitor] [--cold] [--keep]",
  );
  process.exit(o.help ? 0 : 1);
}
const batch = Number(o.batch),
  slots = Number(o.slots);
assert(
  Number.isSafeInteger(batch) &&
    batch > 0 &&
    Number.isSafeInteger(slots) &&
    slots >= 1 &&
    slots <= 64,
);
assert.equal([o.repo, o.pinned, o.example].filter(Boolean).length, 1);
process.umask(0o077);
assert(
  process.env.NARYS_JENA_BIN,
  "set NARYS_JENA_BIN to the pinned Jena bin directory",
);
const work = path.resolve(o.out);
const E = work + "/controls",
  OUT = work + "/evidence",
  S = work + "/private",
  env = { ...process.env, E, S, OUT };
delete env.STUDY_TARGET;
delete env.PIN;
delete env.STUDY_TAG;
if (!env.JVM_ARGS) env.JVM_ARGS = "-Xmx8500m";

env.SRCSTORE = S + "/persistent";
const loader = fs.realpathSync("apps/worker/node_modules/tsx/dist/loader.mjs");
let revisions, target;
if (o.pinned) {
  assert(!positionals.length && !o.scope && !o.repository);
  env.PIN = fs.realpathSync(o.pinned);
  revisions = fs
    .readFileSync(path.resolve(__dirname, "../controls/revisions"), "utf8")
    .trim()
    .split("\n");
} else if (o.example) {
  assert(!positionals.length && !o.scope && !o.repository);
  target = require("./example.cjs");
  revisions = target.examples.map((_, i) => String(i + 1).repeat(40));
} else {
  const repo = fs.realpathSync(o.repo);
  assert.match(o.repository, /^[\w.-]+\/[\w.-]+$/);
  assert(positionals.length);
  revisions = positionals.map((rev) =>
    execFileSync(
      "git",
      [
        "--no-replace-objects",
        "--no-lazy-fetch",
        "-C",
        repo,
        "rev-parse",
        "--verify",
        "--end-of-options",
        rev + "^{commit}",
      ],
      { encoding: "utf8" },
    ).trim(),
  );
  const { include, workspaceRoots = [] } = o.scope
    ? JSON.parse(fs.readFileSync(o.scope, "utf8"))
    : {};
  if (include !== undefined)
    assert(
      Array.isArray(include) && include.every((p) => typeof p === "string"),
    );
  assert(
    Array.isArray(workspaceRoots) &&
      workspaceRoots.every((p) => typeof p === "string"),
  );
  target = { repo, repository: o.repository, include, workspaceRoots };
}
assert.equal(new Set(revisions).size, revisions.length);
fs.mkdirSync(work);
for (const d of [E, S, OUT]) fs.mkdirSync(d);
if (target) {
  env.STUDY_TARGET = S + "/target.json";
  fs.writeFileSync(env.STUDY_TARGET, JSON.stringify(target));
  fs.writeFileSync(E + "/revisions", revisions.join("\n") + "\n");
} else
  fs.cpSync(path.resolve(__dirname, "../controls"), E, { recursive: true });

function run(file, log, heap, ...args) {
  const line = execFileSync(
    process.execPath,
    [
      "--expose-gc",
      "--max-old-space-size=" + heap,
      "--import",
      loader,
      ...(env.STUDY_TAG
        ? ["--require", path.join(__dirname, "monitor.cjs")]
        : []),
      path.join(__dirname, file + ".cjs"),
      ...args.map(String),
    ],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
      maxBuffer: 64 * 1024 * 1024,
      env,
    },
  );
  const data = JSON.parse(line);
  if (log.endsWith(".json"))
    fs.writeFileSync(OUT + "/" + log, JSON.stringify(data) + "\n", {
      flag: "wx",
    });
  else
    fs.appendFileSync(OUT + "/" + log + ".jsonl", JSON.stringify(data) + "\n");

  console.error(
    log,
    args[0] ?? "",
    Math.round(data.totalMs ?? data.ms ?? 0) + " ms",
  );
  return data;
}

function plain(name) {
  return execFileSync(
    process.execPath,
    ["--import", loader, path.join(__dirname, name + ".cjs")],
    {
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
}
function measured(label, file, log, heap, ...args) {
  if (o.monitor) env.STUDY_TAG = label;
  try {
    return run(file, log, heap, ...args);
  } finally {
    delete env.STUDY_TAG;
  }
}
function dispose(folder) {
  if (!o.keep) fs.rmSync(folder, { recursive: true });
}
for (const i of revisions.keys()) {
  const folder = S + "/joins-" + i;
  run("publish", "packed", 640, i, folder, env.SRCSTORE, batch, slots);
}
plain("trust");
// Run the native side independently, before the reference or any exports.
for (const i of revisions.keys()) {
  measured("native-" + i, "gate", "native", 7850, i);
  dispose(S + "/validation-" + i);
}
for (const i of revisions.keys())
  measured("full-" + i, "full", "full", 7850, i);
if (o.pair) {
  const index = revisions.length - 1;
  for (const mode of ["full", "write", "native"]) {
    if (mode === "write") run("paired", "paired", 640, index, mode);
    else
      measured(
        mode + "-" + revisions.length,
        "paired",
        "paired",
        7850,
        index,
        mode,
      );
  }
}
if (o.monitor) {
  fs.writeFileSync(S + "/stop", "");
  fs.writeFileSync(OUT + "/rss.json", plain("rss"), { flag: "wx" });
}
for (const i of revisions.keys()) {
  run("check", "check", 640, i);
  run("inspection-run", "inspection-run", 640, i);
  run("tamper", "tamper", 640, i);
  if (o.cold) run("check", "cold", 640, i, "cold");
  if (o.example || o.export)
    run("export", "export", 640, i, o.example ? "roundtrip" : "check");
}
if (o.example) {
  run("context-check", "context.json", 640);
  run("negative", "negative.json", 7850);
}
run("inventory", "inventory.json", 640);
fs.writeFileSync(OUT + "/reference-cases.jsonl", plain("fingerprints"), {
  flag: "wx",
});
const summary = plain("results");
fs.writeFileSync(OUT + "/summary.json", summary, { flag: "wx" });
dispose(S);
process.stdout.write(summary);
