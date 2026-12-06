import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = import.meta.dirname;
const module = join(directory, "../..");
const schema = join(module, "validation-reports/composed-stage-5.ttl");
const index = JSON.parse(readFileSync(join(directory, "source-evidence.json"), "utf8"));
const namespace = "urn:narys:backend-sql-bridge:representative:";
const fixture = (name) => join(directory, `${name}.ttl`);
const query = (name) => join(module, "queries", `${name}.rq`);
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const ordered = (rows) => rows.map((row) => JSON.stringify(Object.entries(row).sort())).sort();
const equalRows = (actual, expected, message) => assert.deepEqual(ordered(actual), ordered(expected), message);

function execute(program, args) {
  const result = spawnSync(program, args, { encoding: "utf8", timeout: 120_000 });
  if (result.error) throw result.error;
  return result;
}

function output(program, args) {
  const result = execute(program, args);
  assert.equal(result.status, 0, `${program}: ${result.stderr}${result.stdout}`);
  return result.stdout;
}

function select(files, queryFile, framework) {
  const result = JSON.parse(output("sparql", [...files.map((file) => `--data=${file}`), `--query=${queryFile}`, "--results=JSON"]));
  const local = `${namespace}${framework}:`;
  return result.results.bindings.map((row) => Object.fromEntries(Object.entries(row).map(([field, binding]) => [
    field, binding.type === "uri" && binding.value.startsWith(local) ? binding.value.slice(local.length) : binding.value,
  ])));
}

function verifySourcePins() {
  assert.equal(index.schemaVersion, 1);
  for (const [framework, source] of Object.entries(index.sources)) {
    const root = join(directory, "source", framework);
    const names = Object.keys(source.files).sort();
    assert.deepEqual(readdirSync(root).sort(), names);
    const lines = new Map();
    for (const name of names) {
      const bytes = readFileSync(join(root, name));
      assert.equal(hash(bytes), source.files[name], `${framework}/${name}`);
      lines.set(name, bytes.toString("utf8").replace(/\n$/, "").split("\n"));
    }
    const manifest = names.map((name) => `${source.files[name]}  ${name}\n`).join("");
    assert.equal(source.revision, `sha256:${hash(manifest)}`);
    for (const [id, span] of Object.entries(source.spans)) {
      assert.ok(span.startLine > 0 && span.startLine <= span.endLine && span.endLine <= lines.get(span.path).length, id);
      assert.equal(lines.get(span.path).slice(span.startLine - 1, span.endLine).join("\n"), span.text, `${framework}/${id}`);
    }
  }
}

const flaskPath = ["source-postRoute", "source-guard", "source-insert", "source-storageImport", "source-storage"];
const fastifyPath = ["source-mount", "source-postRoute", "source-guard", "source-serviceCall", "source-serviceSetup",
  "source-saveCall", "source-storageSetup", "source-storage"];
const expectedPaths = {
  flask: [["api", "apiAccepted", ["source-mountApi", ...flaskPath]], ["v2", "v2Accepted", ["source-mountV2", ...flaskPath]]],
  fastify: [["api", "apiSave", fastifyPath]],
};

function expectedWrites(framework, resolved) {
  return expectedPaths[framework].flatMap(([mount, segment, pathSpans]) => {
    const result = {
      app: framework === "flask" ? "app" : "storageApp",
      operation: `${mount}Post`, method: "POST", path: `/${mount}/files`, segment,
      handoff: `${mount}Handoff`, callable: "insertTarget", claim: `${mount}Claim`,
      effect: "insertEffect", writtenTarget: "writtenTarget", written: "files", action: "insert",
      guard: framework === "flask" ? "not filename" : "!filename", guardValue: "false",
    };
    const roles = {
      "write-path": pathSpans,
      effect: framework === "flask" ? ["source-insertSql"] : ["source-insertSql", "source-runInsert"],
    };
    if (resolved) {
      Object.assign(result, { database: "database", table: "filesTable" });
      roles["table-binding"] = ["source-allocation", "source-schema"];
    }
    return Object.entries(roles).flatMap(([role, spans]) => spans.map((span) => ({ ...result, role, span })));
  });
}

function expectedWriters(framework) {
  return expectedPaths[framework].flatMap(([mount]) => {
    const common = { database: "database", table: "filesTable", claim: `${mount}Claim`, operation: `${mount}Post`, schemaEvidence: "source-schema" };
    return [
      { ...common, column: "idColumn", columnName: "id", typeName: "INTEGER", key: "primaryKey" },
      { ...common, column: "filenameColumn", columnName: "filename", typeName: "TEXT" },
    ];
  });
}

function assertProjection(rows) {
  // This test model groups the checked claim rows by the currently visible endpoints.
  const expected = new Map([
    ["false,false", ["app/database:apiClaim,v2Claim"]],
    ["true,false", ["apiPost/database:apiClaim", "v2Post/database:v2Claim"]],
    ["false,true", ["app/filesTable:apiClaim,v2Claim"]],
    ["true,true", ["apiPost/filesTable:apiClaim", "v2Post/filesTable:v2Claim"]],
  ]);
  for (const sourceOpen of [false, true]) {
    for (const targetOpen of [false, true]) {
      const groups = new Map();
      for (const row of rows) {
        const key = `${sourceOpen ? row.operation : row.app}/${targetOpen ? row.table : row.database}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(row);
      }
      const result = [...groups].map(([key, group]) => `${key}:${[...new Set(group.map(({ claim }) => claim))].sort().join(",")}`).sort();
      assert.deepEqual(result, expected.get(`${sourceOpen},${targetOpen}`));
      equalRows([...groups.values()].flat(), rows, "projection preserves claim rows and source evidence");
    }
  }
}

const temporary = mkdtempSync(join(tmpdir(), "narys-bridge-instances-"));
const writeTemporary = (name, body) => {
  const path = join(temporary, name);
  writeFileSync(path, body);
  return path;
};

function assertEvidence(graphName, evidenceQuery) {
  const { framework, spans, withheld } = index.graphs[graphName];
  const source = index.sources[framework];
  const expected = spans.map((span) => {
    const { path, startLine, endLine } = source.spans[span];
    assert.ok(!withheld.some((range) => path === range.path && startLine <= range.endLine && endLine >= range.startLine), span);
    return { span, repository: source.repository, revision: source.revision, path, start: String(startLine), end: String(endLine) };
  });
  equalRows(select([fixture(graphName)], evidenceQuery, framework), expected, `${graphName} evidence spans`);
}

function assertConformance(name, framework) {
  const data = [schema, fixture(name)];
  const graph = writeTemporary(`${name}-asserted.ttl`, output("riot", ["--output=TTL", ...data]));
  for (const owner of ["backend", "sql_database"]) {
    const shapes = join(module, "..", owner, "shapes.ttl");
    const report = output("shacl", ["validate", "--shapes", shapes, "--data", graph]);
    assert.match(report, /sh:conforms\s+true/);
  }
  const integrityQueries = [
    query("relationship-integrity-violations"),
    join(module, "../backend/queries/relationship-integrity-violations.rq"),
    join(module, "../sql_database/queries/key-integrity-violations.rq"),
  ];
  for (const path of integrityQueries) assert.deepEqual(select(data, path, framework), [], `${name} ${path}`);
}

function assertNonEntailment() {
  for (const graphName of ["flask-unresolved", "flask"]) {
    const negative = `
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix ex: <${namespace}flask:> .
[] a owl:NegativePropertyAssertion ; owl:sourceIndividual ex:writtenTarget ;
   owl:assertionProperty <urn:uuid:77b29894-55ce-49fe-80f3-4f9d0ac253cf> ; owl:targetIndividual ex:filesTable .
`;
    const negativeGraph = writeTemporary(`${graphName}-negative.ttl`, negative);
    const graph = writeTemporary(`${graphName}-with-negative.ttl`, output("riot", ["--output=TTL", schema, fixture(graphName), negativeGraph]));
    const result = execute("robot", ["reason", "--reasoner", "hermit", "--input", graph]);
    if (graphName === "flask-unresolved") assert.equal(result.status, 0, result.stderr);
    else {
      assert.notEqual(result.status, 0);
      assert.match(`${result.stdout}${result.stderr}`, /inconsistent/i);
    }
  }
}

try {
  verifySourcePins();
  const evidenceQuery = writeTemporary("evidence.rq", `SELECT ?span ?repository ?revision ?path ?start ?end WHERE {
    ?span a <urn:uuid:33d3fd7d-c870-4af8-a8fd-0f11cc5e1e40> ;
          <urn:uuid:d0027d36-d5e3-4158-a7a7-57a3d9971628> ?pin ;
          <urn:uuid:32ea5358-8a10-4f3f-8d1e-ad8eac16e832> ?path ;
          <urn:uuid:20833dcf-0448-40d7-9148-6504c0a3132a> ?start ;
          <urn:uuid:386b7792-45c7-441c-8887-cf9471d53909> ?end .
    ?pin <urn:uuid:b168aea5-1e31-4b8a-8542-50f23c517198> ?repository ;
         <urn:uuid:608fcc54-6f93-42c2-909b-8b9d0eb567ff> ?revision .
  }`);
  const forward = query("cq-001-003-write-claims");
  const reverse = query("cq-002-table-writers");
  const calls = query("cq-003-written-calls");
  const cases = {};
  for (const [name, { framework, spans }] of Object.entries(index.graphs)) {
    assertEvidence(name, evidenceQuery);
    assertConformance(name, framework);
    const hasWrite = name !== "fastify-unresolved-implementation";
    const resolved = name === "flask" || name === "fastify";
    const writes = select([schema, fixture(name)], forward, framework);
    const writers = select([schema, fixture(name)], reverse, framework);
    equalRows(writes, hasWrite ? expectedWrites(framework, resolved) : [], `${name} write claims`);
    equalRows(writers, resolved ? expectedWriters(framework) : [], `${name} table writers and schema`);
    const callPaths = select([schema, fixture(name)], calls, framework);
    if (framework === "fastify") {
      const storageCall = { operation: "apiPost", segment: "apiSave", text: "this.repository.save" };
      equalRows(callPaths, [
        { operation: "apiPost", segment: "apiAccepted", text: "service.create", binding: "serviceBinding", callable: "serviceTarget" },
        { operation: "loggingPost", segment: "loggingAccepted", text: "service.create", binding: "serviceBinding", callable: "serviceTarget" },
        { operation: "loggingPost", segment: "loggingSave", text: "this.repository.save", binding: "loggingBinding", callable: "loggingTarget" },
        resolved ? { ...storageCall, binding: "insertBinding", callable: "insertTarget" }
          : { ...storageCall, gap: "The selected repository implementation source repository.mjs is withheld." },
      ], `${name} selected call paths`);
    }
    cases[name] = { verifiedSourceSpans: spans.length, writes, writers, callPaths };
  }
  const unresolved = new Set(output("riot", ["--output=NTRIPLES", fixture("flask-unresolved")]).trim().split("\n"));
  const complete = new Set(output("riot", ["--output=NTRIPLES", fixture("flask")]).trim().split("\n"));
  assert.ok(unresolved.size < complete.size && [...unresolved].every((triple) => complete.has(triple)), "unresolved case retains the same asserted facts");
  assertProjection(cases.flask.writes);
  assertNonEntailment();

  const flask = readFileSync(fixture("flask"), "utf8");
  const wrongScope = flask.replace(":writtenTarget <urn:uuid:77b29894-55ce-49fe-80f3-4f9d0ac253cf> :filesTable .",
    ":writtenTarget <urn:uuid:77b29894-55ce-49fe-80f3-4f9d0ac253cf> :otherFilesTable .");
  assert.notEqual(wrongScope, flask);
  const staleSpan = /(:source-allocation a[^\n]*\n    <urn:uuid:d0027d36-d5e3-4158-a7a7-57a3d9971628>) :revision/;
  const stale = flask.replace(staleSpan, "$1 :olderRevision") + `
:olderRevision a <urn:uuid:6ffdb784-c1e2-4c6d-bde8-1c647ed101d2> ;
    <urn:uuid:b168aea5-1e31-4b8a-8542-50f23c517198> "${index.sources.flask.repository}" ;
    <urn:uuid:608fcc54-6f93-42c2-909b-8b9d0eb567ff> "sha256:${"0".repeat(64)}" .
`;
  assert.ok(staleSpan.test(flask));
  for (const [name, body] of [["wrong-scope", wrongScope], ["stale-table-evidence", stale]]) {
    const graph = writeTemporary(`${name}.ttl`, body);
    equalRows(select([schema, graph], forward, "flask"), expectedWrites("flask", false), name);
    assert.deepEqual(select([schema, graph], reverse, "flask"), [], `${name} reverse lookup`);
  }
  console.log(JSON.stringify({ cases, projectionStates: 4, nonEntailmentChecks: 2, negativeMutations: ["wrong-scope", "stale-table-evidence"] }, null, 2));
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
