import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const directory = fileURLToPath(new URL(".", import.meta.url));
const bridge = join(directory, "../..");
const frontend = join(bridge, "../frontend");
const backend = join(bridge, "../backend");
const schema = join(bridge, "validation-reports/composed-stage-5.ttl");
const inputs = {};
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const namespaces = {
  nf: "urn:narys:frontend:example:narys-f262cd016389:",
  dom: "urn:narys:frontend:example:native-dom:",
  ja: "urn:narys:frontend-backend-bridge:example:narys:",
  jd: "urn:narys:frontend-backend-bridge:example:native-dom:",
  sx: "urn:narys:frontend-backend-bridge:example:two-app:",
};
const prefixes = `PREFIX u: <urn:uuid:>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX sh: <http://www.w3.org/ns/shacl#>
`;
const receivingOperation = "4ae4197e-1f57-47fd-a16b-2acdbd2edad5";
const temporary = mkdtempSync(join(tmpdir(), "narys-http-bridge-"));
const read = (file) => {
  const bytes = readFileSync(file);
  inputs[relative(bridge, file)] = sha(bytes);
  return bytes.toString("utf8");
};
const write = (name, value) => {
  const path = join(temporary, name);
  writeFileSync(path, value);
  return path;
};
const run = (tool, args) => execFileSync(tool, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const compact = (term) => {
  if (!term) return null;
  if (term.type !== "uri") return term.value;
  for (const [prefix, iri] of Object.entries(namespaces)) {
    if (term.value.startsWith(iri)) return prefix + ":" + term.value.slice(iri.length);
  }
  return term.value;
};

function query(graph, sparql) {
  const file = write("query.rq", prefixes + sparql);
  const result = JSON.parse(run("sparql", ["--data", graph, "--query", file, "--results=JSON"]));
  if (typeof result.boolean === "boolean") return result.boolean;
  return result.results.bindings.map((row) => result.head.vars.map((column) => compact(row[column])));
}

const requestQuery = `
SELECT ?assessment ?state ?action ?actionLabel ?path ?request ?method ?call ?expression ?destinationState ?address WHERE {
  ?assessment a u:996b4660-60d7-49b6-b35f-ce30bcadc1a6 ;
    u:20277cd0-5c11-4be4-b6f9-09418c217327 ?state ;
    u:a6936e99-608e-453b-9c12-382dc2ca423e ?path ;
    u:e81fc3e2-97e4-4a67-8a7d-11595532eb81 ?request .
  ?action u:b854a426-9a9e-407e-9ca8-ef141c3c51b9 ?path .
  ?element u:45f4cdee-c27d-4fe4-b352-d21866f7d681 ?action ; rdfs:label ?actionLabel .
  ?request u:dfc6f7a2-ed99-41f3-9666-84c873aefd37 ?method ;
    u:d4e00d11-934c-4aac-8e7d-caba8f10b100 ?call ;
    u:94cfcb8a-f683-46e3-b6a9-7f8995ab54ec/u:ed525d34-13ee-41ca-b83a-c307b7c7d9f9 ?expression ;
    u:0c2555f6-35bc-46d6-9a26-c70192d5ab20 ?destinationState .
  OPTIONAL { ?request u:a66cc29b-47ba-4f9f-8112-c1a05eb44577/u:c98942b5-a3d3-4129-9b3c-14605497a8b7 ?address }
}
`;
const receiverQuery = `
SELECT ?assessment ?app ?appLabel ?operation ?handler ?span WHERE {
  ?assessment u:de0b2615-a17f-4a3b-8a24-f283ee6b0c10 ?app .
  OPTIONAL { ?app rdfs:label ?appLabel }
  OPTIONAL {
    ?assessment u:${receivingOperation} ?operation .
    OPTIONAL {
      ?operation u:bf861a2f-a2b0-4da6-8126-5fb634acb3ce/u:8381b6fe-d7c4-4021-967d-5c5536201000 ?callable .
      ?callable u:6c334868-bb1e-4d44-ade9-e9bf3cc5a6f7 ?handler ;
        u:c4512662-4bdc-4721-971a-bb0540e210a4 ?span .
    }
  }
}
`;
const routesQuery = `
SELECT ?app ?registration ?operation ?method ?pattern ?repo ?revision WHERE {
  ?app u:5ac0e39b-25a8-4e17-9ced-e958503d934b ?registration .
  ?registration u:e0ae5a23-c89b-4418-9838-519254c81dd3 ?operation .
  ?operation u:8798e322-3665-4e9a-bd44-78791a12a622 ?method ;
    u:9e4263cb-1986-4779-aec7-2766dddd7926 ?pattern ;
    u:c4512662-4bdc-4721-971a-bb0540e210a4/u:d0027d36-d5e3-4158-a7a7-57a3d9971628 ?pin .
  ?pin u:b168aea5-1e31-4b8a-8542-50f23c517198 ?repo ; u:608fcc54-6f93-42c2-909b-8b9d0eb567ff ?revision .
} ORDER BY ?app
`;
const roleQuery = `
SELECT ?role ?span WHERE {
  VALUES (?role ?property) {
    ("request" u:4abd94ae-f442-4e69-8cc6-6c0d14bc83d3)
    ("application" u:3fbbff96-00da-4a52-ba56-6e30add1d577)
    ("operation" u:cf4823c5-d377-4ebe-8ba8-ee949d121733)
  }
  ?assessment a u:996b4660-60d7-49b6-b35f-ce30bcadc1a6 ; ?property ?span .
} ORDER BY ?role ?span
`;
const spanQuery = `
SELECT ?span ?file ?start ?end ?repo ?revision WHERE {
  ?span a u:33d3fd7d-c870-4af8-a8fd-0f11cc5e1e40 ;
    u:32ea5358-8a10-4f3f-8d1e-ad8eac16e832 ?file ; u:20833dcf-0448-40d7-9148-6504c0a3132a ?start ;
    u:386b7792-45c7-441c-8887-cf9471d53909 ?end ; u:d0027d36-d5e3-4158-a7a7-57a3d9971628 ?pin .
  ?pin u:b168aea5-1e31-4b8a-8542-50f23c517198 ?repo ; u:608fcc54-6f93-42c2-909b-8b9d0eb567ff ?revision .
} ORDER BY ?span
`;

function verifySources(supplemental, original) {
  const expected = {};
  const authoredFiles = new Map();
  for (const [id, source] of Object.entries(supplemental.sources)) {
    for (const [name, span] of Object.entries(source.spans)) {
      const file = span.file;
      let bytes;
      if (id === "narys") {
        bytes = execFileSync("git", ["show", `${source.revision}:${file}`]);
      } else {
        bytes = Buffer.from(read(join(directory, "source/two-app", file)));
        authoredFiles.set(file, sha(bytes));
      }
      assert.equal(sha(bytes), span.fileSha256, file);
      const lines = bytes.toString("utf8").match(/[^\n]*\n|[^\n]+$/g);
      assert.equal(sha(lines.slice(span.start - 1, span.end).join("")), span.sha256, name);
      expected[name] = [file, String(span.start), String(span.end), source.repository, source.revision];
    }
  }
  const manifest = [...authoredFiles.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([file, hash]) => `${hash}  ${file}\n`).join("");
  assert.equal(sha(manifest), supplemental.sources["two-app"].revision);
  for (const [id, prefix] of [["narys", "nf"], ["native-dom", "dom"]]) {
    const source = original.sources[id];
    for (const [name, span] of Object.entries(source.spans)) {
      const bytes = id === "narys"
        ? execFileSync("git", ["show", `${source.revision}:${span.file}`])
        : Buffer.from(read(join(frontend, "fixtures/representative/source/native-dom", span.file)));
      assert.equal(sha(bytes), source.files[span.file], span.file);
      const lines = bytes.toString("utf8").match(/[^\n]*\n|[^\n]+$/g);
      assert.equal(sha(lines.slice(span.start - 1, span.end).join("")), span.sha256, name);
      expected[`${prefix}:${name}`] = [span.file, String(span.start), String(span.end), source.repository, source.revision];
    }
  }
  return expected;
}

function checkScope(module, sources, name) {
  const moduleSchema = read(join(module, "ontology.ttl"));
  const shapes = join(module, "shapes.ttl");
  read(shapes);
  const scoped = write(name + ".ttl", [moduleSchema, ...sources].join("\n"));
  const report = write(name + "-shacl.ttl", run("shacl", ["validate", "--shapes", shapes, "--data", scoped]));
  const conforms = query(report, "ASK { [] a sh:ValidationReport ; sh:conforms true }");
  assert.equal(conforms, true, readFileSync(report, "utf8"));
  return "conforms";
}

function checkWitness(caseId, graph, property, subject, target, consistent) {
  const ontology = "http://www.w3.org/2002/07/owl#";
  const expand = (value) => {
    const [prefix, name] = value.split(":");
    return `<${namespaces[prefix]}${name}>`;
  };
  const denial = `
[] a <${ontology}NegativePropertyAssertion> ;
    <${ontology}sourceIndividual> ${expand(subject)} ;
    <${ontology}assertionProperty> <urn:uuid:${property}> ;
    <${ontology}targetIndividual> ${expand(target)} .
`;
  const input = write(caseId + "-witness.ttl", [read(schema), read(graph), denial].join("\n"));
  const result = spawnSync("robot", ["reason", "--reasoner", "hermit", "--input", input,
    "--output", join(temporary, caseId + "-witness.owl")], { encoding: "utf8" });
  if (result.error) throw result.error;
  const output = result.stdout + result.stderr;
  assert.equal(result.status, consistent ? 0 : 1, output);
  if (!consistent) assert.match(output, /inconsistent ontology|ontology is inconsistent/i);
  return consistent ? "consistent with denial" : "denial contradicts asserted relation";
}

try {
  const index = JSON.parse(read(join(directory, "source-evidence.json")));
  const original = JSON.parse(read(join(frontend, "fixtures/representative/source-evidence.json")));
  const answers = JSON.parse(read(join(directory, "expected-answers.json")));
  const expectedSpans = verifySources(index, original);
  const results = {};
  const graphs = {};
  for (const [caseId, files] of Object.entries(index.cases)) {
    const front = files.frontend.map((file) => read(join(directory, file)));
    const back = files.backend.map((file) => read(join(directory, file)));
    const overlay = read(join(directory, files.bridge));
    const graph = join(directory, caseId + ".ttl");
    graphs[caseId] = graph;
    assert.equal(read(graph), "# Joint fixture. Assembled from the inputs in source-evidence.json.\n\n"
      + [...front, ...back, overlay].join("\n"), caseId);
    const request = query(graph, requestQuery);
    const receiver = query(graph, receiverQuery);
    const routes = query(graph, routesQuery);
    const roles = query(graph, roleQuery);
    const resolved = query(graph, `ASK { ?assessment u:${receivingOperation} ?operation }`);
    const exact = { request, receiver, routes, roles, resolved };
    assert.deepEqual(exact, answers[caseId], caseId);
    const spans = Object.fromEntries(query(graph, spanQuery).map(([id, ...coords]) => [id, coords]));
    for (const [id, coords] of Object.entries(spans)) assert.deepEqual(coords, expectedSpans[id], id);
    for (const id of [...roles.map(([, span]) => span), ...receiver.flatMap((row) => row[5] ? [row[5]] : [])]) {
      assert.deepEqual(spans[id], expectedSpans[id], id);
      assert.ok(spans[id], id);
    }
    const withheld = caseId === "native-dom-unresolved" ? "config.mjs"
      : caseId === "two-app-unresolved" ? "app-a/setup.mjs" : null;
    if (withheld) assert.ok(!Object.values(spans).some(([file]) => file === withheld), caseId);
    const frontendScope = checkScope(frontend, front, caseId + "-frontend");
    const backendScope = back.length ? checkScope(backend, back, caseId + "-backend") : "no backend facts";
    results[caseId] = { ...exact, frontendScope, backendScope, verifiedSpanCount: Object.keys(spans).length, withheld };
  }

  const destination = "a66cc29b-47ba-4f9f-8112-c1a05eb44577";
  const witnesses = {
    "native-destination-withheld": checkWitness("dom-withheld", graphs["native-dom-unresolved"], destination, "dom:request", "dom:target", true),
    "native-destination-complete-control": checkWitness("dom-control", graphs["native-dom"], destination, "dom:request", "dom:target", false),
    "app-a-registration-withheld": checkWitness("app-a-withheld", graphs["two-app-unresolved"], receivingOperation, "sx:assessment", "sx:operation-a", true),
    "app-b-still-ineligible": checkWitness("app-b-withheld", graphs["two-app-unresolved"], receivingOperation, "sx:assessment", "sx:operation-b", true),
    "app-a-resolved-control": checkWitness("app-a-control", graphs["two-app"], receivingOperation, "sx:assessment", "sx:operation-a", false),
  };
  const faultyGraph = read(graphs["two-app"]).replace("4ae4197e-1f57-47fd-a16b-2acdbd2edad5> sx:operation-a",
    "4ae4197e-1f57-47fd-a16b-2acdbd2edad5> sx:operation-b")
    .replace("cf4823c5-d377-4ebe-8ba8-ee949d121733> sx:route-a-span",
      "cf4823c5-d377-4ebe-8ba8-ee949d121733> sx:route-b-span");
  const mutation = write("wrong-app.ttl", read(schema) + "\n" + faultyGraph);
  const bridgeShapes = join(bridge, "shapes.ttl");
  read(bridgeShapes);
  const report = write("wrong-app-shacl.ttl", run("shacl", ["validate", "--shapes", bridgeShapes, "--data", mutation]));
  assert.equal(query(report, 'ASK { [] a sh:ValidationReport ; sh:conforms false }'), true);
  assert.deepEqual(query(report, "SELECT ?message WHERE { ?result a sh:ValidationResult ; sh:resultMessage ?message }"),
    [["The receiving operation must be exposed by a registration of the selected application."]]);

  read(fileURLToPath(import.meta.url));
  console.log(JSON.stringify({ cases: results, witnesses,
    wrongApplicationMutation: "rejected by application ownership check",
    inputs: Object.fromEntries(Object.entries(inputs).sort()) }, null, 2));
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
