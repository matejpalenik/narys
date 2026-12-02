import { patternCanvas, type PatternFragment, type PatternNode, type PatternRelationship } from "./pattern-graph";
import extraction from "./zipline-login-extraction.json";

export { extraction };
export type ExtractionMode = keyof typeof extraction.scenarios;

export function projectLoginExtraction(mode: ExtractionMode) {
  const { route, implementation, claim, table, database } = extraction.scenarios[mode];
  const nodes: PatternNode[] = [];
  const relationships: PatternRelationship[] = [];
  const add = (node: PatternNode, owner?: string) => {
    nodes.push(node);
    if (owner) relationships.push({ type: "contains", from: owner, to: node.id, sources: node.sources });
  };
  const relate = (type: PatternRelationship["type"], from: string, to: string, sources: PatternRelationship["sources"], condition?: string) => {
    relationships.push({ type, from, to, sources, condition });
  };
  add({ id: "backend", title: "Zipline API", type: "component", kindLabel: "HTTP backend application", column: 0,
    detail: "The Fastify startup discovers the route plugin and registers it with the path declared in the plugin.",
    sources: [route.registration[0], ...route.registration.slice(1)] });
  add({ id: "login", title: `${route.method} ${route.path}`, type: "workflow", kindLabel: "HTTP operation",
    detail: "The selected path passes the credential and second-factor checks, then calls the session helper.",
    sources: [route.declaration[0], ...route.declaration.slice(1), route.handler, ...route.registration] }, "backend");
  const guards = route.guards.map(({ source }) => source);
  add({ id: "sign-in-guards", title: "Check sign-in conditions", type: "decision", kindLabel: "Behavior path",
    detail: `These expressions identify early exits before the session call. The selected path passes them: ${route.guards.map(({ expression }) => expression).join(" · ")}.`,
    sources: [guards[0], ...guards.slice(1)] }, "login");
  add({ id: "session-call", title: "Call saveSession", type: "step", kindLabel: "Call site",
    detail: implementation ? "The import resolves to the concrete helper. The route passes false for overwriteSessions and omits the OAuth input."
      : "The written call and its import are visible. The session implementation was withheld, so the SQL effect is unknown.",
    sources: [route.call, route.imported] }, "login");
  relate("next", "sign-in-guards", "session-call", [route.call], "Continue on the accepted path");

  if (implementation && claim) {
    add({ id: "persistence", title: "Persist a session", type: "workflow", kindLabel: "Callable", column: 1,
      detail: "This is saveSession as reached from the selected route. The call arguments rule out the overwrite and OAuth update branches for this invocation.",
      sources: [implementation.binding, route.call, ...implementation.excluded.flatMap(({ conditions }) => conditions.map(({ source }) => source))] });
    relate("calls", "session-call", "persistence", [route.call, route.imported, implementation.binding]);
    add({ id: claim.id, title: "Insert a session row", type: "step", kindLabel: "Write claim",
      detail: table ? `The selected branch can insert into the declared ${table.name} table through the configured Drizzle client. Deployment and schema search path are outside this source view.`
        : `The selected branch can insert through ${claim.written}. Table binding is unresolved because the schema declaration was withheld.`,
      sources: [claim.statement, ...claim.guards.map(({ source }) => source), ...claim.pathEvidence, ...claim.tableEvidence] }, "persistence");
    add({ id: "cookie", title: "Save the session cookie", type: "step",
      detail: "The helper calls session.save(). This call is separate from the SQL effect and can run when other branches skip the write.",
      sources: [implementation.cookie] }, "persistence");
    relate("next", claim.id, "cookie", [implementation.cookie], "After the write on this path");
  }
  if (database) {
    add({ id: "db", title: "Configured database", type: "dataStore", kindLabel: "SQL database · source scope", column: 2,
      detail: "The exported Drizzle proxy chooses PostgreSQL or PGlite from configuration. This graph gives the declared application table identity without resolving a deployed database or search path.",
      sources: [database.sources[0], ...database.sources.slice(1)] });
  }
  if (table && claim) {
    add({ id: "table", title: table.name, type: "table", detail: `Drizzle declares ${table.name} through ${table.schemaSymbol}. The same source-scoped table is used for forward and reverse lookup.`,
      sources: [table.source, table.key.source, table.index.source] }, "db");
    add({ id: "columns", title: "Columns", type: "schema", kindLabel: `${table.columns.length} declared columns`,
      detail: "The column declarations come from the table object in the pinned schema.", sources: [table.source] }, "table");
    for (const column of table.columns) {
      add({ id: `column/${column.name}`, title: column.name, type: "step", kindLabel: "Column",
        detail: `Written builder: ${column.builder}. This view preserves the builder expression when it does not resolve a helper to a SQL datatype.`, sources: [column.source] }, "columns");
    }
    add({ id: "primary-key", title: table.key.columns.join(", "), type: "contract", kindLabel: "Primary key",
      detail: table.key.name, sources: [table.key.source] }, "table");
    add({ id: "index", title: table.index.columns.join(", "), type: "contract", kindLabel: "Index",
      detail: table.index.name, sources: [table.index.source] }, "table");
    relate("writes", claim.id, "table", [claim.statement, ...claim.tableEvidence], claim.guards.map(({ expression }) => expression).join(" · "));
  }
  const graph: PatternFragment = { nodes, relationships };
  return patternCanvas(graph, extraction.repository, extraction.revision);
}
