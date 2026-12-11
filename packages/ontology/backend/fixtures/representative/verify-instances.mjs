import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = import.meta.dirname;
const module = join(directory, "../..");
const ontologyFile = join(module, "ontology.ttl");
const ontology = readFileSync(ontologyFile, "utf8");
const coreOntology = readFileSync(join(module, "../software/ontology.ttl"), "utf8");
const index = JSON.parse(readFileSync(join(directory, "source-evidence.json"), "utf8"));
const expected = JSON.parse(readFileSync(join(directory, "expected-answers.json"), "utf8"));
const questionFiles = {
  "CQ-013": "cq-013-operations.rq",
  "CQ-014": "cq-014-guards.rq",
  "CQ-015": "cq-015-call-traces.rq",
  "CQ-016": "cq-016-unresolved.rq",
};
const property = new Map(
  Array.from((coreOntology + "\n" + ontology).matchAll(/<(urn:uuid:[\da-f-]+)> a owl:(?:ObjectProperty|DatatypeProperty|Class) ;\n(?:    [^\n]*\n)*?    rdfs:label "([^"]+)"@en/g),
    ([, iri, label]) => [label, `<${iri}>`]),
);
const term = (name) => {
  assert.ok(property.has(name), name);
  return property.get(name);
};
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const rowsInOrder = (rows) => rows.map((row) => JSON.stringify(row)).sort();
const namespace = (framework) => `urn:narys:backend:representative:${framework}:`;
const fixture = (name) => join(directory, `${name}.ttl`);

function command(program, args) {
  const result = spawnSync(program, args, { encoding: "utf8", timeout: 120_000 });
  if (result.error) throw result.error;
  return result;
}

function output(program, args) {
  const result = command(program, args);
  assert.equal(result.status, 0, `${program} ${result.stderr}${result.stdout}`);
  return result.stdout;
}

function select(graph, queryFile, localNamespace) {
  const result = JSON.parse(output("sparql", [
    `--data=${ontologyFile}`, `--data=${graph}`, `--query=${queryFile}`, "--results=JSON",
  ]));
  return result.results.bindings.map((row) => result.head.vars.map((name) => {
    const binding = row[name];
    if (!binding) return null;
    return binding.type === "uri" && binding.value.startsWith(localNamespace)
      ? binding.value.slice(localNamespace.length)
      : binding.value;
  }));
}

function checkPins() {
  assert.equal(index.schemaVersion, 1);
  for (const [framework, entry] of Object.entries(index.frameworks)) {
    const source = join(directory, "source", framework);
    const filenames = Object.keys(entry.files).sort();
    assert.deepEqual(readdirSync(source).sort(), filenames);
    const sourceLines = new Map();
    for (const file of filenames) {
      const bytes = readFileSync(join(source, file));
      assert.equal(hash(bytes), entry.files[file], `${framework}/${file} digest`);
      sourceLines.set(file, bytes.toString("utf8").replace(/\n$/, "").split("\n"));
    }
    const revisionInput = filenames.map((file) => `${entry.files[file]}  ${file}\n`).join("");
    assert.equal(entry.revision, `sha256:${hash(revisionInput)}`);
    for (const [id, span] of Object.entries(entry.spans)) {
      const lines = sourceLines.get(span.path);
      assert.ok(lines && span.startLine >= 1 && span.startLine <= span.endLine && span.endLine <= lines.length, id);
      assert.equal(lines.slice(span.startLine - 1, span.endLine).join("\n"), span.text, `${framework}/${id} source span`);
    }
  }
}

function checkQuestion(name, question, graph = fixture(name)) {
  const group = namespace(index.graphs[name].framework);
  const query = join(module, "queries", questionFiles[question]);
  const actual = select(graph, query, group);
  assert.deepEqual(rowsInOrder(actual), rowsInOrder(expected[name][question]), `${name} ${question}`);
}

function verifyCoverageSubset(partial, withheld, evidenceLinks, assertedTriples) {
  const complete = index.graphs[partial].framework;
  const full = new Set(assertedTriples[complete]);
  const gap = ` ${term("has unresolved detail")} `;
  const retained = assertedTriples[partial].filter((line) => !line.includes(gap));
  assert.ok(retained.length < full.size);
  assert.ok(retained.every((line) => full.has(line)), `${partial}: unsupported new triple`);
  const spans = index.frameworks[complete].spans;
  assert.ok(withheld.length > 0);
  assert.ok(evidenceLinks.every(([, span]) => !withheld.includes(spans[span].path)));
}

function negativeAssertion(subject, relation, object) {
  return `[] a owl:NegativePropertyAssertion ;
    owl:sourceIndividual :${subject} ;
    owl:assertionProperty ${term(relation)} ;
    owl:targetIndividual :${object} .`;
}

function reasonOverTemporaryGraph(temporary, name, extra, shouldPass) {
  const input = join(temporary, `reason-${name}.ttl`);
  const candidate = readFileSync(fixture(name), "utf8");
  writeFileSync(input, `${ontology}\n${candidate}\n${extra}\n`);
  const args = ["reason", "--reasoner", "hermit", "--input", input,
    "--output", join(temporary, `reason-${name}.owl`)];
  const result = command("robot", args);
  if (shouldPass) {
    assert.equal(result.status, 0, result.stderr + result.stdout);
  } else {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr + result.stdout, /inconsistent ontology|ontology is inconsistent/i);
  }
}

function checkNonEntailments(temporary) {
  reasonOverTemporaryGraph(temporary, "flask-partial", `
    :apiPostRegistration ${term("registers route")} :postRoute .
    ${negativeAssertion("apiPostRegistration", "exposes HTTP operation", "apiPost")}
    ${negativeAssertion("apiAccepted", "has selected call binding", "insertBinding")}
  `, true);
  reasonOverTemporaryGraph(temporary, "fastify-partial", `
    ${negativeAssertion("apiSave", "has selected call binding", "insertBinding")}
    ${negativeAssertion("apiSave", "has data-access handoff", "apiHandoff")}
  `, true);
  reasonOverTemporaryGraph(temporary, "fastify", negativeAssertion("apiSave", "has data-access handoff", "apiHandoff"), false);
  console.log("HermiT: four absent relationships are not entailed. Contradicting the complete handoff makes the graph inconsistent.");
}

function verify() {
  checkPins();
  assert.deepEqual(Object.keys(expected).sort(), Object.keys(index.graphs).sort());
  const temporary = mkdtempSync(join(tmpdir(), "narys-backend-instances-"));
  try {
    const spanQuery = join(temporary, "spans.rq");
    writeFileSync(spanQuery, `SELECT ?span ?file ?start ?end ?repository ?revision WHERE {
      ?span a ${term("Source span")} ; ${term("has source path")} ?file ;
             ${term("has start line")} ?start ; ${term("has end line")} ?end ;
             ${term("is at source revision")} ?source .
      ?source ${term("has repository identifier")} ?repository ; ${term("has revision identifier")} ?revision .
    }`);
    const evidenceQuery = join(temporary, "evidence.rq");
    writeFileSync(evidenceQuery, `SELECT ?subject ?span WHERE { ?subject ${term("has source evidence")} ?span }`);
    const asserted = {};
    for (const [name, { framework, spans, withheld }] of Object.entries(index.graphs)) {
      const uri = namespace(framework);
      const sources = index.frameworks[framework];
      for (const question of Object.keys(questionFiles)) checkQuestion(name, question);
      assert.deepEqual(select(fixture(name), join(module, "queries/relationship-integrity-violations.rq"), uri), []);
      const expectedSpans = spans.map((id) => {
        const { path, startLine, endLine } = sources.spans[id];
        return [id, path, String(startLine), String(endLine), sources.repository, sources.revision];
      });
      assert.deepEqual(rowsInOrder(select(fixture(name), spanQuery, uri)), rowsInOrder(expectedSpans), `${name} graph spans`);
      const evidence = select(fixture(name), evidenceQuery, uri);
      assert.deepEqual([...new Set(evidence.map(([, span]) => span))].sort(), [...spans].sort(), `${name} used source spans`);
      const claims = Object.entries(expected[name].proof);
      const expectedEvidence = claims.flatMap(([claim, spanNames]) => spanNames.map((span) => [claim, span]));
      const anchors = new Set(claims.map(([claim]) => claim));
      assert.deepEqual(rowsInOrder(evidence.filter(([claim]) => anchors.has(claim))), rowsInOrder(expectedEvidence), `${name} binding and handoff evidence`);
      asserted[name] = output("riot", ["--output=NTRIPLES", fixture(name)]).trim().split("\n");
      if (withheld.length) verifyCoverageSubset(name, withheld, evidence, asserted);
      console.log(`${name}: four exact answer sets, source pins, and relationship integrity passed`);
    }

    const alteredMount = join(temporary, "altered-mount.ttl");
    const originalFlask = readFileSync(fixture("flask"), "utf8");
    const mutatedFlask = originalFlask.replace('"/api/files"', '"/invented/files"');
    assert.notEqual(mutatedFlask, originalFlask);
    writeFileSync(alteredMount, mutatedFlask);
    assert.throws(() => checkQuestion("flask", "CQ-013", alteredMount), /flask CQ-013/);
    const inventedHandoff = join(temporary, "invented-handoff.ttl");
    writeFileSync(inventedHandoff, readFileSync(fixture("fastify-partial"), "utf8")
      + `\n:apiSave ${term("has data-access handoff")} :apiHandoff .\n`);
    assert.throws(() => checkQuestion("fastify-partial", "CQ-015", inventedHandoff), /fastify-partial CQ-015/);
    console.log("Exact-answer mutations detected an altered mount and a handoff without implementation evidence.");
    checkNonEntailments(temporary);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

verify();
