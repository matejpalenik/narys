"use strict";
if (process.env.STUDY_TARGET) {
  module.exports = require("../git-input.cjs");
} else {
  const {
    TS,
    worker,
    I,
    assert,
    clock,
    log,
    hash,
    ms,
    fs,
  } = require("./env.cjs");
  const { execFileSync } = require("node:child_process");
  const { createHash } = require("node:crypto");
  const base = process.env.E,
    dir = process.env.PIN;
  const revisions = fs
    .readFileSync(base + "/revisions", "utf8")
    .trim()
    .split("\n");
  const pinned = (id) => {
    assert.match(id, /^[a-f0-9]{64}$/);
    const bytes = fs.readFileSync(dir + "/" + id);
    assert.equal(hash(bytes), id);
    return JSON.parse(bytes);
  };
  const catalog = JSON.parse(fs.readFileSync(base + "/scope.json"));
  const manifest = pinned(catalog.manifest);
  const { scope, repositoryId: repository } = manifest;
  const { entries } = pinned(manifest.inventoryDigest);
  const git = (...args) =>
    execFileSync("git", args, { maxBuffer: 24 * 1024 * 1024 });
  function input(revision) {
    assert.ok(revisions.includes(revision));
    assert.match(revision, /^[a-f0-9]{40,64}$/);
    const tree = new Map(
      git("ls-tree", "-rtz", revision)
        .toString("utf8")
        .split("\0")
        .filter(Boolean)
        .map((row) => {
          const name = row.slice(row.indexOf("\t") + 1),
            [mode, type, oid] = row.slice(0, row.indexOf("\t")).split(" ");
          return [name, { mode, type, oid }];
        }),
    );
    assert.deepEqual(
      [...tree.keys()].sort(),
      entries.map((e) => e.path).sort(),
    );
    const objects = scope.included.map((e) => {
      const obj = tree.get(e.path);
      assert.equal(obj.type, "blob");
      assert.match(obj.mode, /^100(644|755)$/);
      return obj.oid;
    });
    const expected = catalog.rows.find((r) => r.revision === revision);
    assert.equal(
      hash(
        JSON.stringify(
          scope.included
            .map(({ path }, i) => [path, objects[i]])
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        ),
      ),
      expected.selectedInputsSha256,
    );
    const pack = execFileSync("git", ["cat-file", "--batch"], {
      input: objects.join("\n") + "\n",
      maxBuffer: 32 * 1024 * 1024,
    });
    let offset = 0;
    const files = scope.included.map(({ path, sha256, objectId }, i) => {
      const end = pack.indexOf(10, offset);
      const [id, type, size] = pack.toString("utf8", offset, end).split(" ");
      assert.equal(type, "blob");
      assert.equal(id, objects[i]);
      const bytes = pack.subarray(end + 1, end + 1 + Number(size));
      offset = end + 2 + Number(size);
      assert.equal(
        createHash("sha1")
          .update("blob " + size + "\0")
          .update(bytes)
          .digest("hex"),
        id,
      );
      if (revision === revisions.at(-1)) {
        assert.equal(id, objectId);
        assert.equal(hash(bytes), sha256);
      }
      return { path, bytes };
    });
    assert.equal(pack.length, offset);
    return {
      files,
      origin: { repository, revision },
      startedAt: clock,
      inventoryPaths: [...tree.keys()],
      workspaceRoots: scope.planned,
    };
  }
  module.exports = { input, revisions };
}
