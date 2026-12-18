"use strict";
const { I, TS, assert, log, fs, ms, hash, worker } = require("./env.cjs");
const { RetainedSourceEvidence } = worker(
  "@narys/semantic-model/domain/retained-source-evidence",
);
const { input, revisions } = require("./source.cjs");
const { createHash } = require("node:crypto");
const { parentPort, workerData } = require("node:worker_threads");
const { fromAnalyzer } = require("../tap.cjs");
const { index, capture } = workerData;
const revision = revisions[index],
  x = input(revision);
const bytes = new Map(x.files.map((f) => [f.path, f.bytes]));
const source = {
  read: (o, p) =>
    o.revision === revision && o.repository === x.origin.repository
      ? bytes.get(p)
      : undefined,
};
const oracle = fs.existsSync(process.env.E + "/clean.jsonl")
  ? fs
      .readFileSync(process.env.E + "/clean.jsonl", "utf8")
      .trim()
      .split("\n")
      .map((v) => JSON.parse(v).stats)
      .find((row) => row.revision === revision)
  : null;
function fingerprint(list) {
  const h = createHash("sha256");
  for (const v of list) h.update(JSON.stringify(v) + "\n");
  return { n: list.length, digest: h.digest("hex") };
}
const { StructuralKnowledge } = worker(
  "./src/feature/semantic-model/domain/structural-knowledge.ts",
);
const assemble = StructuralKnowledge.prototype.assemble;
let frontEndMs, frontEndPeakKiB;
StructuralKnowledge.prototype.assemble = function (...args) {
  frontEndMs = performance.now() - t;
  frontEndPeakKiB = process.resourceUsage().maxRSS;
  return assemble.apply(this, args);
};
const t = performance.now(),
  cpu = process.cpuUsage();
const {
  draft: d,
  packet,
  observedMs,
} = capture ? fromAnalyzer(x) : { draft: new TS().extract(x), observedMs: 0 };
const s = d.candidate(),
  extractMs = performance.now() - t,
  used = process.cpuUsage(cpu);
let byteCount = 0;
const verified = d.verifyEvidence(source, x.origin, []),
  excerpts = createHash("sha256");
for (const r of s.records)
  if (r.kind === "SourceSpan") {
    byteCount += r.endByteExclusive - r.startByte;
    excerpts.update(r.id);
    excerpts.update(
      hash(bytes.get(r.path).subarray(r.startByte, r.endByteExclusive)),
    );
  }
const stats = {
  revision,
  inventory: x.inventoryPaths.length,
  files: x.files.length,
  bytes: x.files.reduce((a, f) => a + f.bytes.length, 0),
  snapshotId: s.snapshotId,
  verified,
  excerpts: excerpts.digest("hex"),
  records: fingerprint(s.records),
  associations: fingerprint(s.associations),
  contexts: fingerprint(s.contexts),
  coverage: fingerprint(s.coverage),
  runs: fingerprint(s.provenance.runs),
  facts: fingerprint(s.provenance.facts),
  links: fingerprint(s.provenance.associations),
};
if (oracle !== null) assert.deepEqual(stats, oracle);
const kept = RetainedSourceEvidence.capture(s, source).entries(),
  parts = [];
let retainedBytes = 0;
function jsonb(row) {
  return Object.fromEntries(
    Object.keys(row)
      .filter((k) => row[k] !== undefined)
      .sort((a, b) => a.length - b.length || (a < b ? -1 : Number(a > b)))
      .map((k) => [k, row[k]]),
  );
}
for (const { spanId, revisionId, origin, span, excerptSha256, bytes } of kept) {
  const {
    path,
    fileSha256,
    startByte,
    endByteExclusive,
    startLine,
    endLine,
    startColumn,
    endColumn,
  } = span;
  const loc = jsonb({
    origin: jsonb(origin),
    span: jsonb({
      path,
      fileSha256,
      startByte,
      endByteExclusive,
      startLine,
      endLine,
      startColumn,
      endColumn,
    }),
  });
  assert.equal(hash(bytes), excerptSha256);
  retainedBytes += bytes.length;
  parts.push(hash(JSON.stringify([spanId, revisionId, loc, excerptSha256])));
}
const h = createHash("sha256");
for (const v of parts.sort()) h.update(v);
const retained = { n: parts.length, digest: h.digest("hex") };
const metadata = {
  index,
  revision,
  capture,
  snapshotId: s.snapshotId,
  extractMs,
  cpuMs: (used.user + used.system) / 1000,
  observedMs,
  sourceBytes: stats.bytes,
  sourceFiles: x.files.filter((v) => /\.(?:tsx?|mts|cts)$/.test(v.path)).length,
  physicalLines: x.files
    .filter((v) => /\.(?:tsx?|mts|cts)$/.test(v.path))
    .reduce(
      (n, v) =>
        n +
        (v.bytes.toString().match(/\n/g)?.length ?? 0) +
        (v.bytes.length && v.bytes.at(-1) !== 10 ? 1 : 0),
      0,
    ),
  stats,
  retained,
  retainedBytes,
  spanBytes: byteCount,
  frontEndMs,
  frontEndPeakKiB,
  assembly: d.assembly,
  peakKiB: process.resourceUsage().maxRSS,
  totalMs: performance.now() - t,
};
const buffers = capture
  ? [packet.records.data.buffer, packet.relations.data.buffer]
  : [];
async function finish() {
  if (process.env.STUDY_MAKE_CASES === "1")
    await require("../fresh-requests.cjs").requests(s, index);
  parentPort.postMessage({ metadata, packet, at: performance.now() }, buffers);
  assert(buffers.every((b) => b.byteLength === 0));
}
finish().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
