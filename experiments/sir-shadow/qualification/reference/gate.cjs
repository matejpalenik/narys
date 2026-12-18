"use strict";
const { fs, I, assert, log, SirDraft } = require("./baseline/env.cjs");
const { sign } = require("node:crypto");
const { footprint } = require("./baseline/store.cjs");
const { Blocks } = require("./blocks.cjs");
const { readNative } = require("./receipt.cjs");
const { open } = require("./reader.cjs");
const { reproduce, integrity } = require("./structural.cjs");
const { inspectNative } = require("./audit-native.cjs");
const { implementation } = require("./trust.cjs");
const { scope, validators, operations } = require("./identity.cjs");
const {
  binding,
  validationPolicy,
  message,
  size,
  readGrant,
  decode,
  trusted,
} = require("./binding.cjs");

function forbidLegacy() {
  const fail = () => {
    throw Error("legacy reconstruction forbidden during native validation");
  };
  I.snapshotId = fail;
  for (const op of [
    "deterministic",
    "assemble",
    "decode",
    "reconstruct",
    "structuralBody",
  ])
    SirDraft[op] = fail;
  require("./reader.cjs").restore = fail;
  require("./baseline/native.cjs").exportDraft = fail;
  for (const name of ["reduce", "audit", "full"])
    assert(!require.cache[require.resolve("./" + name + ".cjs")]);
}
function commit(dir, index, before, info, interrupt) {
  const db = new Blocks(dir, true);
  try {
    db.db.exec("BEGIN IMMEDIATE");
    const current = readNative(db, index);
    assert.equal(binding(current, index), before, "staged revision changed");
    db.db.exec(
      "CREATE TABLE IF NOT EXISTS native_grants(n INTEGER PRIMARY KEY,b BLOB NOT NULL)",
    );
    const count = db.db.prepare("SELECT count(*) n FROM native_grants").get().n;
    assert(count >= index, "earlier admission missing");
    if (index) readGrant(db, index - 1);
    const bytes = message(info);
    const raw = Buffer.concat([
      bytes,
      sign(null, bytes, fs.readFileSync(process.env.S + "/trust/issue.pem")),
    ]);
    const check = decode(raw, current, index);
    db.db
      .prepare(
        "INSERT INTO native_grants VALUES(?,?) ON CONFLICT(n) DO NOTHING",
      )
      .run(index, raw);
    const stored = readGrant(db, index, current);
    assert.deepEqual(stored, check, "conflicting admission");
    if (interrupt) throw Error("interrupted before visibility");
    db.commit();
    return stored;
  } finally {
    db.close();
  }
}
async function admit(x, dir, index, folder, { interrupt = false } = {}) {
  const t = performance.now(),
    marks = [],
    cpu = process.cpuUsage();
  function mark(label) {
    marks.push({
      label,
      ms: performance.now() - t,
      peakKiB: process.resourceUsage().maxRSS,
    });
  }
  forbidLegacy();
  fs.mkdirSync(folder, { mode: 0o700 });
  const start = footprint(dir).size;
  const release = await implementation();
  assert.equal(release, trusted().implementation, "unapproved release");
  const inputScope = scope(x);
  const view = open(dir, index, { privateView: true, maxMemo: 32768 });
  let result, record, ontology;
  try {
    const native = readNative(view.db, index);
    assert.deepEqual(view.origin, x.origin);
    assert.equal(native.run.startedAt, x.startedAt);
    record = binding(native, index);
    mark("scoped");
    // Authority comes from an isolated cold run of the original scheduler.
    // Stop before creating a draft. No control file or prior digest is read.
    const body = reproduce(x);
    assert(Object.isFrozen(body) && Object.isFrozen(body.records));
    mark("reproduced");
    const checks = integrity(body, x, mark);
    result = inspectNative(
      view,
      x,
      folder,
      body,
      checks,
      native.indexRoot,
      mark,
    );
    // Drop the compiler and native sort buffers before the ontology phase.
    global.gc?.();
    mark("prepared");
    const { deps, close } = await validators(x);
    try {
      await deps.ontology.verifyGraph({
        ontology: body.ontology,
        records: body.records,
        associations: body.associations,
      });
      ontology = operations(deps.ontology);
    } finally {
      close();
    }
    mark("ontology");
    assert.equal(scope(x), inputScope, "input changed during validation");
    assert.equal(await implementation(), release, "validation inputs changed");
  } finally {
    view.db.close();
  }
  const token = {
    profile: validationPolicy,
    scope: inputScope,
    ordered: result.ordered,
    assembly: result.assembly.id,
    bound: record,
    mapChecksum: result.mapChecksum,
    implementation: release,
  };
  const pin = commit(dir, index, record, token, interrupt);
  mark("visible");
  const used = process.cpuUsage(cpu);
  return {
    ...pin,
    ms: performance.now() - t,
    cpuMs: (used.user + used.system) / 1000,
    peakKiB: process.resourceUsage().maxRSS,
    marks,
    ontology,
    grantBytes: size,
    dbGrowth: footprint(dir).size - start,
    bytes: footprint(dir).size,
    scratch: fs
      .readdirSync(folder, { recursive: true })
      .map((n) => fs.statSync(folder + "/" + n))
      .reduce((a, v) => a + (v.isFile() ? v.size : 0), 0),
    report: result,
  };
}
module.exports = { admit };
if (require.main === module) {
  const { input, revisions } = require("./baseline/source.cjs"),
    i = Number(process.argv[2]);
  admit(
    input(revisions[i]),
    process.env.SRCSTORE,
    i,
    process.env.S + "/validation-" + i,
  )
    .then(log)
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    });
}
