"use strict";
// Load the checkout's producer in an isolated module. Only the scheduler and
// the knowledge sink change. Never transpile or execute a target repository.
const { worker, fs, assert, hash } = require("./baseline/env.cjs");
const { createRequire } = require("node:module"),
  ts = worker("typescript");
const root = "./src/feature/semantic-model/infrastructure/analysis/";
function load(file, source, bindings) {
  const out = ts.transpileModule(source, {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  assert.equal(out.diagnostics.length, 0);
  const values = {};
  const fn = new Function(
    "exports",
    "require",
    ...Object.keys(bindings),
    out.outputText,
  );
  fn(values, createRequire(file), ...Object.values(bindings));
  return values;
}
function replace(source, at, value) {
  assert(
    source.includes(at) && source.indexOf(at) === source.lastIndexOf(at),
    "producer boundary changed: " + at,
  );
  return source.replace(at, () => value);
}
function slice(source, left, right) {
  const start = source.indexOf(left),
    end = source.indexOf(right, start + left.length);
  assert(start >= 0 && end > start, "producer boundary changed");
  return source.slice(start, end);
}
function producer(Store, dispatch) {
  const file = worker.resolve(root + "typescript-sir-analysis.ts");
  let text = fs.readFileSync(file, "utf8");
  const schedule = slice(
    text,
    "    const programs = selection.projects.map",
    "    const unexamined =",
  );
  const action = slice(
    schedule,
    "      const eligible =",
    "    }\n    for (const { declarations, sources } of programs)\n      declarations.establishBrowserRequests",
  );
  const program = slice(
    schedule,
    "      const program = this.#program",
    "      const sources = program.",
  );
  const partition = replace(
    replace(program, "selection.projects.length > 1", "multi"),
    "const program = this.#program",
    "const program = restore.program ?? this.#program",
  );
  text = replace(text, "new StructuralKnowledge(", "new ShadowStore(");
  text = replace(
    text,
    schedule,
    `
   runSchedule({
     files,workspaceRoots,selection,examined,programCounts,knowledge,input,digests,nextKnowledge,
     open:(project)=>{
       ${program}
       return {program,declarations};
     },
     isSource:(path)=>TypeScriptSirAnalysis.#isSource(path)
   });
   nextKnowledge.establishApplications();
 `,
  );
  text = replace(
    text,
    "  static #isSource",
    `
   public analyzePartition({files,workspaceRoots,input,digests,knowledge,sharedInputs,implementations,project,multi},restore){
     const links=new TypeScriptWorkspaceLinks(files,workspaceRoots,TypeScriptSirAnalysis.#virtualRoot);
     const evidence=new TypeScriptSourceEvidence(input.origin,knowledge,digests);
     // Body extraction uses compiler and declaration resolution only. A new
     // route dependency here must fail, never silently change route ownership.
     const nextRoutes=Object.freeze({}),nextKnowledge=Object.freeze({});
     const build=restore.materialize;
     ${partition}
     const sources=restore(program,declarations);
     ${action}
   }
   static #isSource`,
  );
  text = replace(
    text,
    "class TypeScriptDeclarations {",
    "class TypeScriptDeclarations { get bodySlots(){return this.#bodies;}",
  );
  const m = load(file, text, { ShadowStore: Store, runSchedule: dispatch });
  return { compiler: new m.TypeScriptSirAnalysis(), code: hash(text) };
}
// Expose internal read-only helpers to avoid a second ontology or claim list.
function domain(name, adapt) {
  const file = createRequire(
    worker.resolve("@narys/semantic-model/domain/sir-draft"),
  ).resolve("./" + name + ".ts");
  assert(file.endsWith(".ts"));
  return load(file, adapt(fs.readFileSync(file, "utf8")), {});
}
function terms() {
  const { SirRdfStatements } = domain("sir-rdf-statements", (src) =>
    replace(
      src,
      "export class SirRdfStatements {",
      "export class SirRdfStatements { static inverse(row){const m=new Map();this.#writeInverse(row,m);return m.values();}",
    ),
  );
  const { publishedClaims } = domain("retained-source-evidence", (src) =>
    replace(src, "const publishedClaims:", "export const publishedClaims:"),
  );
  return { inverse: (r) => SirRdfStatements.inverse(r), publishedClaims };
}
// Reuse the production block and binding rules on bounded batches. Skip
// only the synthetic repeated primary row used to seed each local batch.
function layout() {
  return domain("sir-assembly", (src) =>
    replace(
      src,
      "export class SirAssembly {",
      `export class SirAssembly {
   public static chunk(source,rows){
    const instance=new SirAssembly({sourceRevisionId:source.id,records:[source,...rows]});
    return {members:instance.#members, bindings:instance.#bindings, explicit:instance.#explicit.slice(1)};
   }`,
    ),
  ).SirAssembly.chunk;
}
module.exports = { producer, terms, root, ts, layout };

// Open the existing structural fact mapper as a forward-only iterator. The
// order, predicates, overrides, and supports remain owned by SirProvenance.
// Keep the independent production graph and provenance validators intact.
module.exports.factIterator = function () {
  const type = domain("sir-provenance", (src) => {
    src = replace(
      src,
      "public static deterministic(",
      "public static *deterministic(",
    );
    src = replace(
      src,
      "): FactProvenance[] {\n    for (const { record,",
      "): Generator<FactProvenance> {\n    for (const { record,",
    );
    src = replace(
      src,
      "facts.push({ subjectId: record.id, predicateIri: predicate, object, supports });",
      "yield { subjectId: record.id, predicateIri: predicate, object, supports };",
    );
    return replace(src, "    return facts;", "    return;");
  }).SirProvenance;
  return type.deterministic.bind(type);
};
// Reuse the domain's revision, association and interval checks, including
// source verification. No grant, checked draft or publication is constructed.
module.exports.revisionChecks = function () {
  return domain("sir-draft", (src) =>
    replace(
      src,
      "export class SirDraft {",
      `export class SirDraft {
 public static members(candidate,source){
   const d=new SirDraft(candidate);
   for(const r of candidate.records)d.#establishRecord(r);
   for(const q of candidate.associations)d.#establishAssociation(q);
   d.#verifyRevisionRecords();
   return {records:d.#records,links:d.#associations,verified:d.verifyEvidence(source.source,source.primary,source.dependencies)};
 }
`,
    ),
  ).SirDraft.members;
};
