import type { ExpandableState } from "./expandable-flow";
import { composePattern, type PatternFragment, type PatternNode } from "./pattern-graph";
import { ziplineMigrationCards, ziplineTablesCard } from "./zipline-schema-graph";
import { ziplineSemanticBoard } from "./zipline-semantic-map";

function state(id: string) {
  const node = ziplineSemanticBoard.navigation.pathTo(id).at(-1);
  if (!node) throw new Error(`Missing pinned Zipline node ${id}`);
  return node;
}

function pattern(node: ExpandableState, type: PatternNode["type"], column?: number): PatternNode {
  const { id, title, detail, sources } = node;
  return { id, title, detail, sources, type, column };
}

const baseline = ziplineMigrationCards[0];
const createSession = baseline.body?.states.find(step => step.id.endsWith("/UserSession"));
const userSession = ziplineTablesCard.body?.states.find(table => table.id === "table/UserSession");
if (!createSession || !userSession) throw new Error("Expected the pinned UserSession migration and table.");

const database = pattern(state("database"), "dataStore", 1);
const tables = pattern(ziplineTablesCard, "schema");
const table = pattern(userSession, "table");
const sessionResource: PatternFragment = {
  nodes: [database, tables, table],
  relationships: [
    { type: "contains", from: database.id, to: tables.id, sources: database.sources },
    { type: "contains", from: tables.id, to: table.id, sources: table.sources },
  ],
};

const migration = pattern(baseline, "migration", 0);
const create = pattern(createSession, "step");
const schemaChange: PatternFragment = {
  nodes: [migration, create],
  relationships: [
    { type: "contains", from: migration.id, to: create.id, sources: create.sources },
    { type: "creates", from: create.id, to: table.id, sources: create.sources },
  ],
};

const associate = pattern(state("save-session/associate"), "step");
const record = pattern(state("save-session/record"), "step");
const cookie = { ...pattern(state("save-session/cookie"), "outcome"), row: 3 };
const persist = { ...pattern(state("save-session"), "workflow", 0), exit: cookie.id };
const newRecord: PatternNode = { id: "save-session/new-record", type: "decision", title: "Need a new session record?",
  detail: "Insert a new record when replacing sessions or when the session has no ID.", sources: record.sources, row: 1 };
const existing: PatternNode = { id: "save-session/existing", type: "step", title: "Update authentication if supplied",
  detail: "An existing session can update its authentication metadata before saving the cookie.", sources: cookie.sources, row: 1, column: 1 };
const sessionWrite: PatternFragment = {
  nodes: [persist, associate, newRecord, record, existing, cookie],
  relationships: [
    ...[associate, newRecord, record, existing, cookie].map(step => ({ type: "contains" as const,
      from: persist.id, to: step.id, sources: step.sources })),
    { type: "next", from: associate.id, to: newRecord.id, sources: record.sources },
    { type: "next", from: newRecord.id, to: record.id, condition: "Yes", sources: record.sources },
    { type: "next", from: newRecord.id, to: existing.id, condition: "No", route: "side", sources: cookie.sources },
    { type: "next", from: record.id, to: cookie.id, sources: cookie.sources },
    { type: "next", from: existing.id, to: cookie.id, route: "merge", sources: cookie.sources },
    { type: "writes", from: record.id, to: table.id, condition: "Replacing sessions or missing a session ID", sources: record.sources },
    { type: "writes", from: existing.id, to: table.id, condition: "OAuth data was supplied for an existing session", sources: cookie.sources },
  ],
};

export const ziplineMigrationPattern = composePattern(schemaChange, sessionResource);
export const ziplineSessionPattern = composePattern(sessionWrite, sessionResource);
export const ziplineSessionLifecycle = composePattern(ziplineMigrationPattern, ziplineSessionPattern);
