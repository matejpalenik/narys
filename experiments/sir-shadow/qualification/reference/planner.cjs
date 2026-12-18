"use strict";
const { assert, fs, I, hash } = require("./baseline/env.cjs");
const { producer, ts } = require("./bridge.cjs");
const { Ledger, storeFor, receipt } = require("./ledger.cjs");
const { serialize } = require("node:v8");

const { performance: p } = require("node:perf_hooks");

// Preserve the identity of the compiler node, even when two bodies have
// identical source text. No symbols or ASTs cross the partition boundary.
function inventory(declarations) {
  return declarations.bodySlots.map(({ source, body, owner }) => [
    source.fileName,
    body.pos,
    body.end,
    body.kind,
    owner,
  ]);
}
function restore(project, descriptors) {
  const members = new Map(
    project.program.getSourceFiles().map((source) => [source.fileName, source]),
  );
  const sources = descriptors.owned.map((f) => {
    assert(members.has(f), "missing compiler input");
    return members.get(f);
  });
  const wanted = new Map(
    descriptors.slots.map(([f, start, end, k]) => [
      JSON.stringify([f, start, end, k]),
      null,
    ]),
  );
  assert.equal(wanted.size, descriptors.slots.length, "ambiguous body locator");
  for (const source of sources) {
    function walk(node) {
      if (ts.isFunctionLike(node) && node.body) {
        const n = node.body,
          key = JSON.stringify([source.fileName, n.pos, n.end, n.kind]);
        if (wanted.has(key)) {
          assert.equal(wanted.get(key), null);
          wanted.set(key, n);
        }
      }
      ts.forEachChild(node, walk);
    }
    walk(source);
  }
  const entries = project.declarations.bodySlots;
  assert.equal(entries.length, 0);
  for (const [f, a, b, k, owner] of descriptors.slots) {
    const body = wanted.get(JSON.stringify([f, a, b, k]));
    assert(
      body && body.getSourceFile() === members.get(f),
      "body changed during planning",
    );
    entries.push({ source: members.get(f), body, owner });
  }
  return sources;
}
function collect() {
  global.gc?.();
  return {
    heap: process.memoryUsage().heapUsed,
    rss: process.memoryUsage.rss(),
  };
}
function each(projects, fn) {
  for (let i = 0; i < projects.length; i++) {
    fn(i, projects[i]);
    collect();
  }
}
function plan(x, folder, batch, cache) {
  const ledger = new Ledger(folder + "/stage.db"),
    db = ledger.db;
  const jobs = [],
    passes = [],
    t = p.now();
  let sharedInputs, sourceCount;
  const tick = (label) => passes.push({ label, ms: p.now() - t, ...collect() });
  function prepare({
    files,
    workspaceRoots,
    selection,
    examined,
    programCounts,
    knowledge,
    input,
    digests,
    nextKnowledge,
    open,
    isSource,
  }) {
    const paths = selection.projects;
    const multi = paths.length > 1;
    db.exec(
      "CREATE TABLE input(file TEXT PRIMARY KEY, digest TEXT, source TEXT) WITHOUT ROWID;CREATE TABLE binding(id TEXT PRIMARY KEY,value TEXT) WITHOUT ROWID;",
    );
    const src = db.prepare("INSERT INTO input VALUES (?,?,?)");
    for (const [name, text] of files) src.run(name, digests.get(name), text);
    const own = [];
    function sources(entry, list) {
      const wanted = new Map(
        entry.program.getSourceFiles().map((s) => [s.fileName, s]),
      );
      return list.map((f) => {
        const source = wanted.get(f);
        assert(source);
        return source;
      });
    }
    // The compiler decides membership. The first configured program that sees
    // a source owns it. A later program still sees and type-checks its imports.
    each(paths, (i, config) => {
      const instance = cache.open(i, config, open),
        { program, declarations } = instance;
      ledger.start(1, i);
      const owned = [];
      for (const source of program.getSourceFiles()) {
        const name = typePath(source);
        if (!digests.has(name) || !isSource(name)) continue;
        programCounts.set(name, (programCounts.get(name) ?? 0) + 1);
        if (examined.has(name)) continue;
        examined.add(name);
        owned.push(source.fileName);
        declarations.establishTypes(source);
      }
      cache.remember(i, config, instance, owned);
      own.push({
        owned,
        closure: program.getSourceFiles().map((s) => s.fileName),
        slots: [],
      });
    });
    sourceCount = examined.size;
    tick("types");
    const shared = new Set(
      [...programCounts].filter(([, n]) => n > 1).map(([name]) => name),
    );
    sharedInputs = shared.size;
    // Re-create local compiler state after the global type barrier. Type
    // writes in this pass must be identical to rows from the first pass.
    each(paths, (i, config) => {
      if (!own[i].owned.length) return;
      const { instance: project, hit } = cache.phase(
          "declarations",
          i,
          config,
          open,
        ),
        d = project.declarations,
        selected = sources(project, own[i].owned);
      ledger.start(2, i);
      if (!hit) for (const source of selected) d.establishTypes(source);
      for (const source of selected) d.establishCallables(source);
      ledger.start(3, i);
      d.establishModuleReferences(selected);
      ledger.start(4, i);
      d.establishBodyCallables();
      own[i].slots = inventory(d);
    });
    tick("declarations");
    const implementations = new Map(),
      applications = new Map();
    each(paths, (i, config) => {
      // Even a project without owned roots can supply shared resolution context.
      const { instance: project, hit } = cache.phase(
          "resolution",
          i,
          config,
          open,
        ),
        d = project.declarations,
        selected = hit
          ? sources(project, own[i].owned)
          : restore(project, own[i]);
      if (hit) assert.deepEqual(inventory(d), own[i].slots);
      ledger.start(5, i);
      d.collectImplementationTargets(implementations, applications);
      // Browser lookups use established declarations and the shared route registry.
      // These records retain their original ordering after all body output.
      ledger.start(8, i);
      d.establishBrowserRequests(selected);
    });
    ledger.start(6, 0);
    for (const [id, entries] of applications)
      knowledge.resolveIn({
        id,
        kind: "application-resolution",
        evidenceIds: [...entries].sort(),
      });
    const bind = db.prepare("INSERT INTO binding VALUES (?,?)");
    for (const [id, targets] of implementations)
      bind.run(id, JSON.stringify([...targets]));
    tick("resolution");
    for (const [i, config] of paths.entries()) {
      if (!own[i].owned.length) continue;
      const meta = {
        ...own[i],
        index: i,
        project: config,
        workspaceRoots,
        multi,
        sharedInputs: shared,
      };
      // Reject compiler options that cannot round-trip across a worker.
      const serialized = serialize(meta);
      const key = receipt(
        knowledge.run,
        input.origin,
        code,
        i,
        own[i].owned,
        hash(serialized),
      );
      cache.bind(i, config, key, knowledge.run, input.origin, code);
      fs.writeFileSync(folder + "/job-" + i, serialized, { flag: "wx" });
      for (
        let start = 0;
        start < Math.max(1, meta.slots.length);
        start += batch
      ) {
        const stop = Math.min(meta.slots.length, start + batch),
          index = jobs.length;
        const task = hash(JSON.stringify([key, index, start, stop]));
        jobs.push({
          index,
          part: i,
          key,
          task,
          start,
          stop,
          bodies: stop - start,
          owned: meta.owned.length,
          closure: meta.closure.length,
        });
      }
    }
    ledger.start(9, 0);
  }
  const { compiler, code } = producer(storeFor(ledger), prepare);
  function typePath(file) {
    return compiler.constructor.repositoryPath(file.fileName);
  }
  const meta = compiler.extract(x);
  assert.equal(meta.run.producer, "typescript");
  db.exec(
    "CREATE TABLE scope(id TEXT PRIMARY KEY, binding TEXT) WITHOUT ROWID",
  );
  const stamp = hash(JSON.stringify([meta.run, x.origin, code, jobs]));
  db.prepare("INSERT INTO scope VALUES (?,?)").run("scope", stamp);
  db.exec("COMMIT");
  db.close();
  return {
    jobs,
    meta,
    stamp,
    code,
    passes,
    sourceCount,
    sharedInputs,
    ms: p.now() - t,
  };
}
module.exports = { restore, plan, collect };
