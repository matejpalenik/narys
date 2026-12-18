"use strict";
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { assert, clock, fs } = require("./baseline/env.cjs");
const { repository, repo, include, workspaceRoots, examples } = JSON.parse(
  fs.readFileSync(process.env.STUDY_TARGET, "utf8"),
);
const revisions = fs
  .readFileSync(process.env.E + "/revisions", "utf8")
  .trim()
  .split("\n");
function input(revision) {
  assert(revisions.includes(revision));
  if (examples) {
    const files = Object.entries(examples[revisions.indexOf(revision)]).map(
      ([path, text]) => ({ path, bytes: Buffer.from(text) }),
    );
    return {
      origin: { repository, revision },
      files,
      inventoryPaths: files.map((f) => f.path),
      startedAt: clock,
      workspaceRoots,
    };
  }
  const git = (args, input) =>
    execFileSync(
      "git",
      ["--no-replace-objects", "--no-lazy-fetch", "-C", repo, ...args],
      { input, maxBuffer: 256 * 1024 * 1024 },
    );
  assert.match(revision, /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/);
  const tree = git(["ls-tree", "-rtz", "--full-tree", revision]);
  const paths = new Map();
  for (const entry of new TextDecoder("utf8", { fatal: true })
    .decode(tree)
    .split("\0")
    .filter(Boolean)) {
    const cut = entry.indexOf("\t"),
      path = entry.slice(cut + 1);
    const [mode, type, oid] = entry.slice(0, cut).split(" ");
    assert(cut > 0 && !paths.has(path));
    paths.set(path, { mode, type, oid });
  }
  const selected =
    include ??
    [...paths]
      .filter(
        ([p, v]) =>
          v.type === "blob" &&
          /^100(644|755)$/.test(v.mode) &&
          (/\.(?:tsx?|mts|cts)$/.test(p) ||
            /(^|\/)(?:package|tsconfig(?:\.[^/]+)?)\.json$/.test(p)),
      )
      .map(([p]) => p);
  if (!selected.length || new Set(selected).size !== selected.length)
    throw Error("empty or duplicate selection");
  const ids = selected.map((p) => {
    const v = paths.get(p);
    if (v?.type !== "blob" || !/^100(644|755)$/.test(v.mode))
      throw Error("missing or non-regular selection");
    return v.oid;
  });
  const data = git(["cat-file", "--batch"], ids.join("\n") + "\n");
  let pos = 0;
  const files = selected.map((path, i) => {
    const end = data.indexOf(10, pos);
    assert(end >= pos);
    const [id, type, size] = data.toString("utf8", pos, end).split(" ");
    assert.equal(type, "blob");
    assert.equal(id, ids[i]);
    assert.match(size, /^\d+$/);
    const bytes = data.subarray(end + 1, end + 1 + Number(size));
    pos = end + 2 + Number(size);
    assert.equal(bytes.length, Number(size));
    assert.equal(data[pos - 1], 10);
    assert.equal(
      createHash(id.length === 40 ? "sha1" : "sha256")
        .update("blob " + size + "\0")
        .update(bytes)
        .digest("hex"),
      id,
    );
    return { path, bytes };
  });
  assert.equal(pos, data.length);
  return {
    files,
    origin: { repository, revision },
    startedAt: clock,
    inventoryPaths: [...paths.keys()],
    workspaceRoots,
  };
}
module.exports = { input, revisions };
