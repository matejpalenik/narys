"use strict";
// Optional compatibility only. Derive the public digest independently, keep
// producer order in JSON and place the top-level snapshotId last. An export
// is never visible until every lane and the signed binding has matched.
const { assert, fs, log, worker, I, SirDraft } = require("./baseline/env.cjs");
const { createHash } = require("node:crypto");
const { reduce } = require("./reduce.cjs");
const { open } = require("./reader.cjs");
const { footprint } = require("./baseline/store.cjs");
const { stamp, series, scope } = require("./identity.cjs");
const { S, SRCSTORE } = process.env;
const { input, revisions } = require("./baseline/source.cjs");
function serializer(fd) {
  const h = createHash("sha256");
  let pending = "",
    total = 0,
    header;
  function flush() {
    const b = Buffer.from(pending);
    h.update(b);
    total += b.length;
    if (fd !== undefined)
      for (let n = 0; n < b.length;) {
        const wrote = fs.writeSync(fd, b, n, b.length - n);
        if (!wrote) throw Error("short export");
        n += wrote;
      }
    pending = "";
  }
  function write(text) {
    pending += text;
    if (pending.length >= 262144) flush();
  }
  function append(text, index) {
    if (index) write(",");
    write(text);
  }
  return {
    start(head, records) {
      header = head;
      write(JSON.stringify(head).slice(0, -1) + ',"records":[');
      records.emit = append;
    },
    section(name, rows) {
      write('],"' + name + '":[');
      rows.emit = append;
    },
    provenance(runs, facts) {
      write('],"provenance":{"runs":' + JSON.stringify(runs) + ',"facts":[');
      facts.emit = append;
    },
    end(relations, stats) {
      write('],"associations":[');
      let i = 0;
      const digest = series();
      for (const [, support] of relations) {
        digest.add(support);
        append(JSON.stringify(support), i++);
      }
      assert.deepEqual(digest.finish(), stats.links);
      write(']},"snapshotId":' + JSON.stringify(stats.snapshotId) + "}");
      flush();
    },
    finish(stats, grant) {
      const { records, associations, coverage, contexts, runs, links, facts } =
        stats;
      const fingerprint = stamp(header, {
        records,
        associations,
        coverage,
        contexts,
        runs,
        links,
        facts,
      });
      assert.equal(fingerprint, grant.ordered, "different ordered SIR");
      return { encoded: total, digest: h.digest("hex"), ordered: fingerprint };
    },
  };
}
function exportJson(i, action) {
  const dir = fs.mkdtempSync(S + "/export-");
  const view = open(SRCSTORE, i, { maxMemo: 32768 });
  const x = input(revisions[i]),
    grant = view.grant;
  const stage = dir + "/candidate";
  assert.equal(scope(x), grant.scope);
  assert(["check", "save", "roundtrip"].includes(action));
  const write = action !== "check";
  let fd;
  const marks = [];
  const t = performance.now();
  try {
    if (write) fd = fs.openSync(stage, "wx", 0o600);
    const encoder = serializer(fd);
    const result = reduce(
      x,
      dir,
      view,
      (label) =>
        marks.push({
          label,
          ms: performance.now() - t,
          bytes: footprint(dir).size,
        }),
      encoder,
    );
    const legacy = result.stats.snapshotId;
    assert.equal(result.assembly.id, grant.assembly);
    assert.notEqual(legacy, grant.snapshotId);
    const report = {
      index: i,
      legacy,
      assembly: result.assembly.id,
      ...encoder.finish(result.stats, grant),
      ms: performance.now() - t,
      peakKiB: process.resourceUsage().maxRSS,
      marks,
    };
    if (write) {
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      fd = undefined;
    }
    if (action === "roundtrip") {
      // This check is for small documents only. The real wire decoder consumes one string.
      const { SirSnapshotSchema } = worker(
        "@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema",
      );
      const payload = new SirSnapshotSchema().decode(
        fs.readFileSync(stage, "utf8"),
      );
      assert.equal(payload.snapshotId, legacy);
      const draft = SirDraft.reconstruct(payload);
      assert.equal(draft.assembly.id, grant.assembly);
      report.roundtrip = true;
    }
    if (action === "save") fs.linkSync(stage, S + "/draft-" + i + ".json");
    return report;
  } finally {
    view.db.close();
    if (fd !== undefined) fs.closeSync(fd);
    fs.rmSync(dir, { recursive: true });
  }
}
if (require.main === module)
  log(exportJson(Number(process.argv[2]), process.argv[3] ?? "check"));
module.exports = { exportJson };
