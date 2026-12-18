"use strict";
const { I, worker, assert, hash } = require("./baseline/env.cjs");
const { phases, dbOpen } = require("./ledger.cjs");
const { terms } = require("./bridge.cjs");
const { PinnedEvidence, EvidenceRevisions } = worker(
  "@narys/semantic-model/domain/source-evidence",
);
const { policy, registry, mapBody, must } = require("./baseline/codec.cjs");
const { Tree, hex } = require("./baseline/store.cjs");
const { inputRows } = require("./baseline/native.cjs");
const { encodeFor, relative } = require("./addresses.cjs");
const { vector, at, width } = require("./blocks.cjs");
const { evidence } = require("./evidence.cjs");
const { Members } = require("./member-pages.cjs");
const { Edges } = require("./edges.cjs");

const key = (id) => {
  if (typeof id !== "string" || !/^urn:narys:sir:record:[a-f0-9]{64}$/.test(id))
    throw Error("invalid record key");
  return Buffer.from(id.slice(-64), "hex");
};
function mark(runs, s) {
  if (runs.at(-1)?.[0] === s) runs.at(-1)[1]++;
  else runs.push([s, 1]);
}
function statements(db) {
  db.exec(
    "BEGIN; CREATE TABLE loc(k BLOB PRIMARY KEY,n INTEGER,f INTEGER,i INTEGER,sig BLOB) WITHOUT ROWID; CREATE TABLE spans(f INTEGER,i INTEGER,a INTEGER,b INTEGER,d BLOB,PRIMARY KEY(f,i)) WITHOUT ROWID; CREATE TABLE cites(f INTEGER,i INTEGER,PRIMARY KEY(f,i)) WITHOUT ROWID; CREATE TABLE aux(k TEXT,id TEXT,doc TEXT,UNIQUE(k,id)); CREATE TABLE tokens(k TEXT PRIMARY KEY,doc TEXT) WITHOUT ROWID",
  );
  const q = (s) => db.prepare(s);
  return {
    loc: q("SELECT f,i,n,sig FROM loc WHERE k=?"),
    put: q("INSERT OR IGNORE INTO loc VALUES(?,?,?,?,?)"),
    span: q("INSERT INTO spans VALUES(?,?,?,?,?)"),
    cite: q("INSERT OR IGNORE INTO cites VALUES(?,?)"),
    list: q(
      "SELECT i,a,b,d FROM spans JOIN cites USING(f,i) WHERE f=? ORDER BY i",
    ),
    add: q("INSERT OR IGNORE INTO aux VALUES(?,?,?)"),
    existing: q("SELECT doc FROM aux WHERE k=? AND id=?"),
    rows: q("SELECT doc FROM aux WHERE k=? ORDER BY rowid"),
    token: q("INSERT OR IGNORE INTO tokens VALUES(?,?)"),
    preimage: q("SELECT doc FROM tokens WHERE k=?"),
  };
}
class StreamWriter {
  parts = [];
  paths = new Map();
  byHash = new Map();
  hot = new Map();
  names = new Set(["software"]);
  order = { members: [], relations: [], assessments: [] };
  duplicates = 0;
  n = 0;
  seen = 0;
  verified = 0;
  spanBytes = 0;
  contexts = [];
  scopes = new Set();
  pending = [];
  size = 0;
  deferred = 0;
  countTokens = 0;
  ordinal = -1;
  constructor(x, dir, db, work) {
    this.tags = new (require("./prefixes.cjs").Prefixes)();
    this.x = x;
    this.dir = dir;
    this.db = db;
    this.work = work;
    this.sql = statements(work);
    this.files = new Map(x.files.map((f) => [f.path, f.bytes]));
    this.verifier = new PinnedEvidence(EvidenceRevisions.create(x.origin, []), {
      read: (o, p) =>
        o.revision === x.origin.revision && o.repository === x.origin.repository
          ? this.files.get(p)
          : undefined,
    });
    const { publishedClaims, inverse } = terms();
    this.claims = publishedClaims;
    this.edges = new Edges(db, work, this.parts, inverse, (id) =>
      this.require(id),
    );
    this.members = new Members(db, work, this.parts, (r, final) =>
      this.encode(r, final),
    );
    this.positions = {
      get: (id) => this.get(id),
      has: (id) => /^urn:narys:sir:record:/.test(id) && !!this.get(id),
    };
    const get = (id) => {
      const a = this.sql.preimage.get(id);
      return a && JSON.parse(a.doc);
    };
    this.tokens = { get, has: (id) => get(id) !== undefined };
  }
  prefix(planned) {
    const plan = (this.plan = dbOpen(this.dir + "/stage.db", true));
    assert.equal(
      plan.prepare("SELECT binding FROM scope WHERE id='scope'").get().binding,
      planned.stamp,
    );
    this.head = planned.meta;
    this.fromPlan("<");
  }
  suffix() {
    this.fromPlan(">=");
    this.flush();
  }
  fromPlan(op) {
    for (const name of ["contexts", "records", "associations", "coverage"]) {
      const q = this.plan.prepare(
        "SELECT doc FROM " + name + " WHERE pos " + op + " ? ORDER BY pos",
      );
      for (const { doc } of q.iterate(7 * phases))
        this.emit(name, JSON.parse(doc));
    }
  }
  start(phase, index) {
    assert.equal(phase, 7);
    assert.equal(index, ++this.ordinal);
  }
  remember(id, p) {
    if (this.hot.size >= 16384) this.hot.clear();
    this.hot.set(id, p);
    return p;
  }
  get(id) {
    const hit = this.hot.get(id);
    if (hit) return hit;
    const row = this.sql.loc.get(key(id));
    if (row)
      return this.remember(id, {
        s: this.parts[row.f].s,
        f: row.f,
        i: row.i,
        n: row.n,
      });
  }
  require(id) {
    return must(this.positions, id);
  }
  shard(path) {
    let sh = this.paths.get(path);
    if (sh) return sh;
    const s = hex(JSON.stringify(["file", path]));
    assert(!this.byHash.has(s));
    sh = {
      s,
      f: this.parts.length,
      path,
      codec: encodeFor(s, this.positions, this.x.origin, this.tokens),
      n: 0,
      pages: [],
      relations: [],
      assessments: [],
    };
    this.parts.push(sh);
    this.paths.set(path, sh);
    this.byHash.set(s, sh);
    return sh;
  }
  emit(kind, v) {
    if (kind === "module") {
      this.names.add(v);
      return;
    }
    if (kind === "token") {
      const [digest, parts] = v;
      assert.equal(I.sha256(I.tuple(parts)), digest);
      this.countTokens += this.sql.token.run(
        digest,
        JSON.stringify(parts),
      ).changes;
      return;
    }
    const doc = JSON.stringify(v);
    if (kind !== "records") {
      assert(["associations", "coverage", "contexts"].includes(kind));
      const id =
        kind === "coverage" ? I.tuple([v.subjectId, v.analysis]) : v.id;
      if (!this.sql.add.run(kind, id, doc).changes) {
        this.duplicates++;
        if (this.sql.existing.get(kind, id).doc !== doc)
          throw Error("conflicting auxiliary row");
      }
      return;
    }
    const k = key(v.id);
    const path =
      v.kind === "SourceSpan"
        ? v.path
        : v.evidenceIds.length
          ? this.parts[this.require(v.evidenceIds[0]).f].path
          : null;
    const sh = this.shard(path),
      sig = Buffer.from(hex(doc), "hex");
    if (!this.sql.put.run(k, this.n, sh.f, sh.n, sig).changes) {
      this.duplicates++;
      if (!sig.equals(this.sql.loc.get(k).sig))
        throw Error("conflicting or reordered member");
      return;
    }
    const p = this.remember(v.id, { s: sh.s, f: sh.f, i: sh.n++, n: this.n++ });
    if (v.kind === "SourceRevision") {
      assert(
        ++this.seen === 1 &&
          this.head.sourceRevisionId === v.id &&
          v.repositoryIdentifier === this.x.origin.repository &&
          v.revisionIdentifier === this.x.origin.revision,
      );
      this.primary = { s: p.s, i: p.i };
    }
    if (v.kind === "SourceSpan") {
      assert.equal(v.revisionId, this.head.sourceRevisionId);
      this.verifier.verify(this.x.origin, v);
      const b = this.files
        .get(v.path)
        .subarray(v.startByte, v.endByteExclusive);
      this.sql.span.run(
        p.f,
        p.i,
        v.startByte,
        v.endByteExclusive,
        Buffer.from(hex(b), "hex"),
      );
      this.spanBytes += b.length;
      this.verified++;
    }
    if (v.contextId !== undefined) this.scopes.add(v.contextId);
    this.tags.add(0, v.id);
    mark(this.order.members, sh.s);
    const size = Buffer.byteLength(doc);
    this.pending.push([sh, v, size]);
    this.size += size;
    if (this.size >= 2 * 1024 * 1024 || this.pending.length >= 2048)
      this.flush();
  }
  flush() {
    for (const [sh, r, n] of this.pending)
      this.members.push(sh, this.encode(r, false), n);
    this.pending = [];
    this.size = 0;
  }
  encode(r, final) {
    const p = this.require(r.id),
      sh = this.parts[p.f];
    let item;
    try {
      item = sh.codec.record(r);
    } catch (e) {
      if (
        final ||
        !["unbound reference", "unsupported discriminator"].includes(e.message)
      )
        throw e;
      this.deferred++;
      return r;
    }
    if (this.claims.has(r.kind))
      for (const id of r.evidenceIds) {
        const pos = this.require(id);
        this.sql.cite.run(pos.f, pos.i);
      }
    this.edges.member(r, p);
    return item;
  }
  *rows(name) {
    for (const { doc } of this.sql.rows.iterate(name)) yield JSON.parse(doc);
  }
  // Resolve support from the exact endpoints, even when the target was emitted later.
  read(p) {
    return at(this.db, "members", this.parts[p.f].members, p.i);
  }
  fromRef(f, ref) {
    const part =
      typeof ref === "number" ? this.parts[f] : must(this.byHash, ref.s);
    const i = typeof ref === "number" ? ref : ref.i;
    assert(i >= 0 && i < part.n);
    return { s: part.s, f: part.f, i };
  }
  auxiliary() {
    for (const c of this.rows("contexts")) {
      assert(
        c.kind === "application-resolution" && /^app-[a-f0-9]{60}$/.test(c.id),
      );
      this.contexts.push(mapBody(c, (id) => relative(null, this.require(id))));
      this.scopes.delete(c.id);
    }
    assert.equal(this.scopes.size, 0, "unknown resolution context");
    let j = 0;
    for (const a of this.rows("associations")) {
      assert.equal(I.associationId(a.kind, a.sourceId, a.targetId), a.id);
      const src = this.require(a.sourceId),
        sh = this.parts[src.f],
        ids = new Map();
      for (const pos of [src, this.require(a.targetId)]) {
        for (const ref of this.read(pos).evidenceIds) {
          const p = this.fromRef(pos.f, ref);
          this.sql.cite.run(p.f, p.i);
          ids.set(p.f + ":" + p.i, relative(sh.s, p));
        }
      }
      const link = {
        associationId: null,
        supports: [
          {
            runId: null,
            basis: "deterministic",
            evidenceIds: [...ids.values()],
          },
        ],
      };
      sh.relations.push([mapBody({ ...a, id: null }, sh.codec.local), link]);
      this.tags.add(1, a.id);
      mark(this.order.relations, sh.s);
      this.edges.relation(a, j++);
    }
    for (const a of this.rows("coverage")) {
      const pos = this.require(a.subjectId),
        sh = this.parts[pos.f];
      if (a.status === "complete") assert.equal(a.gapIds.length, 0);
      if (a.status === "partial") assert(a.gapIds.length > 0);
      for (const id of a.gapIds) {
        const gap = this.require(id),
          r = this.read(gap),
          k = this.fromRef(gap.f, r.subjectId);
        assert(r.kind === "AnalysisGap" && k.f === pos.f && k.i === pos.i);
      }
      sh.assessments.push(mapBody(a, sh.codec.local));
      mark(this.order.assessments, sh.s);
    }
    this.edges.flush();
  }
  finish(meta, markTime) {
    assert(
      this.seen === 1 &&
        meta.schemaVersion === "0.1.0-draft.4" &&
        meta.analysisMode === "repository-static",
    );
    const { run, schemaVersion, analysisMode, ontology } = meta,
      x = this.x;
    assert(run.producer === "typescript" && run.startedAt === x.startedAt);
    this.members.finish();
    assert.equal(this.members.retries, this.deferred);
    markTime("members");
    this.auxiliary();
    markTime("joins");
    const rows = [];
    let logical = 0,
      unique = 0,
      retained = 0;
    for (const part of this.parts) {
      const spans = Array.from(this.sql.list.iterate(part.f), (r) => ({
        i: r.i,
        start: r.a,
        end: r.b,
        digest: Buffer.from(r.d).toString("hex"),
      }));
      const data = evidence(
        this.db,
        { spans, members: { length: part.n } },
        this.files.get(part.path),
      );
      retained += spans.length;
      logical += data?.logical ?? 0;
      unique += data?.unique ?? 0;
      const desc = {
        members: part.members,
        relations: vector(this.db, "relations", part.relations),
        assessments: vector(this.db, "assessments", part.assessments),
        edges: this.edges.file(part),
        evidence: data,
      };
      rows.push([part.s, this.db.put("file", desc)]);
      part.assessments = part.relations = null;
    }
    assert.equal(
      retained,
      this.work.prepare("SELECT count(*) n FROM cites").get().n,
      "non-span citation",
    );
    const db = this.db;
    const m = {
      policy,
      registry,
      repository: x.origin.repository,
      schemaVersion,
      analysisMode,
      ontology,
      producer: run.producer,
      version: run.producerVersion,
      workspaceRoots: x.workspaceRoots ?? [],
      primary: this.primary,
      files: new Tree(db, "files").build(rows),
      inputs: new Tree(db, "inputs").build(inputRows(x)),
      types: this.edges.types(),
      order: Object.fromEntries(
        Object.entries(this.order).map(([k, v]) => [k, vector(db, "order", v)]),
      ),
      logical,
      unique,
    };
    if (this.contexts.length) {
      m.contexts = vector(db, "contexts", this.contexts);
      m.byContext = new Tree(db, "context-index").build(
        this.contexts.map((c, i) => [hex(c.id), i]),
      );
    }
    const root = db.put("manifest", m);
    this.work.exec("COMMIT");
    markTime("archive");
    return {
      root,
      m,
      stats: {
        records: this.n,
        files: this.parts.length,
        verified: this.verified,
        spanBytes: this.spanBytes,
        retained,
        logical,
        unique,
        contexts: this.contexts.length,
        tokens: this.countTokens,
        directPages: this.members.sealed,
        referencesDeferred: this.deferred,
        partialBytes: this.members.spilled,
        tailHigh: this.members.hitHigh,
        contributions: this.edges.total,
        edgeBytes: this.edges.bytes,
        spilledPages: this.edges.spills,
        peakContributions: this.edges.peak,
      },
    };
  }
}
module.exports = { StreamWriter };
