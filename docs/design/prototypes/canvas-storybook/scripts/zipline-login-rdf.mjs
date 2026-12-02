// Serialize the extracted facts for the approved ontology validators, separate from the canvas projection.
export function ziplineLoginRdf(extraction, { repository, revision, vocabulary }) {
  const terms = { ...vocabulary.sql_database.terms, ...vocabulary.backend.terms, ...vocabulary.backend_sql_bridge.terms };
  const triples = [`@prefix ex: <urn:narys:zipline:${revision}:login:> .`, ""];
  const ref = (id) => `ex:${id}`;
  const literal = (value) => JSON.stringify(value);
  const property = (id, name, value) => triples.push(`${ref(id)} <${terms[name]}> ${value} .`);
  const link = (id, name, target) => property(id, name, ref(target));
  const type = (id, name) => triples.push(`${ref(id)} a <${terms[name]}> .`);
  const text = (id, name, value) => property(id, name, literal(value));
  const spans = new Map();
  function evidence(source) {
    const known = spans.get(source.href);
    if (known) return known;
    const id = `span-${spans.size + 1}`;
    spans.set(source.href, id);
    const [start, end = start] = source.range.match(/\d+/g).map(Number);
    type(id, "Source span");
    link(id, "is at source revision", "revision");
    text(id, "has source path", source.path);
    property(id, "has start line", String(start));
    property(id, "has end line", String(end));
    return id;
  }
  const cite = (id, sources, role = "has source evidence") => sources.forEach((source) => link(id, role, evidence(source)));
  function finding(id, kind, sources) {
    type(id, kind);
    cite(id, sources);
  }
  function bind(id, written, target, sources) {
    finding(id, "Target binding", sources);
    link(id, "binding has reference", written);
    link(id, "binding has callable", target);
    text(id, "has binding level", "implementation");
  }

  const { route, implementation, claim, table, database } = extraction;
  type("revision", "Source revision");
  text("revision", "has repository identifier", repository);
  text("revision", "has revision identifier", revision);
  finding("app", "HTTP backend application", [route.registration[0]]);
  finding("registration", "Route registration", route.registration);
  finding("mount", "Mount context", route.registration);
  finding("route", "Route declaration", route.declaration);
  finding("operation", "HTTP operation", [...route.declaration, ...route.registration]);
  link("app", "has route registration", "registration");
  link("registration", "registers route", "route");
  link("registration", "has mount context", "mount");
  link("registration", "exposes HTTP operation", "operation");
  text("mount", "has mount prefix", "");
  text("route", "declares HTTP method", route.method);
  text("route", "has route fragment", route.path);
  text("operation", "has HTTP method", route.method);
  text("operation", "has mounted path template", route.path);
  finding("handler-ref", "HTTP handler reference", [route.handler]);
  text("handler-ref", "has written reference text", route.handlerText);
  finding("handler", "Callable", [route.handler]);
  bind("handler-binding", "handler-ref", "handler", [route.handler]);
  link("route", "has HTTP handler reference", "handler-ref");
  link("route", "has HTTP handler binding", "handler-binding");
  finding("path", "Behavior path", [route.call, ...route.guards.map(({ source }) => source)]);
  link("operation", "has behavior path", "path");
  link("path", "is in callable", "handler");
  route.guards.forEach(({ expression, source }, i) => {
    const guard = `guard-${i + 1}`;
    finding(guard, "Guard condition", [source]);
    text(guard, "has guard expression", expression);
    link("path", "requires guard false", guard);
  });
  finding("site", "Call site", [route.call]);
  finding("written-call", "Written call target reference", [route.call]);
  link("path", "has leading call site", "site");
  link("site", "has call site caller", "handler");
  link("site", "has call target reference", "written-call");
  text("written-call", "has written reference text", "saveSession");
  if (!implementation) {
    text("path", "has unresolved detail", extraction.gap);
    return `${triples.join("\n")}\n`;
  }

  finding("callee", "Callable", [implementation.binding]);
  text("callee", "has callable name", implementation.name);
  bind("binding", "written-call", "callee", [route.imported, implementation.binding]);
  link("path", "has selected call binding", "binding");
  finding("handoff", "Data-access handoff", claim.pathEvidence);
  link("path", "has data-access handoff", "handoff");
  link("handoff", "handoff uses binding", "binding");
  type("claim", "Write claim");
  link("claim", "has backend handoff", "handoff");
  link("claim", "has SQL write effect", "effect");
  cite("claim", claim.pathEvidence, "has write-path evidence");
  cite("claim", [claim.statement], "has SQL effect evidence");
  type("statement", "SQL statement definition");
  link("statement", "specifies statement effect", "effect");
  finding("effect", "Statement effect", [claim.statement]);
  text("effect", "action kind", claim.action);
  claim.guards.forEach(({ expression, required, source }, i) => {
    const guard = `effect-guard-${i + 1}`;
    triples.push(`${ref(guard)} a <${vocabulary.sql_database.terms["Guard condition"]}> .`);
    cite(guard, [source]);
    text(guard, "guard expression", required ? expression : `!(${expression})`);
    text(guard, "guard role", "execution");
    link("effect", "has guard condition", guard);
  });
  type("target", "Target reference");
  link("effect", "has action target reference", "target");
  text("target", "written target expression", claim.written);
  finding("database", "SQL database", database.sources);
  if (!table) return `${triples.join("\n")}\n`;

  finding("table", "Table", [table.source]);
  finding("schema", "Schema definition", [table.source]);
  link("schema", "defines schema object", "table");
  link("database", "contains schema object", "table");
  text("table", "declared name", table.name);
  link("target", "resolves to", "table");
  cite("claim", claim.tableEvidence, "has table-binding evidence");
  for (const column of table.columns) {
    const id = `column-${column.name}`;
    finding(id, "Column", [column.source]);
    text(id, "declared name", column.name);
    link("table", "has column", id);
  }
  finding("primary-key", "Primary key", [table.key.source]);
  text("primary-key", "declared name", table.key.name);
  link("table", "has integrity constraint", "primary-key");
  table.key.columns.forEach((name) => link("primary-key", "constrains column", `column-${name}`));
  finding("index", "Index", [table.index.source]);
  text("index", "declared name", table.index.name);
  link("index", "indexes relation", "table");
  link("database", "contains schema object", "index");
  link("schema", "defines schema object", "index");
  table.index.columns.forEach((name, i) => {
    const term = `index-key-${i + 1}`;
    type(term, "Index key term");
    link("index", "has index key term", term);
    link(term, "keys on column", `column-${name}`);
    property(term, "ordinal position", String(i + 1));
  });
  return `${triples.join("\n")}\n`;
}
