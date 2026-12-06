import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const extension = join(here, "../..");
const frontend = join(extension, "../frontend");
const backend = join(extension, "../backend");
const bridge = join(extension, "../frontend_backend_bridge");
const composed = join(extension, "validation-reports/composed-stage-5.ttl");
const temporary = mkdtempSync(join(tmpdir(), "narys-next-app-router-"));
const inputs = {};
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const namespaces = {
  n: "urn:narys:next-app-router:example:narys:",
  nf: "urn:narys:frontend:example:narys-f262cd016389:",
  ja: "urn:narys:frontend-backend-bridge:example:narys:",
  cv: "urn:narys:next-app-router:example:control-value:",
  ct: "urn:narys:next-app-router:example:control-type-only:",
};
const sparqlPrefixes = Object.entries(namespaces).map(([name, iri]) => `PREFIX ${name}: <${iri}>`).join("\n");
const turtlePrefixes = Object.entries(namespaces).map(([name, iri]) => `@prefix ${name}: <${iri}> .`).join("\n");
const rdfPrefixes = sparqlPrefixes + "\nPREFIX sh: <http://www.w3.org/ns/shacl#>\n";
const owl = "http://www.w3.org/2002/07/owl#";

function read(path) {
  const bytes = readFileSync(path);
  inputs[relative(extension, path)] = sha(bytes);
  return bytes.toString("utf8");
}

function write(name, value) {
  const path = join(temporary, name);
  writeFileSync(path, value);
  return path;
}

function tool(program, args) {
  return execFileSync(program, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function compact(term) {
  if (!term) return null;
  if (term.type !== "uri") return term.value;
  for (const [prefix, iri] of Object.entries(namespaces)) {
    if (term.value.startsWith(iri)) return prefix + ":" + term.value.slice(iri.length);
  }
  return term.value;
}

function query(data, sparql) {
  const file = write("query.rq", rdfPrefixes + sparql);
  const answer = JSON.parse(tool("sparql", ["--data", data, "--query", file, "--results=JSON"]));
  if (typeof answer.boolean === "boolean") return answer.boolean;
  return answer.results.bindings.map((row) => answer.head.vars.map((column) => compact(row[column])));
}

const terms = new Map();
for (const owner of [backend, extension, bridge]) {
  const schema = read(join(owner, "ontology.ttl"));
  for (const [, iri, label] of schema.matchAll(/(<urn:uuid:[^>]+>) a owl:(?:Class|ObjectProperty|DatatypeProperty) ;(?:(?!^<)[\s\S])*?rdfs:label "([^"]+)"@en/gm)) {
    terms.set(label, iri);
  }
}
function p(label) {
  assert.ok(terms.has(label), label);
  return terms.get(label);
}

const workspaceQuery = `
SELECT ?page ?use ?name ?specifier ?prop ?expression ?outcome ?barrel ?reExport ?entry ?directiveFile ?line ?end WHERE {
  n:home-entry ${p("has component use")} ?use ;
    ${p("has entry callable")}/${p("has callable name")} ?page .
  ?use ${p("has written component name")} ?name ;
    ${p("has component reference")}/${p("has module specifier")} ?specifier ;
    ${p("has first resolution")} ?first ;
    ${p("has supplied prop")} ?supplied .
  ?supplied ${p("has prop name")} ?prop ; ${p("has written prop expression")} ?expression .
  ?first ${p("has module resolution outcome")} ?outcome .
  OPTIONAL { ?first ${p("has located module")} ?barrel }
  OPTIONAL { ?first ${p("continues with resolution")}/${p("assesses module reference")}/${p("has module specifier")} ?reExport }
  OPTIONAL { ?use ${p("has resolved client entry")} ?entry }
  n:workspace-entry ${p("has client directive evidence")} ?directive .
  ?directive ${p("has source path")} ?directiveFile ; ${p("has start line")} ?line ; ${p("has end line")} ?end .
}
`;
const runtimeQuery = `
SELECT ?context ?use ?module ?entry ?name ?span WHERE {
  VALUES ?module { n:view-contract cv:status-module ct:status-module }
  ?use ${p("has used module")} ?module ; ${p("has module use context")} ?context ;
    ${p("has context entry")} ?entry ; ${p("has source evidence")} ?span ;
    ${p("has first resolution")}/${p("assesses module reference")}/${p("has referenced export name")} ?name .
} ORDER BY ?context ?use
`;
const typeQuery = `
SELECT ?binding ?name ?usage ?outcome ?module WHERE {
  ?binding ${p("has module reference usage")} ?usage ; ${p("has referenced export name")} ?name .
  FILTER (?usage = "type-only")
  ?finding ${p("assesses module reference")} ?binding ; ${p("has module resolution outcome")} ?outcome ;
    ${p("has located module")} ?module .
  FILTER NOT EXISTS {
    ?use a ${p("Module use in context")} ;
      ${p("has first resolution")}/${p("continues with resolution")}*/${p("assesses module reference")} ?binding .
  }
}
`;
const ordinaryQuery = `
SELECT ?module ?callable ?name ?file ?registration WHERE {
  ?callable a ${p("Callable")} ; ${p("has callable name")} ?name ; ${p("has source evidence")} ?span .
  ?module a ${p("Source module")} ; ${p("has source evidence")} ?span .
  ?span ${p("has source path")} ?file .
  FILTER (?file = "src/helpers/setup.ts")
  OPTIONAL {
    ?evidence ${p("has route handler file")} ?module .
    OPTIONAL { ?evidence ${p("supports route registration")} ?registration }
  }
}
`;
const setupQuery = `
SELECT ?assessment ?request ?app ?registration ?operation ?handler ?name ?method ?path ?segment ?runtime ?exportSpan ?runtimeSpan WHERE {
  n:setup-framework ${p("has checked application")} ?app ;
    ${p("supports route registration")} ?registration ; ${p("supports registered operation")} ?operation ;
    ${p("has written method export name")} ?method ; ${p("has method export evidence")} ?exportSpan ;
    ${p("has route handler file")} ?file .
  ?app ${p("has route registration")} ?registration .
  ?registration ${p("exposes HTTP operation")} ?operation .
  ?operation ${p("has HTTP method")} ?method ; ${p("has mounted path template")} ?path ;
    ${p("has HTTP handler binding")}/${p("binding has callable")} ?handler .
  ?handler ${p("has callable name")} ?name .
  ?file ${p("has written dynamic route segment")} ?segment ; ${p("has declared route runtime")} ?runtime ;
    ${p("has source evidence")} ?runtimeSpan .
  ?runtimeSpan ${p("has start line")} 5 ; ${p("has end line")} 5 .
  ?assessment ${p("has receiving operation")} ?operation ; ${p("has assessed request")} ?request .
}
`;
const spanQuery = `
SELECT ?span ?file ?start ?end ?repository ?revision WHERE {
  ?span a ${p("Source span")} ; ${p("has source path")} ?file ; ${p("has start line")} ?start ;
    ${p("has end line")} ?end ; ${p("is at source revision")} ?pin .
  ?pin ${p("has repository identifier")} ?repository ; ${p("has revision identifier")} ?revision .
}
`;

function sourceIndex(index) {
  const coords = {};
  const authored = {};
  for (const [name, source] of Object.entries(index.sources)) {
    const bytesByPath = new Map();
    const manifest = [];
    for (const path of Object.keys(source.files).sort()) {
      const file = source.files[path];
      const bytes = source.kind === "git"
        ? execFileSync("git", ["show", `${source.revision}:${path}`])
        : Buffer.from(read(join(here, file.file)));
      assert.equal(sha(bytes), file.sha256, path);
      bytesByPath.set(path, bytes);
      manifest.push(`${file.sha256}  ${path}\n`);
    }
    if (source.kind === "authored") {
      assert.equal(sha(manifest.join("")), source.revision);
      authored[name] = Object.fromEntries([...bytesByPath].map(([path, bytes]) => [path, sha(bytes)]));
    }
    for (const [name, span] of Object.entries(source.spans)) {
      const lines = bytesByPath.get(span.file).toString("utf8").match(/[^\n]*\n|[^\n]+$/g);
      assert.equal(sha(lines.slice(span.start - 1, span.end).join("")), span.sha256, name);
      coords[name] = [span.file, String(span.start), String(span.end), source.repository, source.revision];
    }
  }
  const value = authored["control-value"];
  const typeOnly = authored["control-type-only"];
  assert.deepEqual(Object.keys(value), Object.keys(typeOnly));
  assert.deepEqual(Object.keys(value).filter((file) => value[file] !== typeOnly[file]), ["src/status-panel.tsx"]);
  return coords;
}

function addPreviousSpans(coords) {
  const old = [
    {
      file: join(bridge, "fixtures/representative/source-evidence.json"),
      transform: (span) => span,
    },
    {
      file: join(frontend, "fixtures/representative/source-evidence.json"),
      transform: (span) => "nf:" + span,
    },
  ];
  for (const input of old) {
    const source = JSON.parse(read(input.file)).sources.narys;
    for (const [id, span] of Object.entries(source.spans)) {
      const bytes = execFileSync("git", ["show", `${source.revision}:${span.file}`]);
      assert.equal(sha(bytes), span.fileSha256 ?? source.files[span.file], span.file);
      const lines = bytes.toString("utf8").match(/[^\n]*\n|[^\n]+$/g);
      assert.equal(sha(lines.slice(span.start - 1, span.end).join("")), span.sha256, id);
      coords[input.transform(id)] = [span.file, String(span.start), String(span.end), source.repository, source.revision];
    }
  }
}

function inspectPins(graph, coords, prefixes, withheld) {
  const spans = query(graph, spanQuery);
  const expected = Object.entries(coords)
    .filter(([id, [file]]) => prefixes.some((prefix) => id.startsWith(prefix + ":")) && !withheld.includes(file))
    .map(([id]) => id).sort();
  assert.deepEqual(spans.map(([id]) => id).sort(), expected, graph);
  for (const [id, ...actual] of spans) {
    assert.deepEqual(actual, coords[id], id);
  }
  return spans.length;
}

function shapeReport(graph, shapes, name) {
  read(shapes);
  return write(name + "-shacl.ttl", tool("shacl", ["validate", "--shapes", shapes, "--data", graph]));
}

function conforms(graph, shapes, name) {
  const report = shapeReport(graph, shapes, name);
  assert.equal(query(report, "ASK { [] a sh:ValidationReport ; sh:conforms true }"), true, readFileSync(report, "utf8"));
  return "conforms";
}

function requireFinding(graph, shapes, name, focus, rule) {
  const report = shapeReport(graph, shapes, name);
  assert.equal(query(report, "ASK { [] a sh:ValidationReport ; sh:conforms false }"), true);
  assert.deepEqual(query(report, `SELECT ?node ?shape WHERE { ?r a sh:ValidationResult ; sh:focusNode ?node ; sh:sourceShape ?shape }`),
    [[focus, "urn:narys:next-app-router:shape:" + rule]]);
  return rule;
}

function reasonWitness(graph, name, denial, consistent) {
  const input = write(name + "-witness.ttl", read(composed) + "\n" + read(graph) + "\n"
    + turtlePrefixes + "\n" + denial);
  const result = spawnSync("robot", ["reason", "--reasoner", "hermit", "--input", input,
    "--output", join(temporary, name + "-reasoned.owl")], { encoding: "utf8" });
  if (result.error) throw result.error;
  const output = result.stdout + result.stderr;
  assert.equal(result.status, consistent ? 0 : 1, output);
  if (!consistent) assert.match(output, /inconsistent ontology|ontology is inconsistent/i);
  return consistent ? "consistent with denial" : "denial contradicts asserted facts";
}

function denyClient() {
  return `[] a <${owl}NegativePropertyAssertion> ;
    <${owl}sourceIndividual> n:workspace-use ;
    <${owl}assertionProperty> ${p("has resolved client entry")} ;
    <${owl}targetIndividual> n:workspace-entry .`;
}

function denyRoute(module) {
  return `${module} a [ a <${owl}Class> ; <${owl}complementOf> ${p("App Router Route Handler file")} ] .`;
}

try {
  const index = JSON.parse(read(join(here, "source-evidence.json")));
  const expected = JSON.parse(read(join(here, "expected-answers.json")));
  const coords = sourceIndex(index);
  addPreviousSpans(coords);
  const graphs = {};
  const cases = {};
  const shapes = join(extension, "shapes.ttl");

  for (const [name, scope] of Object.entries(index.cases)) {
    const graph = join(here, name + ".ttl");
    graphs[name] = graph;
    assert.equal(read(graph), `# Assembled from the parts in source-evidence.json for ${name}.\n\n`
      + scope.parts.map((file) => read(join(here, file))).join("\n"));
    const answers = {
      workspace: query(graph, workspaceQuery),
      runtimeUses: query(graph, runtimeQuery),
      typeBindings: query(graph, typeQuery),
      providerIsComposition: query(graph, `ASK {
        n:providers-wrapper ${p("has resolved client entry")} n:provider-entry ;
          ${p("has source evidence")} n:layout-provider-use-span, n:provider-children-span .
      }`),
      providerImportsPage: query(graph, `ASK {
        ?use ${p("has context entry")} n:provider-entry ; ${p("has used module")} n:page .
      }`),
      ordinaryExports: query(graph, ordinaryQuery),
    };
    assert.deepEqual(answers, expected.cases[name], name);
    const sourcePrefixes = scope.source === "narys" ? ["n", "ja"] : [scope.source === "control-value" ? "cv" : "ct"];
    cases[name] = { ...answers, verifiedSourceSpanCount: inspectPins(graph, coords, sourcePrefixes, scope.withheldFiles) };
  }

  const scopeInputs = index.integrated.narys.map((file) => read(join(here, file)));
  const integrated = write("integrated.ttl", [
    read(composed), read(join(frontend, "ontology.ttl")), read(join(bridge, "ontology.ttl")),
    read(graphs.narys), ...scopeInputs,
  ].join("\n"));
  tool("robot", ["validate-profile", "--profile", "DL", "--input", integrated, "--output", join(temporary, "integrated-profile.txt")]);
  tool("robot", ["reason", "--reasoner", "hermit", "--equivalent-classes-allowed", "asserted-only",
    "--input", integrated, "--output", join(temporary, "integrated-reasoned.owl")]);
  const setup = query(integrated, setupQuery);
  assert.deepEqual(setup, expected.setup);
  const integratedSpanCount = inspectPins(integrated, coords, ["n", "ja", "nf"], []);

  const backendGraph = write("backend-scope.ttl", [
    read(join(backend, "ontology.ttl")),
    ...index.integrated.backend.map((file) => read(join(here, file))),
  ].join("\n"));
  const frontendGraph = write("frontend-scope.ttl", [read(join(frontend, "ontology.ttl")), scopeInputs[0]].join("\n"));
  const scopedShapes = {
    extension: conforms(integrated, shapes, "extension-scope"),
    backend: conforms(backendGraph, join(backend, "shapes.ttl"), "backend-scope"),
    frontend: conforms(frontendGraph, join(frontend, "shapes.ttl"), "frontend-scope"),
    bridge: conforms(integrated, join(bridge, "shapes.ttl"), "bridge-scope"),
  };

  const withheldLink = write("withheld-link.ttl", read(composed) + "\n" + read(graphs["narys-re-export-withheld"])
    + `\nn:workspace-use ${p("has resolved client entry")} n:workspace-entry .\n`);
  const typeOnlyUse = write("type-only-use.ttl", read(composed) + "\n" + read(graphs["control-type-only"])
    + `\nct:invented-use a ${p("Module use in context")} ;
      ${p("has used module")} ct:status-module ; ${p("has context entry")} ct:panel-entry ;
      ${p("has module use context")} "client" ; ${p("has checked application")} ct:app ;
      ${p("has first resolution")} ct:status-binding ; ${p("has source evidence")} ct:status-use-span .\n`);
  const mutations = {
    withheldLink: requireFinding(withheldLink, shapes, "withheld-link", "n:workspace-use", "ComponentTarget"),
    typeOnlyUse: requireFinding(typeOnlyUse, shapes, "type-only-use", "ct:invented-use", "RuntimeValuePath"),
  };
  const witnesses = {
    withheldClientLink: reasonWitness(graphs["narys-re-export-withheld"], "withheld", denyClient(), true),
    resolvedClientLinkControl: reasonWitness(graphs.narys, "resolved", denyClient(), false),
    ordinaryPostExport: reasonWitness(graphs["control-type-only"], "ordinary", denyRoute("ct:ordinary-module"), true),
    registeredRouteControl: reasonWitness(graphs.narys, "setup", denyRoute("n:setup-handler-file"), false),
  };
  read(fileURLToPath(import.meta.url));
  console.log(JSON.stringify({ cases, setup, integratedSpanCount, scopedShapes, mutations, witnesses,
    inputs: Object.fromEntries(Object.entries(inputs).sort()) }, null, 2));
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
