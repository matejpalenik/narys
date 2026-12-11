import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const modulePath = fileURLToPath(new URL("../../", import.meta.url));
const examplesPath = fileURLToPath(new URL(".", import.meta.url));
const ontologyPath = join(modulePath, "ontology.ttl");
const ontology = readFileSync(ontologyPath, "utf8");
const manifest = JSON.parse(readFileSync(join(modulePath, "validation.json"), "utf8"));
const evidence = JSON.parse(readFileSync(join(examplesPath, "source-evidence.json"), "utf8"));
const seenQuestions = new Set();
let spanCount = 0;

for (const source of evidence.files) {
  const bytes = readFileSync(join(examplesPath, "source", source.path));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), source.sha256, source.path);
  const lines = bytes.toString("utf8").trimEnd().split("\n");
  for (const span of source.spans) {
    assert.ok(
      Number.isInteger(span.start) && Number.isInteger(span.end) &&
      span.start >= 1 && span.end >= span.start && span.end <= lines.length,
      source.path,
    );
    assert.equal(lines.slice(span.start - 1, span.end).join("\n"), span.text, span.role);
    for (const question of span.questions) seenQuestions.add(question);
    spanCount += 1;
  }
}
assert.deepEqual([...seenQuestions].sort(), [...manifest.requiredQuestions].sort());
console.log(`Matched ${spanCount} spans in ${evidence.files.length} pinned source files to all eight questions.`);

function run(executable, args) {
  return execFileSync(executable, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function graph(caseName) {
  return join(examplesPath, `${caseName}.ttl`);
}

function triples(graphPath) {
  return run("riot", ["--output=NTRIPLES", graphPath]).trim().split("\n").filter(Boolean);
}

function answer(graphPath, query) {
  return JSON.parse(run("sparql", [
    `--data=${graphPath}`, `--query=${join(modulePath, "queries", query)}`, "--results=JSON",
  ]));
}

const caseTriples = new Map(
  ["postgresql", "postgresql-partial", "sqlite", "sqlite-declaration"]
    .map((caseName) => [caseName, triples(graph(caseName))]),
);
for (const source of evidence.files) {
  for (const span of source.spans) {
    for (const caseName of span.graphs) {
      const asserted = caseTriples.get(caseName);
      assert.ok(asserted, caseName);
      for (const subject of span.subjects) {
        assert.ok(asserted.some((triple) => triple.startsWith(`<${subject}> `)), `${caseName} ${subject}`);
      }
    }
  }
}
console.log("Every cited source subject is present in its listed graphs.");

for (const [complete, partial] of [
  ["postgresql", "postgresql-partial"],
  ["sqlite", "sqlite-declaration"],
]) {
  const completeTriples = new Set(caseTriples.get(complete));
  const partialTriples = caseTriples.get(partial);
  assert.ok(partialTriples.length < completeTriples.size, partial);
  assert.ok(partialTriples.every((triple) => completeTriples.has(triple)), partial);
}
console.log("Both boundary graphs contain only facts retained from their complete counterparts.");

for (const caseName of ["postgresql", "postgresql-partial", "sqlite", "sqlite-declaration"]) {
  const result = answer(graph(caseName), "key-integrity-violations.rq");
  assert.deepEqual(result.results.bindings, [], caseName);
}
console.log("All four representative graphs passed the ordered-key and counterpart integrity query.");

const propertyIris = new Map(
  [...ontology.matchAll(/^<(urn:uuid:[^>]+)> a owl:ObjectProperty ;\n(?:    [^\n]+\n)*?    rdfs:label "(.+)"@en/gm)]
    .map(([, iri, label]) => [label, iri]),
);
const ordinal = ontology.match(/^<(urn:uuid:[^>]+)> a owl:DatatypeProperty ;\n(?:    [^\n]+\n)*?    rdfs:label "ordinal position"@en/m)?.[1];
assert.ok(ordinal);

function zeroEdges(subject, relation, inverse = false) {
  const iri = propertyIris.get(relation);
  assert.ok(iri, relation);
  const property = inverse ? `[ owl:inverseOf <${iri}> ]` : `<${iri}>`;
  return `<urn:narys:sql-example:${subject}> a [
    a owl:Restriction ;
    owl:onProperty ${property} ;
    owl:maxCardinality "0"^^xsd:nonNegativeInteger
  ] .\n`;
}

const scratch = mkdtempSync(join(tmpdir(), "narys-sql-cq-"));
try {
  // Keep the index structurally valid but reverse its declared key order.
  const swappedGraph = join(scratch, "reversed-index.nt");
  const original = caseTriples.get("postgresql");
  const owner = `<urn:narys:sql-example:pg:index-owner> <${ordinal}> `;
  const created = `<urn:narys:sql-example:pg:index-created> <${ordinal}> `;
  const ownerLine = original.find((line) => line.startsWith(owner));
  const createdLine = original.find((line) => line.startsWith(created));
  assert.ok(ownerLine && createdLine);
  writeFileSync(swappedGraph, original.map((line) => {
    if (line === ownerLine) return owner + createdLine.slice(created.length);
    if (line === createdLine) return created + ownerLine.slice(owner.length);
    return line;
  }).join("\n") + "\n");
  assert.equal(answer(swappedGraph, "cq-005-key-order.rq").boolean, false);
  console.log("The index-order answer rejects a fixture with the two key positions swapped.");

  const zeroTargetEdges = ["pg:users-ref", "pg:role-ref", "pg:rename-target"]
    .map((ref) => zeroEdges(ref, "resolves to")).join("");
  const zeroExecutions = zeroEdges("sq:insert", "executes statement definition", true);
  const tests = [
    ["postgresql-partial", zeroTargetEdges, true],
    ["postgresql", zeroTargetEdges, false],
    ["sqlite-declaration", zeroExecutions, true],
    ["sqlite", zeroExecutions, false],
    ["sqlite", zeroEdges("sq:file-target", "uses database server"), true],
    ["postgresql", zeroEdges("pg:destination", "uses database server"), false],
  ];
  for (const [caseName, restriction, consistent] of tests) {
    const axioms = join(scratch, "restriction.ttl");
    const input = join(scratch, "combined.ttl");
    writeFileSync(axioms,
      "@prefix owl: <http://www.w3.org/2002/07/owl#> .\n" +
      "@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .\n" + restriction,
    );
    writeFileSync(input, run("riot", ["--output=TTL", ontologyPath, graph(caseName), axioms]));
    const result = spawnSync("robot", [
      "reason", "--reasoner", "hermit", "--input", input, "--output", join(scratch, "reasoned.owl"),
    ], { encoding: "utf8" });
    const output = `${result.stdout}\n${result.stderr}`;
    assert.ifError(result.error);
    if (consistent) {
      assert.equal(result.status, 0, `${caseName}\n${output}`);
    } else {
      assert.equal(result.status, 1, `${caseName}\n${output}`);
      assert.match(output, /inconsistent ontology|ontology is inconsistent|InconsistentOntologyException/i);
    }
  }
  console.log("Six HermiT checks distinguished unresolved bindings, no executions, and no server from their asserted counterparts.");
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
