import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const fixtureDir = fileURLToPath(new URL(".", import.meta.url));
const moduleDir = fileURLToPath(new URL("../../", import.meta.url));
const ontology = join(moduleDir, "ontology.ttl");
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const evidencePath = join(fixtureDir, "source-evidence.json");
const answersPath = join(fixtureDir, "expected-answers.json");
const evidence = readJson(evidencePath);
const answers = readJson(answersPath);
const queryNames = {
  "CQ-017": "cq-017-interaction.rq",
  "CQ-018": "cq-018-requests.rq",
  "CQ-019": "cq-019-destination.rq",
};

const targetProperty = "<urn:uuid:a66cc29b-47ba-4f9f-8112-c1a05eb44577>";
const resolutionProperty = "<urn:uuid:0c2555f6-35bc-46d6-9a26-c70192d5ab20>";
const evidenceQuery = `
  SELECT ?span ?file ?start ?end ?repository ?revision WHERE {
    ?span a <urn:uuid:33d3fd7d-c870-4af8-a8fd-0f11cc5e1e40> ; <urn:uuid:32ea5358-8a10-4f3f-8d1e-ad8eac16e832> ?file ; <urn:uuid:20833dcf-0448-40d7-9148-6504c0a3132a> ?start ;
        <urn:uuid:386b7792-45c7-441c-8887-cf9471d53909> ?end ; <urn:uuid:d0027d36-d5e3-4158-a7a7-57a3d9971628> ?pin .
    ?pin <urn:uuid:b168aea5-1e31-4b8a-8542-50f23c517198> ?repository ; <urn:uuid:608fcc54-6f93-42c2-909b-8b9d0eb567ff> ?revision .
  }
`;
const traceQuery = `
  PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
  SELECT ?segment ?call ?label ?next WHERE {
    ?action <urn:uuid:b854a426-9a9e-407e-9ca8-ef141c3c51b9> ?entry .
    ?entry <urn:uuid:70741495-5273-4c31-ac71-0e33fb7ac328> ?guard ; <urn:uuid:507db9ce-360b-43ef-bdb4-b52627da2bd5>* ?segment .
    ?segment <urn:uuid:803dc456-d270-4268-8e20-a93edbbe893f> ?call .
    ?call rdfs:label ?label .
    OPTIONAL { ?segment <urn:uuid:507db9ce-360b-43ef-bdb4-b52627da2bd5> ?next }
  }
`;

function run(command, args) {
  return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function select(graph, queryFile) {
  return JSON.parse(run("sparql", ["--data", graph, "--query", queryFile, "--results=JSON"]));
}

function writeQuery(temporary, name, query) {
  const path = join(temporary, name);
  writeFileSync(path, query);
  return path;
}

function sortedRows(rows) {
  return rows.map((row) => JSON.stringify(row)).sort();
}

function graphRows(result, columns, namespace) {
  assert.deepEqual(result.head.vars, columns);
  return result.results.bindings.map((row) => columns.map((column) => {
    const term = row[column];
    if (!term) return null;
    if (term.type !== "uri") return term.value;
    assert.ok(term.value.startsWith(namespace), `${column} leaves the pinned example namespace`);
    return term.value.slice(namespace.length);
  }));
}

function verifyPinnedSource() {
  const pins = {};
  for (const [sourceId, source] of Object.entries(evidence.sources)) {
    if (source.kind === "git") {
      assert.equal(run("git", ["cat-file", "-t", source.revision]).trim(), "commit");
    }
    const bytesByPath = new Map();
    const fileManifest = [];
    for (const [path, expected] of Object.entries(source.files).sort()) {
      const bytes = source.kind === "git"
        ? execFileSync("git", ["show", `${source.revision}:${path}`])
        : readFileSync(join(fixtureDir, "source", sourceId, path));
      const actual = sha256(bytes);
      assert.equal(actual, expected, `${sourceId} ${path}`);
      bytesByPath.set(path, bytes);
      fileManifest.push(`${actual}  ${path}\n`);
    }
    if (source.kind === "fixture") {
      assert.equal(sha256(fileManifest.join("")), source.revision, `${sourceId} revision`);
    }
    for (const [name, span] of Object.entries(source.spans)) {
      const lines = bytesByPath.get(span.file).toString("utf8").match(/[^\n]*\n|[^\n]+$/g);
      assert.ok(span.start >= 1 && span.start <= span.end && span.end <= lines.length);
      assert.equal(sha256(lines.slice(span.start - 1, span.end).join("")), span.sha256, `${sourceId} ${name}`);
    }
    pins[sourceId] = { revision: source.revision, files: bytesByPath.size, spans: Object.keys(source.spans).length };
  }
  const nativeSource = join(fixtureDir, "source", "native-dom");
  for (const file of ["setup.mjs", "config.mjs"]) run(process.execPath, ["--check", join(nativeSource, file)]);
  return pins;
}

function verifyGraphAnswers(graph, caseId, fixture, evidenceFile) {
  const source = evidence.sources[fixture.source];
  const results = {};
  for (const [question, name] of Object.entries(queryNames)) {
    const expected = answers[question];
    const columns = expected.columns;
    const result = select(graph, join(moduleDir, "queries", name));
    const actual = graphRows(result, columns, source.namespace);
    assert.deepEqual(sortedRows(actual), sortedRows(expected[caseId]), `${caseId} ${question}`);
    results[question] = { rows: actual.length, exactMatch: true };
  }
  const evidenceColumns = ["span", "file", "start", "end", "repository", "revision"];
  const actualSpans = graphRows(select(graph, evidenceFile), evidenceColumns, source.namespace);
  const expectedSpans = Object.entries(source.spans)
    .filter(([name]) => !fixture.omittedSpans.includes(name))
    .map(([name, span]) => [name, span.file, String(span.start), String(span.end), source.repository, source.revision]);
  assert.deepEqual(sortedRows(actualSpans), sortedRows(expectedSpans), `${caseId} evidence spans`);
  for (const file of fixture.withheldFiles) {
    assert.ok(Object.hasOwn(source.files, file));
    assert.ok(!actualSpans.some(([, path]) => path === file), `${caseId} retained a withheld-file citation`);
  }
  return { questions: results, pinnedSpans: actualSpans.length };
}

function verifyNarysTrace(graph, traceFile) {
  const columns = ["segment", "call", "label", "next"];
  const actual = graphRows(select(graph, traceFile), columns, evidence.sources.narys.namespace);
  const expected = [
    ["accepted", "submit-callback-call", "setup.onSubmit(input.trim())", "mutation-path"],
    ["mutation-path", "client-call", "WorkspaceViewClient.setup(workspaceId, path)", "request-path"],
    ["request-path", "fetch-call", "fetch", null],
  ];
  assert.deepEqual(sortedRows(actual), sortedRows(expected));
  return expected.map(([, , label]) => label);
}

function readTriples(graph) {
  return new Set(run("riot", ["--output=NT", graph]).trim().split("\n"));
}

function verifyWithholding(fullGraph, partialGraph) {
  const full = readTriples(fullGraph);
  const partial = readTriples(partialGraph);
  const namespace = evidence.sources["native-dom"].namespace;
  const removed = [...full].filter((triple) => !partial.has(triple));
  const added = [...partial].filter((triple) => !full.has(triple));
  const expectedRemoved = [...full].filter((triple) =>
    ["target", "import-span", "config-span"].some((subject) => triple.startsWith(`<${namespace}${subject}> `))
    || triple === `<${namespace}request> ${targetProperty} <${namespace}target> .`
    || triple === `<${namespace}request> ${resolutionProperty} "resolved-relative" .`);
  assert.equal(removed.length, 17);
  assert.deepEqual(removed.sort(), expectedRemoved.sort());
  assert.deepEqual(added, [`<${namespace}request> ${resolutionProperty} "unresolved" .`]);
  return { withheldFiles: ["config.mjs"], removedFacts: removed.length, addedFacts: added.length, requestIriPreserved: true };
}

function reasonAgainstDestination(temporary, graph, name, expectedConsistent) {
  const namespace = evidence.sources["native-dom"].namespace;
  const negative = `
[] a <http://www.w3.org/2002/07/owl#NegativePropertyAssertion> ;
    <http://www.w3.org/2002/07/owl#sourceIndividual> <${namespace}request> ;
    <http://www.w3.org/2002/07/owl#assertionProperty> ${targetProperty} ;
    <http://www.w3.org/2002/07/owl#targetIndividual> <${namespace}target> .
`;
  const input = join(temporary, `${name}.ttl`);
  writeFileSync(input, readFileSync(ontology, "utf8") + "\n" + readFileSync(graph, "utf8") + negative);
  const probe = spawnSync("robot", [
    "reason", "--reasoner", "hermit", "--equivalent-classes-allowed", "asserted-only",
    "--input", input, "--output", join(temporary, `${name}.owl`),
  ], { encoding: "utf8" });
  if (probe.error) throw probe.error;
  const output = probe.stderr + probe.stdout;
  assert.equal(probe.status, expectedConsistent ? 0 : 1, output);
  if (!expectedConsistent) assert.match(output, /inconsistent ontology|ontology is inconsistent/i);
  return expectedConsistent ? "consistent" : "inconsistent as expected";
}

function verifyInstances() {
  const directory = mkdtempSync(join(tmpdir(), "narys-frontend-instances-"));
  try {
    const pins = verifyPinnedSource();
    const graphs = Object.fromEntries(Object.keys(evidence.cases).map((id) => [id, join(fixtureDir, `${id}.ttl`)]));
    const evidenceFile = writeQuery(directory, "source-span-check.rq", evidenceQuery);
    const traceFile = writeQuery(directory, "trace-check.rq", traceQuery);
    const graphChecks = {};
    for (const [id, fixture] of Object.entries(evidence.cases)) {
      graphChecks[id] = verifyGraphAnswers(graphs[id], id, fixture, evidenceFile);
    }
    const narysTrace = verifyNarysTrace(graphs.narys, traceFile);
    const full = graphs["native-dom"];
    const partial = graphs["native-dom-unresolved"];
    const withholding = verifyWithholding(full, partial);
    const nonEntailment = {
      candidateTarget: evidence.sources["native-dom"].namespace + "target",
      withheldWithNegatedTarget: reasonAgainstDestination(directory, partial, "withheld-negative", true),
      completeWithNegatedTarget: reasonAgainstDestination(directory, full, "full-negative-control", false),
    };
    const checkedFiles = [
      fileURLToPath(import.meta.url), ontology, evidencePath, answersPath, ...Object.values(graphs),
      ...Object.values(queryNames).map((name) => join(moduleDir, "queries", name)),
    ];
    const inputs = Object.fromEntries(checkedFiles.map((file) => [relative(process.cwd(), file), sha256(readFileSync(file))]));
    return { status: "passed", pins, graphChecks, narysTrace, withholding, nonEntailment, inputs };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

console.log(JSON.stringify(verifyInstances(), null, 2));
