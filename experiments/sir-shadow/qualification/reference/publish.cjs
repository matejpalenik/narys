"use strict";
const { fs, assert, log } = require("./baseline/env.cjs");
const { pipeline } = require("./pipeline.cjs");
const { dbOpen } = require("./ledger.cjs");
const { StreamWriter } = require("./writer.cjs");
const { Blocks } = require("./blocks.cjs");
const { pack, footprint } = require("./baseline/store.cjs");
const { ledger } = require("./directory.cjs");
const { readNative } = require("./receipt.cjs");
const { assemble } = require("./activate.cjs");
async function write(
  x,
  dir,
  folder,
  index,
  { batch = 1024, slots = 4, fault = () => {} } = {},
) {
  const marks = [],
    t = performance.now(),
    cpu = process.cpuUsage();
  fs.mkdirSync(folder, { mode: 0o700 });
  if (!index) fs.mkdirSync(dir, { mode: 0o700 });
  const before = footprint(dir),
    db = new Blocks(dir, true),
    work = dbOpen(folder + "/join.db");
  const mark = (label) => {
    const disk = footprint(folder).size;
    const journal = dir + "/blocks.sqlite-journal";
    const temp = fs.existsSync(journal) ? fs.statSync(journal).size : 0;
    marks.push({
      label,
      ms: performance.now() - t,
      peakKiB: process.resourceUsage().maxRSS,
      bytes: disk,
      journal: temp,
      pages: db.counts.members?.checked ?? 0,
    });
    fault(label);
  };
  let record;
  try {
    db.begin();
    db.db.exec(
      "CREATE TABLE IF NOT EXISTS revisions(n INTEGER PRIMARY KEY,b BLOB NOT NULL)",
    );
    const table = ledger(db, true);
    assert.equal(
      db.db.prepare("SELECT count(*) n FROM revisions").get().n,
      index,
      "noncontiguous revision",
    );
    const prev = index ? readNative(db, index - 1) : null;
    if (prev) assert.equal(prev.m.repository, x.origin.repository);
    const writer = new StreamWriter(x, folder, db, work);
    const job = await pipeline(x, folder, { writer, batch, slots }, mark);
    const { root, m, stats } = writer.finish(job.planned.meta, mark);
    const metric = {
      changedFiles: 0,
      touched: 0,
      records: 0,
      relations: 0,
      coverage: 0,
      pages: 0,
    };
    const archive = { ...db.counts };
    let indexRoot = table.lookup(root);
    if (!indexRoot) {
      indexRoot = assemble(db, { db, m, root }, prev?.idx, metric);
      table.insert(root, indexRoot);
    }
    mark("indexes");
    const value = [3, root, x.origin.revision, indexRoot, job.planned.meta.run];
    db.db.prepare("INSERT INTO revisions VALUES(?,?)").run(index, pack(value));
    const read = readNative(db, index);
    assert.deepEqual(
      [read.root, read.indexRoot, read.revision],
      [root, indexRoot, x.origin.revision],
    );
    const sum = (c, k) => Object.values(c).reduce((a, v) => a + v[k], 0);
    record = {
      index,
      revision: x.origin.revision,
      content: root,
      root: indexRoot,
      stats,
      metric,
      archiveBlocks: sum(archive, "added"),
      indexBlocks: sum(db.counts, "added") - sum(archive, "added"),
      archiveBytes: sum(archive, "bytes"),
      indexBytes: sum(db.counts, "bytes") - sum(archive, "bytes"),
      queue: job.queue,
      cache: job.cache,
      writerMs: job.writerMs,
      workerMs: job.elapsed,
      readyMs: job.readyMs,
      duplicates: job.duplicates,
      jobs: job.tasks.length,
      bodies: job.tasks.reduce((n, j) => n + j.count, 0),
    };
    const map = writer.tags.finish(x.origin);
    record.handoff = map
      ? map.records.data.byteLength + map.relations.data.byteLength
      : 0;
    if (map)
      fs.writeFileSync(
        folder + "/handoff",
        require("node:v8").serialize({ ...map, content: root, indexRoot }),
        { flag: "wx", mode: 0o600 },
      );
    mark("receipt");
    db.commit();
  } finally {
    db.close();
    work.close();
  }
  const after = footprint(dir),
    used = process.cpuUsage(cpu);
  mark("closed");
  return {
    ...record,
    bytes: after.size,
    allocated: after.allocated,
    delta: after.size - before.size,
    marks,
    scratch: Math.max(...marks.map((v) => v.bytes)),
    scratchAndJournal: Math.max(...marks.map((v) => v.bytes + v.journal)),
    totalMs: performance.now() - t,
    cpuMs: (used.user + used.system) / 1000,
    peakKiB: process.resourceUsage().maxRSS,
  };
}
if (require.main === module) {
  const { input, revisions } = require("./baseline/source.cjs");
  const [i, folder, dir, batch, slots] = process.argv.slice(2);
  write(input(revisions[Number(i)]), dir, folder, Number(i), {
    batch: Number(batch ?? 1024),
    slots: Number(slots ?? 4),
  })
    .then(log)
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    });
}
module.exports = { write };
