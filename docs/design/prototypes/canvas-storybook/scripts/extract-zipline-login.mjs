import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { gunzipSync } from "node:zlib";
import ts from "typescript";
import { ziplineLoginRdf } from "./zipline-login-rdf.mjs";

// A source adapter for the pinned Fastify loader and the Drizzle expressions in this route.
// Seed one route file. Resolve its inputs from the archive and read ontology term IRIs from OWL.
const project = join(import.meta.dirname, "..");
const ontologyRoot = join(project, "../../../ontology");
const archive = JSON.parse(gunzipSync(readFileSync(join(project, "src/zipline-full-source.json.gz"))));
const repository = "diced/zipline";
const revision = "7f2b2d0c355810a5159ee53c6fd4facbf6043988";
assert.equal(archive.revision, revision);
const sourceRoot = `https://github.com/${repository}/blob/${revision}/`;
const routePath = "src/server/routes/api/auth/login.ts";
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const objectValue = (object, key) => object && ts.isObjectLiteralExpression(object)
  ? object.properties.find((node) => ts.isPropertyAssignment(node) && node.name.getText() === key)?.initializer : undefined;
const children = (node) => {
  const nested = [];
  ts.forEachChild(node, (child) => { nested.push(child); });
  return nested;
};
function* walk(node) {
  yield node;
  for (const child of children(node)) yield* walk(child);
}
function one(items, message) {
  assert.equal(items.length, 1, message);
  return items[0];
}
function requireNode(node, message) {
  assert.ok(node, message);
  return node;
}
const calls = (node) => [...walk(node)].filter(ts.isCallExpression);
const member = (node, name) => ts.isPropertyAccessExpression(node) && node.name.text === name;
const variables = (node) => [...walk(node)].filter(ts.isVariableDeclaration);
const identifier = (node, name) => !!node && ts.isIdentifier(node) && node.text === name;
const textLiteral = (node) => node && ts.isStringLiteral(node) ? node.text : undefined;
const isExported = (node) => node.modifiers?.some(({kind}) => kind === ts.SyntaxKind.ExportKeyword);

function importBinding(file, localName) {
  for (const statement of file.statements.filter(ts.isImportDeclaration)) {
    const specifier = textLiteral(statement.moduleSpecifier);
    const clause = statement.importClause;
    if (!clause || clause.isTypeOnly) continue;
    if (clause.name?.text === localName) return { specifier, exported: "default", statement };
    const names = clause.namedBindings;
    if (!names || !ts.isNamedImports(names)) continue;
    const binding = names.elements.find((element) => !element.isTypeOnly && element.name.text === localName);
    if (binding) return { specifier, exported: binding.propertyName?.text ?? localName, statement };
  }
}

function localModule(file, imported) {
  const base = imported.specifier.startsWith("@/") ? `src/${imported.specifier.slice(2)}`
    : posix.join(posix.dirname(file.fileName), imported.specifier);
  return one([base, `${base}.ts`, `${base}/index.ts`].filter((path) => archive.files[path]), `Resolve ${imported.specifier}`);
}

function within(start, node) {
  return node.getStart() >= start.getStart() && node.end <= start.end;
}

function span(node, label, end = node.end) {
  const file = node.getSourceFile();
  const first = file.getLineAndCharacterOfPosition(node.getStart()).line + 1;
  const last = file.getLineAndCharacterOfPosition(end - 1).line + 1;
  const range = first === last ? `L${first}` : `L${first}-L${last}`;
  return { path: file.fileName, range, label, code: file.text.split("\n").slice(first - 1, last).join("\n"), href: `${sourceRoot}${file.fileName}#${range}` };
}

function constant(node, values) {
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (ts.isIdentifier(node)) return values.get(node.text);
  if (ts.isParenthesizedExpression(node)) return constant(node.expression, values);
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
    const value = constant(node.operand, values);
    return typeof value === "boolean" ? !value : undefined;
  }
  if (!ts.isBinaryExpression(node)) return undefined;
  const left = constant(node.left, values);
  const right = constant(node.right, values);
  if (node.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
    if (left === true || right === true) return true;
    if (left === false && right === false) return false;
  }
  if (node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken && left !== undefined && right !== undefined) {
    return left !== right;
  }
}

function guardsFor(call, declaration) {
  const guards = [];
  for (let parent = call.parent; parent !== declaration; parent = parent.parent) {
    if (ts.isIfStatement(parent)) guards.unshift({ condition: parent.expression, required: within(parent.thenStatement, call) });
  }
  return guards;
}

function vocabulary() {
  const files = {
    backend: ["HTTP backend application", "Route declaration", "Route registration", "Mount context", "HTTP operation", "HTTP handler reference", "Callable", "Behavior path", "Guard condition",
      "Call site", "Written call target reference", "Target binding", "Data-access handoff", "Source revision", "Source span", "has route registration",
      "registers route", "exposes HTTP operation", "has behavior path", "has data-access handoff", "has selected call binding", "handoff uses binding",
      "has binding level", "has source evidence", "has HTTP method", "has mounted path template", "has guard expression", "requires guard true", "requires guard false",
      "has leading call site", "has call target reference", "has written reference text", "binding has reference", "binding has callable", "has callable name",
      "is at source revision", "has repository identifier", "has revision identifier", "has source path", "has start line", "has end line",
      "has HTTP handler reference", "has HTTP handler binding", "has mount context", "has mount prefix", "declares HTTP method", "has route fragment",
      "is in callable", "has call site caller", "has unresolved detail"],
    sql_database: ["SQL database", "Table", "Column", "Primary key", "Index", "Schema definition", "Statement effect", "SQL statement definition", "Target reference",
      "action kind", "has action target reference", "written target expression", "specifies statement effect", "resolves to", "contains schema object", "declared name",
      "defines schema object", "has column", "has integrity constraint", "constrains column", "indexes relation", "has index key term", "Index key term", "ordinal position", "keys on column",
      "Guard condition", "has guard condition", "guard expression", "guard role"],
    backend_sql_bridge: ["Write claim", "has backend handoff", "has SQL write effect", "has write-path evidence", "has SQL effect evidence", "has table-binding evidence"],
  };
  return Object.fromEntries(Object.entries(files).map(([owner, labels]) => {
    const definition = readFileSync(join(ontologyRoot, owner, "ontology.ttl"), "utf8");
    const terms = new Map([...definition.matchAll(/<(urn:uuid:[\da-f-]+)> a owl:(?:Class|ObjectProperty|DatatypeProperty) ;\n(?:    [^\n]*\n)*?    rdfs:label "([^"]+)"@en/g)]
      .map(([, iri, label]) => [label, iri]));
    return [owner, { version: definition.match(/owl:versionIRI <([^>]+)>/)?.[1], terms: Object.fromEntries(labels.map((label) => [label, requireNode(terms.get(label), label)])) }];
  }));
}

function extractScenario(withheld) {
  const loaded = new Map();
  const open = (path) => {
    if (path === withheld) return undefined;
    if (!loaded.has(path)) {
      const { text } = requireNode(archive.files[path], `Archive entry for ${path}`);
      loaded.set(path, ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true));
    }
    return loaded.get(path);
  };
  const route = open(routePath);
  const startup = open("src/server/index.ts");
  const registerRef = importBinding(startup, "registerRoutes");
  const registration = open(localModule(startup, registerRef));
  const registry = open(localModule(registration, importBinding(registration, "loadRoutes")));
  const plugin = open(localModule(route, importBinding(route, "typedPlugin")));
  const bootstrap = one(calls(startup).filter(({expression}) => identifier(expression, "registerRoutes")), "Bootstrap calls registerRoutes");
  const attach = one(calls(registration).filter(({expression}) => member(expression, "register")), "Attach route plugin");
  const load = one(calls(registration).filter(({expression}) => identifier(expression, "loadRoutes")), "Load routes at startup");
  const pluginValues = one(variables(registration).filter((node) => node.initializer?.getText() === "Object.values(routes)"), "Register the loaded route values");
  assert.ok(load.getStart() < pluginValues.getStart() && pluginValues.getStart() < attach.getStart());
  assert.match(attach.parent.parent.getText(), /^routePlugins\.map\(\(route\) => server\.register\(route\)\)$/);
  const glob = one(calls(registry).filter(({expression}) => identifier(expression, "glob")), "Route discovery");
  assert.ok(glob.arguments[0].getText().includes("/server/routes/**/!(*.dy).@(ts|js)"));
  assert.ok(routePath.startsWith("src/server/routes/") && routePath.endsWith(".ts") && !routePath.endsWith(".dy.ts"));
  const registryBinding = one([...walk(registry)].filter((node) => ts.isBinaryExpression(node) && node.getText() === "routes[a.PATH] = a.default"), "Bind each plugin to its exported path");
  const declaration = one(variables(route).filter(({name}) => identifier(name, "PATH")), "Exported route path");
  assert.ok(isExported(declaration.parent.parent));
  const routeUrl = requireNode(textLiteral(declaration.initializer), "Literal route path");
  const wrapped = one(route.statements.filter(ts.isExportAssignment), "Default export is a plugin");
  assert.ok(ts.isCallExpression(wrapped.expression) && identifier(wrapped.expression.expression, "typedPlugin"));
  const pluginReturn = one(calls(plugin).filter(({expression}) => identifier(expression, "fastifyPlugin")), "Existing Fastify wrapper");
  assert.equal(importBinding(plugin, "fastifyPlugin")?.specifier, "fastify-plugin");
  const routeCall = one(calls(wrapped.expression).filter(({expression, arguments: args}) => member(expression, "post") && identifier(args[0], "PATH")), "POST declaration");
  const handler = routeCall.arguments.at(-1);
  assert.ok(ts.isArrowFunction(handler) && ts.isBlock(handler.body));
  const routeEvidence = [span(routeCall, "HTTP method and path reference", routeCall.arguments[0].end), span(declaration.parent.parent, "Exported route path")];
  const registrationEvidence = [span(bootstrap, "Server startup calls the route registrar"), span(load.parent.parent.parent, "Discover and register route plugins", attach.end),
    span(glob, "Built-in route discovery"), span(registryBinding, "Use the module’s exported path and plugin"), span(pluginReturn, "Wrap the callback as a Fastify plugin")];
  const writeCall = one(calls(handler).filter(({expression}) => identifier(expression, "saveSession")), "Selected persistence call");
  const imported = requireNode(importBinding(route, writeCall.expression.getText()), "Session call import");
  const sessionPath = localModule(route, imported);
  const exits = [...walk(handler.body)].filter((node) => node.end < writeCall.getStart() &&
    (ts.isReturnStatement(node) || ts.isThrowStatement(node)) && guardsFor(node, handler).length);
  const pathGuards = exits.map((exit) => {
    const guards = guardsFor(exit, handler);
    const factors = guards.map(({condition, required}) => required ? condition.getText() : `!(${condition.getText()})`);
    return { expression: factors.length === 1 ? factors[0] : factors.map((factor) => `(${factor})`).join(" && "),
      source: span(guards[0].condition, "Condition at an exit before the session call", exit.end) };
  });
  const routeBody = { method: "POST", path: routeUrl, declaration: routeEvidence, registration: registrationEvidence, guards: pathGuards,
    handler: span(handler, "Inline request handler", handler.body.getStart() + 1),
    handlerText: handler.getText().slice(0, handler.body.getStart() - handler.getStart()).trim(),
    call: span(writeCall, "Pass the session and user with overwrite disabled"), imported: span(imported.statement, "Resolve the written callable import") };
  const session = open(sessionPath);
  const base = { route: routeBody, gap: null, database: null, table: null, claim: null, implementation: null };
  if (!session) return { ...base, gap: "Session implementation withheld" };
  const implementation = one(session.statements.filter((node) => ts.isFunctionDeclaration(node) && identifier(node.name, imported.exported) && isExported(node)), "Imported function definition");
  const bindingEvidence = span(implementation, "Concrete saveSession definition", implementation.body.getStart() + 1);
  const values = new Map(implementation.parameters.flatMap((parameter, i) => {
    if (!ts.isIdentifier(parameter.name)) return [];
    const argument = writeCall.arguments[i] ?? parameter.initializer;
    const value = argument ? constant(argument, new Map()) : "omitted";
    return value === undefined ? [] : [[parameter.name.text, value]];
  }));
  values.set("undefined", "omitted");
  const actions = calls(implementation).filter(({expression}) => ts.isPropertyAccessExpression(expression)
    && ["insert", "update", "delete"].includes(expression.name.text)).map((call) => ({ call, guards: guardsFor(call, implementation) }));
  const isExcluded = ({guards}) => guards.some(({ condition, required }) => {
    const value = constant(condition, values);
    return typeof value === "boolean" && value !== required;
  });
  const active = one(actions.filter((action) => !isExcluded(action)), "One admitted Drizzle write for this call");
  const driverImport = requireNode(importBinding(session, active.call.expression.expression.getText()), "Drizzle receiver import");
  const driver = open(localModule(session, driverImport));
  const client = one(variables(driver).filter(({name}) => identifier(name, driverImport.exported)), "Exported database client");
  assert.ok(isExported(client.parent.parent) && ts.isNewExpression(client.initializer) && identifier(client.initializer.expression, "Proxy"));
  const adapter = one(calls(driver).filter(({expression, arguments: args}) => identifier(expression, "drizzle") && objectValue(args[0], "connection")), "Configured PostgreSQL adapter");
  assert.equal(importBinding(driver, "drizzle")?.specifier, "drizzle-orm/node-postgres");
  assert.equal(importBinding(driver, "drizzlePglite")?.specifier, "drizzle-orm/pglite");
  const configuration = requireNode(adapter.parent && ts.isConditionalExpression(adapter.parent) ? adapter.parent : null, "Read the configured client alternatives");
  const factory = one(driver.statements.filter((node) => ts.isFunctionDeclaration(node) && within(node, configuration)), "Factory that selects the adapter");
  assert.ok(calls(client.initializer).some(({ expression }) => identifier(expression, factory.name.text)), "The exported client reaches the configured factory");
  const receiver = span(client.parent.parent, "Bind the db proxy to the configured client");
  const database = { title: "Configured database", sources: [span(configuration, "PostgreSQL and PGlite client alternatives"), receiver] };
  const written = requireNode(active.call.arguments[0], "Written table reference").getText();
  const targetImport = requireNode(importBinding(session, written), "Resolve written table symbol");
  const schema = open(localModule(session, targetImport));
  const statementEvidence = span(active.call.parent, "Direct Drizzle write effect");
  const writeGuards = active.guards.filter(({condition}) => typeof constant(condition, values) !== "boolean").map(({condition, required}) => ({
    expression: condition.getText(), required, source: span(condition, "Condition for the selected write"),
  }));
  const excluded = actions.filter(isExcluded).map(({ call, guards }) => ({
    action: call.expression.name.text,
    source: span(call, "Effect excluded for this call"),
    conditions: guards.filter(({condition, required}) => typeof constant(condition, values) === "boolean" && constant(condition, values) !== required)
      .map(({condition, required}) => ({ expression: condition.getText(), required, source: span(condition, "Condition excludes this effect") })),
  }));
  const cookie = one(calls(implementation).filter(({expression}) => member(expression, "save") && identifier(expression.expression, "session")), "Cookie save stays separate from SQL evidence");
  const id = `urn:narys:zipline:${revision}:login:claim`;
  const pathEvidence = [routeBody.imported, routeBody.call, bindingEvidence, ...pathGuards.map(({source}) => source)];
  const claim = { id, action: active.call.expression.name.text, written, guards: writeGuards, statement: statementEvidence,
    pathEvidence, tableEvidence: [], target: null };
  const found = { ...base, claim, database, implementation: { name: imported.exported, binding: bindingEvidence,
    excluded, cookie: span(cookie, "Save the session cookie") } };
  if (!schema) return { ...found, gap: "Table declaration withheld" };
  const tableDeclaration = one(variables(schema).filter(({name}) => identifier(name, targetImport.exported)), "Find the imported table in the schema module");
  assert.ok(isExported(tableDeclaration.parent.parent));
  const builder = tableDeclaration.initializer;
  assert.ok(ts.isCallExpression(builder) && ts.isIdentifier(builder.expression));
  assert.deepEqual([importBinding(schema, builder.expression.text)?.specifier, importBinding(schema, builder.expression.text)?.exported], ["drizzle-orm/pg-core", "pgTable"]);
  const [name, columns, extras] = builder.arguments;
  assert.ok(ts.isObjectLiteralExpression(columns) && ts.isArrowFunction(extras) && ts.isArrayLiteralExpression(extras.body));
  const tableName = requireNode(textLiteral(name), "Read the declared table name");
  const columnFacts = columns.properties.filter(ts.isPropertyAssignment).map((column) => ({
    name: column.name.getText(), builder: column.initializer.getText().split("\n")[0], source: span(column, "Declared column"),
  }));
  const key = one(calls(extras).filter(({expression}) => identifier(expression, "primaryKey")), "Primary key declaration");
  const keyArgs = key.arguments[0];
  const indexCall = one(calls(extras).filter(({expression}) => member(expression, "on")), "Index declaration");
  assert.ok(ts.isObjectLiteralExpression(keyArgs) && ts.isArrayLiteralExpression(objectValue(keyArgs, "columns")) && ts.isCallExpression(indexCall.expression.expression));
  const keyDeclaration = { name: textLiteral(objectValue(keyArgs, "name")), columns: objectValue(keyArgs, "columns").elements.map((entry) => entry.name.getText()), source: span(key, "Primary key and its ordered columns") };
  const indexDeclaration = { name: textLiteral(indexCall.expression.expression.arguments[0]), columns: indexCall.arguments.map((entry) => entry.name.getText()), source: span(indexCall, "Index and its ordered columns") };
  const tableSource = span(tableDeclaration.parent.parent, "Drizzle binds this symbol to the declared table", columns.getStart() + 1);
  const target = { name: tableName, schemaSymbol: targetImport.exported, source: tableSource, columns: columnFacts, key: keyDeclaration, index: indexDeclaration };
  return { ...found, table: target, claim: { ...claim, target: tableName, tableEvidence: [span(targetImport.statement, "Import the written table symbol"), tableSource, receiver] } };
}

const terms = vocabulary();
const scenarios = {
  complete: extractScenario(null),
  tableGap: extractScenario("src/lib/db/schema.ts"),
  implementationGap: extractScenario("src/server/session.ts"),
};
assert.equal(scenarios.complete.claim.id, scenarios.tableGap.claim.id);
assert.equal(scenarios.complete.claim.target, "UserSession");
assert.deepEqual(scenarios.complete.implementation.excluded.map(({action}) => action), ["delete", "insert", "update"]);
assert.equal(scenarios.tableGap.claim.target, null);
assert.equal(scenarios.implementationGap.claim, null);
const result = { repository, revision, vocabulary: terms, scenarios };
const serialized = `${JSON.stringify(result, null, 2)}\n`;
const output = join(project, "src/zipline-login-extraction.json");
if (process.argv.includes("--check")) assert.equal(readFileSync(output, "utf8"), serialized, "Rerun the pinned-source extraction");
else writeFileSync(output, serialized);
const rdfDirectory = process.argv.find((arg) => arg.startsWith("--rdf-dir="))?.slice("--rdf-dir=".length);
if (rdfDirectory) {
  mkdirSync(rdfDirectory, { recursive: true });
  for (const [mode, extraction] of Object.entries(scenarios)) {
    writeFileSync(join(rdfDirectory, `${mode}.ttl`), ziplineLoginRdf(extraction, result));
  }
}
console.log(`Zipline ${revision.slice(0, 7)} · ${sha256(serialized)} · complete, table gap, implementation gap`);
