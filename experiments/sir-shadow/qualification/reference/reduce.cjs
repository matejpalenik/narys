"use strict";
const { I, worker, fs, R, assert, hash } = require("./baseline/env.cjs");
const { terms } = require("./bridge.cjs");
const { dbOpen } = require("./ledger.cjs");
const { PinnedEvidence, EvidenceRevisions } = worker(
  "@narys/semantic-model/domain/source-evidence",
);
const { sirPredicates } = worker(
  "@narys/semantic-model/domain/generated/sir-pins",
);
const { Sorted, root } = require("./sorted.cjs"),
  { Native } = require("./native.cjs");
const { createHash } = require("node:crypto");
const { allocate, insert, format, checksum } = require("./tap.cjs");
const sha = () => createHash("sha256");
class Sequence extends Sorted {
  constructor(folder, name, limit) {
    super(folder, name, limit);
    this.digest = sha();
  }
  add(row) {
    const encoded = JSON.stringify(row);
    this.digest.update(encoded + "\n");
    this.emit?.(encoded, this.length);
    super.push(row);
  }
  fingerprint() {
    return { n: this.length, digest: this.digest.digest("hex") };
  }
}
function jsonb(row) {
  return Object.fromEntries(
    Object.keys(row)
      .filter((k) => row[k] !== undefined)
      .sort((a, b) => a.length - b.length || (a < b ? -1 : Number(a > b)))
      .map((k) => [k, row[k]]),
  );
}

function evidenceDigest(origin, span, bytes) {
  const spanId = span.id,
    revisionId = span.revisionId,
    excerptSha256 = hash(bytes);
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

  return hash(JSON.stringify([spanId, revisionId, loc, excerptSha256]));
}
function reduce(x, folder, view, mark = () => {}, output) {
  const sourceLanes = require("./lanes.cjs").lanes(view, x);
  const { meta, source, n, a } = sourceLanes;
  const db = dbOpen(folder + "/audit.db", false);
  try {
    const { inverse, publishedClaims } = terms(),
      registered = new Set(sirPredicates);
    const { run, ...head } = meta;
    const files = new Map(x.files.map((v) => [v.path, v.bytes]));
    const { repository, revision } = x.origin;
    const evidence = new PinnedEvidence(
      EvidenceRevisions.create(x.origin, []),
      {
        read: (o, path) =>
          o.revision === revision && o.repository === repository
            ? files.get(path)
            : undefined,
      },
    );
    db.exec(
      "CREATE TABLE by_id(id BLOB PRIMARY KEY, evidence TEXT, gap TEXT, retained TEXT) WITHOUT ROWID",
    );
    const idBytes = (id) => {
      assert.match(id, /^urn:narys:sir:record:[a-f0-9]{64}$/);
      return Buffer.from(id.slice(-64), "hex");
    };
    const save = db.prepare("INSERT INTO by_id VALUES(?,?,?,?)");
    const get = db.prepare(
      "SELECT evidence,gap,retained FROM by_id WHERE id=?",
    );
    const record = (id) => {
      const r = get.get(idBytes(id));
      assert(r, "missing endpoint");
      return r;
    };
    let kept = 0;

    assert(
      source.kind === "SourceRevision" &&
        source.revisionIdentifier === revision &&
        source.repositoryIdentifier === repository,
    );
    const count = (name) =>
      db.prepare("SELECT count(*) n FROM " + name).get().n;
    // The optional bare-ID compatibility tables share a fixed budget. Their
    // absence never makes an unknown public ID a negative lookup.

    const capture =
      8 * (Math.ceil(n / 0.75) + Math.ceil(a / 0.75) + 2) <= 8 * 1024 * 1024
        ? {
            format,
            repository,
            revision,
            records: allocate(n),
            relations: allocate(a),
          }
        : null;
    db.exec(
      "BEGIN; CREATE TABLE incoming(subject TEXT,entry TEXT);CREATE INDEX in_subject ON incoming(subject); CREATE TABLE citations(id TEXT PRIMARY KEY) WITHOUT ROWID; CREATE TABLE receipts(d TEXT PRIMARY KEY) WITHOUT ROWID;",
    );
    const cite = db.prepare("INSERT OR IGNORE INTO citations VALUES (?)");
    const putReceipt = db.prepare("INSERT INTO receipts VALUES (?)");
    const incoming = db.prepare("INSERT INTO incoming VALUES (?,?)");
    const originLinks = db.prepare(
      "SELECT entry FROM incoming WHERE subject=? ORDER BY rowid",
    );
    const native = new Native(db, folder, source);
    const records = new Sequence(folder, "record", 8 * 1024 * 1024),
      facts = new Sequence(folder, "fact"),
      links = new Sequence(folder, "link", 4 * 1024 * 1024);
    const associations = new Sequence(folder, "edge", 4 * 1024 * 1024),
      contexts = new Sequence(folder, "ctx"),
      coverage = new Sequence(folder, "coverage");
    const excerpts = sha();
    let verified = 0,
      spanBytes = 0,
      retainedBytes = 0,
      inv = 0,
      joined = 0;
    output?.start(head, records);
    for (const [r, stored] of sourceLanes.members(true)) {
      let receipt = null;
      if (stored !== null) assert.equal(r.kind, "SourceSpan");
      assert.equal(I.recordId(x.origin, r.identity), r.id);
      if (capture) insert(capture.records, r.id, records.length);
      if (r.kind === "SourceRevision") assert.equal(r.id, source.id);
      if (r.kind === "SourceSpan") {
        assert.equal(r.revisionId, source.id);
        evidence.verify(x.origin, r);
        const bytes = files
          .get(r.path)
          .subarray(r.startByte, r.endByteExclusive);
        excerpts.update(r.id);
        excerpts.update(hash(bytes));
        if (stored !== null) {
          assert(bytes.equals(stored), "retained source mismatch");
          kept++;
          retainedBytes += stored.length;
          receipt = evidenceDigest(x.origin, r, stored);
        }
        verified++;
        spanBytes += bytes.length;
      }
      if (publishedClaims.has(r.kind))
        for (const id of r.evidenceIds) cite.run(id);
      for (const s of inverse(r)) {
        incoming.run(s.subject, JSON.stringify(s));
        inv++;
      }
      save.run(
        idBytes(r.id),
        r.evidenceIds.length ? JSON.stringify(r.evidenceIds) : null,
        r.kind === "AnalysisGap" ? r.subjectId : null,
        receipt,
      );
      records.add(r);
      native.push(r);
    }
    native.seal();
    records.seal();
    mark("records");
    // Attach inverse assertions to their actual subject. Links carry independent
    // support records and suppress an otherwise identical fact.
    output?.section("associations", associations);
    for (const [q, support] of sourceLanes.relations()) {
      assert.equal(q.id, I.associationId(q.kind, q.sourceId, q.targetId));
      if (capture) insert(capture.relations, q.id, associations.length);
      const evidenceIds = [
        ...new Set([
          ...JSON.parse(record(q.sourceId).evidence ?? "[]"),
          ...JSON.parse(record(q.targetId).evidence ?? "[]"),
        ]),
      ];
      for (const id of evidenceIds) cite.run(id);
      associations.add(q);
      assert.deepEqual(support, {
        associationId: q.id,
        supports: [{ runId: run.id, basis: "deterministic", evidenceIds }],
      });
      links.add(support);
      incoming.run(q.sourceId, JSON.stringify([R.association(q)]));
      inv++;
    }
    output?.section("contexts", contexts);
    for (const c of sourceLanes.contexts()) contexts.add(c);
    output?.section("coverage", coverage);
    for (const row of sourceLanes.coverage()) {
      record(row.subjectId);
      if (row.status === "complete") assert.equal(row.gapIds.length, 0);
      if (row.status === "partial") assert(row.gapIds.length > 0);
      for (const id of row.gapIds) {
        const gap = record(id);
        assert.equal(gap.gap, row.subjectId);
      }
      coverage.add(row);
    }
    for (const lane of [contexts, associations, coverage, links]) lane.seal();
    const h = sha();
    for (const { id } of db.prepare("SELECT id FROM citations").iterate()) {
      const r = record(id);
      assert(r.retained, "missing retained excerpt");
      putReceipt.run(r.retained);
    }
    for (const { d } of db
      .prepare("SELECT d FROM receipts ORDER BY d")
      .iterate())
      h.update(d);
    const retained = { n: count("receipts"), digest: h.digest("hex") };
    assert.equal(retained.n, kept, "uncited material retained");
    db.exec("COMMIT");
    mark("evidence");
    let maxSubject = 0;
    output?.provenance([run], facts);
    for (const r of sourceLanes.members(false)) {
      const local = R.local(r);
      let statements,
        assocs,
        cnt = 0;
      for (const { entry } of originLinks.iterate(r.id)) {
        if (++cnt > 65536) throw Error("subject workspace overflow");
        joined++;
        if (!statements) statements = new Map(local.map((v) => [R.key(v), v]));
        const extra = JSON.parse(entry),
          isLink = Array.isArray(extra),
          s = isLink ? extra[0] : extra;
        const key = R.key(s);
        statements.set(key, s);
        if (isLink) (assocs ??= new Set()).add(key);
      }
      maxSubject = Math.max(maxSubject, cnt);
      const supports = [
        {
          runId: run.id,
          basis: "deterministic",
          evidenceIds: r.evidenceIds,
          ...(r.contextId === undefined ? {} : { contextId: r.contextId }),
        },
      ];
      for (const statement of statements?.values() ?? local) {
        if (assocs?.has(R.key(statement))) continue;
        assert(registered.has(statement.predicate));
        facts.add({
          subjectId: r.id,
          predicateIri: statement.predicate,
          object: statement.object,
          supports,
        });
      }
    }
    assert.equal(inv, joined, "orphan inverse statement");
    facts.seal();
    mark("facts");
    const runs = [run],
      metadata = { ...head, associations, contexts, coverage };
    const snapshotId =
      "urn:narys:sir:snapshot:" +
      root({
        ...metadata,
        records,
        provenance: { runs, associations: links, facts },
      });
    const assembly = native.final(metadata, runs, links, facts.length);
    const mapChecksum = capture ? checksum({ ...capture, snapshotId }) : null;
    mark("roots");
    const stats = {
      revision,
      inventory: x.inventoryPaths.length,
      files: x.files.length,
      bytes: x.files.reduce((a, f) => a + f.bytes.length, 0),
      snapshotId,
      verified,
      excerpts: excerpts.digest("hex"),
      records: records.fingerprint(),
      associations: associations.fingerprint(),
      contexts: contexts.fingerprint(),
      coverage: coverage.fingerprint(),
      runs: { n: 1, digest: hash(JSON.stringify(run) + "\n") },
      facts: facts.fingerprint(),
      links: links.fingerprint(),
    };
    output?.end(sourceLanes.relations(), stats);
    const sorted = [
      records,
      associations,
      contexts,
      coverage,
      links,
      facts,
      native.pages,
      native.explicitRecords,
      native.bindings,
    ];
    return {
      stats,
      assembly,
      spanBytes,
      retained,
      retainedBytes,
      mapChecksum,
      maxSubject,
      incoming: inv,
      sortParts: sorted.reduce((n, x) => n + x.next, 0),
      sortBytes: sorted.reduce((n, x) => n + x.written, 0),
    };
  } finally {
    db.close();
  }
}
module.exports = { reduce };
