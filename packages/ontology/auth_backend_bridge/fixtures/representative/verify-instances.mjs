import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

const directory = import.meta.dirname;
const modulePath = join(directory, "../..");
const ownerRoot = join(modulePath, "..");
const composition = join(modulePath, "validation-reports/composed-stage-5.ttl");
const bridgeShapes = join(modulePath, "shapes.ttl");
const integrityQuery = "queries/relationship-integrity-violations.rq";
const indexPath = join(directory, "source-evidence.json");
const index = JSON.parse(readFileSync(indexPath, "utf8"));
const fixture = (name) => join(directory, name + ".ttl");
const type = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const reportConformance = /\bsh:conforms\s+true\b/;
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const id = (local) => index.namespace + local;
const iri = (value) => "<" + value + ">";
const local = (value) => value.startsWith(index.namespace) ? value.slice(index.namespace.length) : value;
const terms = {
  "Source span": "urn:uuid:33d3fd7d-c870-4af8-a8fd-0f11cc5e1e40",
  "Source revision": "urn:uuid:6ffdb784-c1e2-4c6d-bde8-1c647ed101d2",
  "is at source revision": "urn:uuid:d0027d36-d5e3-4158-a7a7-57a3d9971628",
  "has repository identifier": "urn:uuid:b168aea5-1e31-4b8a-8542-50f23c517198",
  "has revision identifier": "urn:uuid:608fcc54-6f93-42c2-909b-8b9d0eb567ff",
  "has source path": "urn:uuid:32ea5358-8a10-4f3f-8d1e-ad8eac16e832",
  "has start line": "urn:uuid:20833dcf-0448-40d7-9148-6504c0a3132a",
  "has end line": "urn:uuid:386b7792-45c7-441c-8887-cf9471d53909",
  "has source evidence": "urn:uuid:c4512662-4bdc-4721-971a-bb0540e210a4",
  "has route registration": "urn:uuid:5ac0e39b-25a8-4e17-9ced-e958503d934b",
  "exposes HTTP operation": "urn:uuid:e0ae5a23-c89b-4418-9838-519254c81dd3",
  "has HTTP method": "urn:uuid:8798e322-3665-4e9a-bd44-78791a12a622",
  "has mounted path template": "urn:uuid:9e4263cb-1986-4779-aec7-2766dddd7926",
  "has HTTP handler binding": "urn:uuid:bf861a2f-a2b0-4da6-8126-5fb634acb3ce",
  "binding has callable": "urn:uuid:8381b6fe-d7c4-4021-967d-5c5536201000",
  "has selected call binding": "urn:uuid:d567e551-8b0e-4cd6-8351-683d6eddbc5a",
  "continues with behavior path": "urn:uuid:507db9ce-360b-43ef-bdb4-b52627da2bd5",
  "reaches declared outcome": "urn:uuid:81688821-4dc7-48f4-9d5c-34706fb22263",
  "requires guard true": "urn:uuid:70741495-5273-4c31-ac71-0e33fb7ac328",
  "requires guard false": "urn:uuid:6ac6bfb6-e3a3-4eb6-a642-2d392f2fcb24",
  "has HTTP status code": "urn:uuid:74383712-757b-449d-bf69-2233615c48e0",
  "has assessed HTTP operation": "urn:uuid:a0ff55c6-d4ad-4a4e-baa2-71ec3e845879",
  "has selected backend path": "urn:uuid:f346b089-8af5-4993-bea0-c3603236662a",
  "has assessed auth call site": "urn:uuid:44c6f8a7-cace-495e-ad47-f868b42185b6",
  "has assessed auth use": "urn:uuid:41bd4da8-e1e1-4235-ba89-3d5def88645e",
  "has auth handoff resolution": "urn:uuid:e9223b47-1d56-4bd6-b0b6-72a0261bee88",
  "has auth handoff gap": "urn:uuid:70d382fa-d0e3-4e12-919d-5ab035593da8",
  "has selected request identity binding": "urn:uuid:d9e03c4e-f015-4307-9524-fb67eab04831",
  "has selected authorization gate": "urn:uuid:507da504-e07f-46d0-be9c-ec4be2f862b1",
  "has HTTP registration evidence": "urn:uuid:8a0a5923-013a-47ff-b83b-9fc48410e3f9",
  "has auth path evidence": "urn:uuid:03a7a654-1494-4b5a-9ec1-07893e4161dd",
  "has auth input evidence": "urn:uuid:7f9cbda3-199e-46d3-8f9f-5fcc5d6ecacf",
  "has auth target evidence": "urn:uuid:39b03c9f-9c2d-49dd-8593-42727afd6a24",
  "has forwarded auth context description": "urn:uuid:c84f1920-4c4f-4abc-bc54-e3ed55de0410",
  "has binding resolution": "urn:uuid:aef38d46-9c40-448b-95be-f79ae253cede",
  "has authorization outcome": "urn:uuid:97a7b33c-a8c9-4cf6-9477-e0625434b70e",
  "has authorization reason": "urn:uuid:3e970bf6-5328-4d37-936a-800f7ca00fcc",
  "guards operation": "urn:uuid:cb730c4d-a38b-4c64-ae25-ae3c3a76ce71",
  "guards resource": "urn:uuid:5b239760-2fda-41b3-91cc-14235bf1025c",
  "has requested permission": "urn:uuid:9d78dafc-9ebf-4c80-90f7-fc8583bc4b6b",
  "uses effective role": "urn:uuid:332cb935-3aee-412b-9db9-a0bf3113d4d2",
  "evaluates condition": "urn:uuid:e3f00ad0-72ad-4ac1-a9d5-6a6ad79ee025",
  "checks resource": "urn:uuid:6ad02796-a8b8-482f-a17c-e660de4bf037"
};

const workspace = command("git", ["rev-parse", "--show-toplevel"]).trim();
const scratch = mkdtempSync(join(tmpdir(), "narys-auth-backend-fixtures-"));
const inputs = new Set([composition, bridgeShapes, indexPath, import.meta.filename]);

function command(program, args, expectedError) {
  const result = spawnSync(program, args, { timeout: 120_000, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (expectedError) {
    assert.ok(result.status !== null && result.status !== 0, program + " accepted a deliberate contradiction");
    assert.ok((result.stdout + result.stderr).includes(expectedError), result.stdout + result.stderr);
  } else {
    assert.equal(result.status, 0, program + ": " + result.stderr + result.stdout);
  }
  return result.stdout;
}

function sparql(files, query) {
  return JSON.parse(command("sparql", [
    ...files.flatMap((file) => ["--data", file]), "--query", query, "--results=JSON",
  ]));
}

function conform(data, shapes) {
  return reportConformance.test(command("shacl", ["validate", "--shapes", shapes, "--data", data]));
}

function checkSourcePins() {
  const contents = new Map();
  for (const [name, span] of Object.entries(index.spans)) {
    if (!contents.has(span.path)) {
      if (span.origin === "authored-control") {
        const path = join(modulePath, span.path);
        inputs.add(path);
        contents.set(span.path, readFileSync(path, "utf8"));
      } else {
        assert.equal(span.origin, "git");
        contents.set(span.path, command("git", ["-C", workspace, "show", index.revision + ":" + span.path]));
      }
    }
    const lines = contents.get(span.path).match(/[^\n]*\n|[^\n]+$/g);
    assert.ok(1 <= span.first && span.first <= span.last && span.last <= lines.length, name);
    const text = lines.slice(span.first - 1, span.last).join("");
    assert.equal(digest(text), span.sha256, name);
    for (const marker of span.markers ?? []) assert.ok(text.includes(marker), name + " " + marker);
  }
}

function readGraph(file) {
  const triples = command("riot", ["--output=NTRIPLES", file]).trim().split(/\r?\n/);
  const graph = new Map();
  for (const triple of triples) {
    const [, subject, predicate, object] = /^<([^>]+)> <([^>]+)> (.+) \.$/.exec(triple) ?? [];
    assert.ok(subject && predicate && object, "Expected only named subjects and literal or IRI values: " + triple);
    const literal = /^("(?:[^"\\]|\\.)*")/.exec(object);
    const value = object.startsWith("<") ? local(object.slice(1, -1)) : String(literal ? JSON.parse(literal[1]) : object);
    if (!graph.has(subject)) graph.set(subject, new Map());
    const fields = graph.get(subject);
    if (!fields.has(predicate)) fields.set(predicate, new Set());
    fields.get(predicate).add(value);
  }
  return {
    triples,
    values(name, relation) {
      return [...(graph.get(id(name))?.get(terms[relation] ?? relation) ?? [])].sort();
    },
  };
}

function checkAssessmentAnswers(graph, unresolved, twoApps) {
  const { values } = graph;
  const gateIds = ["gateBootstrap", "gateMaintainer", "gateSessionDenial", "gateViewer"];
  const expectedAssessments = [
    ["lookupAdmitted", "admitted", "lookupCall", "session-lookup", "resolved", ["requestBinding"], []],
    ["lookupRejected", "rejected", "lookupCall", "session-lookup", "resolved", ["requestBinding"], []],
    ["permissionAdmitted", "admitted", "authorizeCall", "permission-check", unresolved ? "unresolved" : "resolved", [], unresolved ? [] : gateIds],
  ];
  const assessmentClass = "urn:uuid:d25134cd-cf1f-486b-bb98-6af70e25103e";
  const declared = graph.triples.filter((row) => row.endsWith(iri(type) + " " + iri(assessmentClass) + " ."));
  assert.equal(declared.length, expectedAssessments.length);
  const roles = {
    registration: "has HTTP registration evidence",
    path: "has auth path evidence",
    input: "has auth input evidence",
    target: "has auth target evidence",
  };
  const expectedLookupRoles = {
    registration: ["appPackage", "nextConfig", "registration"],
    path: ["lookupSite", "routePrefix"],
    input: ["requestServices", "routePrefix"],
    target: ["lookupSite", "requestServices"],
  };
  const expectedPermissionRoles = {
    registration: expectedLookupRoles.registration,
    path: ["acceptedInputs", "authorizeSite", "commandWiring", "configureDispatch", "routePrefix"],
    input: ["authorizeSite", "commandWiring", "configureDispatch"],
    target: unresolved ? [] : ["accessWiring", "commandWiring", "sessionRule"],
  };
  const result = [];
  for (const [name, path, call, kind, status, lookup, gates] of expectedAssessments) {
    assert.deepEqual(values(name, type), [assessmentClass]);
    assert.deepEqual(values(name, "has assessed HTTP operation"), ["setup"]);
    for (const [field, expected] of [
      ["has selected backend path", [path]], ["has assessed auth call site", [call]],
      ["has assessed auth use", [kind]], ["has auth handoff resolution", [status]],
      ["has selected request identity binding", lookup], ["has selected authorization gate", gates],
    ]) assert.deepEqual(values(name, field), expected, name + " " + field);
    const roleEvidence = kind === "session-lookup" ? expectedLookupRoles : expectedPermissionRoles;
    for (const [role, field] of Object.entries(roles)) assert.deepEqual(values(name, field), roleEvidence[role], name + " " + role);
    const describedInput = kind === "session-lookup"
      ? "request.headers reaches auth.api.getSession({ headers }) via createWorkspaceRequestServices."
      : "The configure call passes the session ID or null, workspace ID and configured repository ID to authorize with permission configure.";
    assert.deepEqual(values(name, "has forwarded auth context description"), [describedInput]);
    const gap = status === "unresolved" ? ["The construction of the concrete access implementation passed into the command is withheld."] : [];
    assert.deepEqual(values(name, "has auth handoff gap"), gap);
    result.push({ name, path, call, kind, status, lookup, gates, roleEvidence });
  }
  assert.deepEqual(values("mount", "exposes HTTP operation"), ["setup"]);
  assert.deepEqual(values("setup", "has HTTP handler binding"), ["handlerBinding"]);
  assert.deepEqual(values("handlerBinding", "binding has callable"), ["handler"]);
  assert.deepEqual(values("rejected", "continues with behavior path"), ["rejectedLookup"]);
  assert.deepEqual(values("rejectedLookup", "continues with behavior path"), ["rejectedOrigin"]);
  assert.deepEqual(values("rejectedOrigin", "requires guard true"), ["originGuard"]);
  assert.deepEqual(values("rejectedOrigin", "reaches declared outcome"), ["forbidden"]);
  assert.deepEqual(values("forbidden", "has HTTP status code"), ["403"]);
  assert.deepEqual(values("admittedCommand", "requires guard false"), ["originGuard"]);
  assert.deepEqual(values("admittedGate", "has selected call binding"), unresolved ? [] : ["authorizeBinding"]);
  assert.deepEqual(values("requestBinding", "has binding resolution"), ["resolved"]);
  if (twoApps) {
    assert.deepEqual(values("otherMount", "exposes HTTP operation"), ["otherSetup"]);
    assert.deepEqual(values("otherSetup", "has mounted path template"), values("setup", "has mounted path template"));
    assert.deepEqual(values("otherSetup", "has HTTP method"), values("setup", "has HTTP method"));
    assert.deepEqual(values("otherEntry", "reaches declared outcome"), ["otherResponse"]);
    assert.deepEqual(values("otherResponse", "has HTTP status code"), ["204"]);
  }
  return result;
}

function checkScenarios(values) {
  const expected = [
    ["gateSessionDenial", "deny", ["session"], [], ["noActiveSession"]],
    ["gateViewer", "deny", ["role"], ["viewer"], ["activeSession", "viewerRole"]],
    ["gateMaintainer", "allow", [], ["maintainer"], ["activeSession", "repositoryVerified", "storedMaintainer"]],
    ["gateBootstrap", "allow", [], ["maintainer"], ["activeSession", "bootstrapEligible", "repositoryVerified"]],
  ];
  for (const [gate, outcome, reason, role, conditions] of expected) {
    assert.deepEqual(values(gate, "guards operation"), ["protectedSetup"]);
    assert.deepEqual(values(gate, "guards resource"), ["workspace"]);
    assert.deepEqual(values(gate, "has requested permission"), ["configure"]);
    assert.deepEqual(values(gate, "has authorization outcome"), [outcome]);
    assert.deepEqual(values(gate, "has authorization reason"), reason);
    assert.deepEqual(values(gate, "uses effective role"), role);
    assert.deepEqual(values(gate, "evaluates condition"), conditions);
  }
  assert.deepEqual(values("repositoryVerified", "checks resource"), ["repository"]);
  return expected.map(([gate, outcome, reason, role, conditions]) => ({ gate, outcome, reason, role, conditions }));
}

function checkGraphSpans(values, unresolved, twoApps) {
  const spans = Object.entries(index.spans).filter(([span]) =>
    (twoApps || span !== "otherSource") && (!unresolved || span !== "accessWiring"));
  assert.deepEqual(values("revision", "has repository identifier"), [index.repository]);
  assert.deepEqual(values("revision", "has revision identifier"), [index.revision]);
  for (const [name, span] of spans) {
    assert.deepEqual(values(name, type), [terms["Source span"]]);
    assert.deepEqual(values(name, "is at source revision"), ["revision"]);
    assert.deepEqual(values(name, "has source path"), [span.path]);
    assert.deepEqual(values(name, "has start line"), [String(span.first)]);
    assert.deepEqual(values(name, "has end line"), [String(span.last)]);
  }
  return spans.length;
}

function ownerProjection(owner, name, triples) {
  const ownerDirectory = join(ownerRoot, owner);
  const schema = join(ownerDirectory, "ontology.ttl");
  const ownerShapes = join(ownerDirectory, "shapes.ttl");
  inputs.add(schema).add(ownerShapes);
  const declaredClasses = command("riot", ["--output=NTRIPLES", schema]).split(/\r?\n/).flatMap((row) => {
    const match = /^(<[^>]+>) <http:\/\/www.w3.org\/1999\/02\/22-rdf-syntax-ns#type> <http:\/\/www.w3.org\/2002\/07\/owl#Class> \.$/.exec(row);
    return match ? [match[1]] : [];
  });
  const classes = new Set(declaredClasses);
  const owners = new Set(triples.flatMap((row) => {
    const [subject, predicate, object] = row.split(" ");
    return predicate === iri(type) && classes.has(object) ? [subject] : [];
  }));
  const projection = join(scratch, owner + "-" + name + ".nt");
  writeFileSync(projection, triples.filter((row) => owners.has(row.split(" ", 1)[0])).join("\n") + "\n");
  for (const schemaFile of [schema, composition]) {
    const scoped = join(scratch, "owner-asserted.ttl");
    writeFileSync(scoped, command("riot", ["--output=TTL", schemaFile, projection]));
    assert.ok(conform(scoped, ownerShapes), owner + " owner projection on " + name);
    if (owner === "backend") {
      const query = join(ownerDirectory, integrityQuery);
      inputs.add(query);
      assert.deepEqual(sparql([scoped], query).results.bindings, []);
    }
  }
  return owners.size;
}

function verifyReleasedAnswers() {
  const cases = { auth: ["narys-complete", "narys-partial"], backend: ["flask", "flask-partial"] };
  const answers = [];
  for (const [owner, selections] of Object.entries(cases)) {
    const ownerDirectory = join(ownerRoot, owner);
    const ownerManifest = join(ownerDirectory, "validation.json");
    inputs.add(ownerManifest);
    const validation = JSON.parse(readFileSync(ownerManifest, "utf8"));
    for (const query of validation.queries.filter(({ fixture: id }) => selections.includes(id))) {
      const data = join(ownerDirectory, validation.fixtures.find(({ id }) => id === query.fixture).data);
      const queryFile = join(ownerDirectory, query.query);
      inputs.add(data).add(queryFile);
      const before = sparql([join(ownerDirectory, "ontology.ttl"), data], queryFile).boolean;
      const after = sparql([composition, data], queryFile).boolean;
      assert.equal(before, query.expected, query.id);
      assert.equal(after, before, query.id);
      answers.push({ owner, id: query.id, before, after });
    }
  }
  return answers;
}

function mutationInputs() {
  const gate = iri(terms["has selected authorization gate"]);
  const negative = join(scratch, "negative-gate.ttl");
  writeFileSync(negative, [
    "@prefix owl: <http://www.w3.org/2002/07/owl#> .",
    "[] a owl:NegativePropertyAssertion ; owl:sourceIndividual " + iri(id("permissionAdmitted")) + " ;",
    "   owl:assertionProperty " + gate + " ; owl:targetIndividual " + iri(id("gateMaintainer")) + " .",
  ].join("\n") + "\n");
  for (const [name, shouldContradict] of [["narys-unresolved", false], ["narys", true]]) {
    const combined = join(scratch, name + "-logical-control.ttl");
    command("robot", ["merge", "--input", composition, "--input", fixture(name), "--input", negative, "--output", combined]);
    command("robot", ["reason", "--reasoner", "hermit", "--input", combined, "--output", join(scratch, "reasoned.owl")],
      shouldContradict ? "The ontology is inconsistent." : undefined);
  }

  const source = fixture("narys-two-app");
  const asserted = join(scratch, "wrong-app.ttl");
  const original = readFileSync(source, "utf8");
  const predicate = iri(terms["has assessed HTTP operation"]);
  const entry = "ex:permissionAdmitted\n    a <urn:uuid:d25134cd-cf1f-486b-bb98-6af70e25103e> ;\n    " + predicate;
  const mutated = original.replace(entry + " ex:setup", entry + " ex:otherSetup");
  assert.notEqual(mutated, original);
  writeFileSync(asserted, mutated);
  const composed = join(scratch, "wrong-app-asserted.ttl");
  writeFileSync(composed, command("riot", ["--output=TTL", composition, asserted]));
  assert.ok(conform(composed, bridgeShapes));
  const result = sparql([composed], join(modulePath, integrityQuery)).results.bindings;
  assert.deepEqual(result.map((row) => [local(row.focus.value), row.rule.value]),
    [["permissionAdmitted", "assessment-operation-context"]]);
  return { unresolvedGateNonEntailment: "consistent with negative relation", resolvedGateControl: "contradiction detected",
    wrongAppMutation: "SHACL conforms, operation-context join rejected" };
}

try {
  checkSourcePins();
  const cases = {};
  const integrity = join(modulePath, integrityQuery);
  inputs.add(integrity);
  for (const name of ["narys", "narys-unresolved", "narys-two-app"]) {
    const file = fixture(name);
    inputs.add(file);
    const graph = readGraph(file);
    const combined = join(scratch, name + ".ttl");
    writeFileSync(combined, command("riot", ["--output=TTL", composition, file]));
    assert.ok(conform(combined, bridgeShapes), name);
    assert.deepEqual(sparql([combined], integrity).results.bindings, [], name);
    cases[name] = {
      assessments: checkAssessmentAnswers(graph, name === "narys-unresolved", name === "narys-two-app"),
      conditionalGateDecisions: checkScenarios(graph.values),
      checkedSpans: checkGraphSpans(graph.values, name === "narys-unresolved", name === "narys-two-app"),
      ownerProjection: Object.fromEntries(["auth", "backend"].map((owner) =>
        [owner, ownerProjection(owner, name, graph.triples)])),
      integrityFindings: [],
    };
  }
  const standaloneRegression = verifyReleasedAnswers();
  const mutations = mutationInputs();
  const pinnedInputs = Object.fromEntries([...inputs].sort().map((file) => [relative(workspace, file), digest(readFileSync(file))]));
  console.log(JSON.stringify({ status: "passed", node: process.version, revision: index.revision, cases,
    standaloneRegression, mutations, inputs: pinnedInputs }, null, 2));
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
