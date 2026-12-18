"use strict";
const { I, worker, assert, hash } = require("./baseline/env.cjs");
const { DatabaseSync } = require("node:sqlite");
const { StructuralKnowledge } = worker(
  "./src/feature/semantic-model/domain/structural-knowledge.ts",
);
const { OntologySelection } = worker(
  "./src/feature/semantic-model/domain/ontology-selection.ts",
);
const { sirPins, sirSchemaVersion } = worker(
  "@narys/semantic-model/domain/generated/sir-pins",
);
const phases = 2 ** 48,
  unit = 2 ** 32;
function dbOpen(path, readonly = false) {
  const db = new DatabaseSync(path, { readOnly: readonly });
  db.exec(
    "PRAGMA cache_size=-12288;PRAGMA temp_store=FILE;PRAGMA mmap_size=0;",
  );
  // Disposable isolated scratch. No journal interoperability or public visibility.
  if (!readonly) db.exec("PRAGMA journal_mode=OFF;PRAGMA synchronous=OFF;");
  return db;
}
class Ledger {
  constructor(path, stamp) {
    const db = (this.db = dbOpen(path));
    if (stamp)
      assert.equal(
        db.prepare("SELECT binding FROM scope WHERE id='scope'").get().binding,
        stamp,
      );
    this.table = {};
    for (const kind of ["records", "associations", "contexts", "coverage"]) {
      if (!stamp)
        db.exec(
          "CREATE TABLE " +
            kind +
            "(pos INTEGER PRIMARY KEY,id TEXT UNIQUE NOT NULL,doc TEXT NOT NULL)",
        );
      this.table[kind] = {
        put: db.prepare(
          "INSERT INTO " + kind + " VALUES (?,?,?) ON CONFLICT(id) DO NOTHING",
        ),
        byId: db.prepare("SELECT pos,doc FROM " + kind + " WHERE id=?"),
        update: db.prepare("UPDATE " + kind + " SET pos=?,doc=? WHERE id=?"),
      };
    }
    this.names = new Set(["software"]);
    this.start(0, 0);
    this.duplicates = 0;
    db.exec("BEGIN");
  }
  start(phase, index) {
    assert(Number.isSafeInteger(index) && index >= 0 && index < 65536);
    this.initial = this.pos = phase * phases + unit * index;
    assert(Number.isSafeInteger(this.pos));
  }
  emit(kind, v) {
    if (kind === "module") {
      this.names.add(v);
      return;
    }
    assert(++this.pos - this.initial < unit);
    const id = kind === "coverage" ? I.tuple([v.subjectId, v.analysis]) : v.id;
    const doc = JSON.stringify(v);
    const t = this.table[kind];
    if (t.put.run(this.pos, id, doc).changes === 1) return;
    this.duplicates++;
    const hit = t.byId.get(id);
    if (hit.doc !== doc && I.serialize(JSON.parse(hit.doc)) !== I.serialize(v))
      throw Error("conflicting " + kind + " across partitions");
    // Preserve the first logical position and the last equivalent spelling.
    if (this.pos < hit.pos || hit.doc !== doc)
      t.update.run(
        Math.min(this.pos, hit.pos),
        this.pos < hit.pos ? hit.doc : doc,
        id,
      );
  }
  find(id) {
    const row = this.table.records.byId.get(id);
    return row && row.pos <= this.pos ? JSON.parse(row.doc) : undefined;
  }
}
function storeFor(sink) {
  return class ShadowKnowledge extends StructuralKnowledge {
    constructor(origin, run) {
      super(origin, run);
      this.run = run;
    }
    establish(row) {
      sink.emit("records", row);
    }
    associate(row) {
      sink.emit("associations", row);
    }
    resolveIn(row) {
      sink.emit("contexts", row);
    }
    assess(row) {
      sink.emit("coverage", row);
    }
    find(id) {
      return sink.find(id);
    }
    useOntology(mod) {
      sink.emit("module", mod);
    }
    assemble() {
      const ontology = {
        ...sirPins,
        modules: OntologySelection.closureFor(sink.names).validationModules,
      };
      return {
        schemaVersion: sirSchemaVersion,
        sourceRevisionId: this.revision.id,
        analysisMode: "repository-static",
        ontology,
        run: this.run,
      };
    }
  };
}
function readonly(db) {
  const get = db.prepare(
    "SELECT doc FROM records WHERE id=? AND pos < " + 7 * phases,
  );
  return (id) => {
    const row = get.get(id);
    return row ? JSON.parse(row.doc) : undefined;
  };
}
function receipt(run, org, code, project, owned, slots) {
  return hash(JSON.stringify([run, org, code, project, owned, slots]));
}
function combined(meta, names) {
  const ontology = {
    ...meta.ontology,
    modules: OntologySelection.closureFor(
      new Set([...meta.ontology.modules, ...names]),
    ).validationModules,
  };
  return { ...meta, ontology };
}
module.exports = {
  Ledger,
  dbOpen,
  storeFor,
  readonly,
  receipt,
  phases,
  unit,
  combined,
};
