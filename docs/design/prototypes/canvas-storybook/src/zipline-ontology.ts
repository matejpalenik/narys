import type { PatternRelationship } from "./pattern-graph";
import type { SourceExcerpt } from "./presentation";
import { ziplineSessionLifecycle } from "./zipline-patterns";
import { ziplinePin, ziplineSnapshot } from "./zipline-runtime-fixture";

type ExtractionSource = "migration" | "write" | "import" | "schema";
type OntologyKind = "Migration step" | "Workflow step" | "Table";

interface EvidenceRequirement {
  readonly input: ExtractionSource;
  readonly label: string;
}

interface RelationshipRule {
  readonly predicate: string;
  readonly label: string;
  readonly from: OntologyKind;
  readonly to: OntologyKind;
  readonly condition: "none" | "when conditional";
  readonly requirements: readonly EvidenceRequirement[];
}

const create = ziplineSessionLifecycle.relationships.find(edge => edge.type === "creates");
const write = ziplineSessionLifecycle.relationships.find(edge => edge.type === "writes" && edge.from === "save-session/record");
const table = ziplineSessionLifecycle.nodes.find(node => node.id === "table/UserSession");

if (!create || !write || !table) throw new Error("Expected the pinned Zipline session lifecycle fixture.");

const tableId = table.id;
const omittedContainers = new Set(["database", "database/tables"]);

const sources: Record<ExtractionSource, SourceExcerpt> = {
  migration: create.sources[0],
  write: write.sources[0],
  import: ziplinePin("src/server/session.ts", 5, 5, "Resolve the imported table symbol",
    "import { userSessions } from '@/lib/db/schema';"),
  schema: table.sources[0],
};

export const sessionOntology = {
  createsTable: {
    predicate: "createsTable", label: "Creates table", from: "Migration step", to: "Table",
    condition: "none",
    requirements: [
      { input: "migration", label: "DDL declares the table" },
    ],
  },
  writesRows: {
    predicate: "writesRows", label: "Writes rows", from: "Workflow step", to: "Table",
    condition: "when conditional",
    requirements: [
      { input: "write", label: "Row operation and enclosing guard" },
      { input: "import", label: "Import resolves the table symbol" },
      { input: "schema", label: "Schema binds the symbol to a table" },
    ],
  },
} satisfies Record<string, RelationshipRule>;

export type SessionPredicate = keyof typeof sessionOntology;

const candidates = { createsTable: create, writesRows: write } satisfies Record<SessionPredicate, PatternRelationship>;
const writeGuard = "overwriteSessions || !session.sessionId";
const fixtureMarkers: Readonly<Record<ExtractionSource, readonly string[]>> = {
  migration: ['CREATE TABLE "UserSession"'],
  write: [`if (${writeGuard})`, "insert(userSessions)"],
  import: ["import { userSessions } from '@/lib/db/schema'"],
  schema: ["export const userSessions = pgTable(", "'UserSession'"],
};

export function evaluateSessionClaim(predicate: SessionPredicate, includeSchema: boolean) {
  const rule: RelationshipRule = sessionOntology[predicate];
  const checks = rule.requirements.map(requirement => {
    const source = sources[requirement.input];
    const available = requirement.input !== "schema" || includeSchema;
    const pinned = source.href?.startsWith(`https://github.com/${ziplineSnapshot.repository}/blob/${ziplineSnapshot.revision}/`);
    const matched = Boolean(available && pinned && fixtureMarkers[requirement.input].every(text => source.code.includes(text)));
    return { label: requirement.label, available, matched, source };
  });
  const candidate = candidates[predicate];
  const [firstSource, ...additionalSources] = checks.map(check => check.source);
  const supported = candidate.to === tableId && checks.every(check => check.matched);
  const relationship: PatternRelationship | undefined = supported && firstSource
    ? { ...candidate, sources: [firstSource, ...additionalSources] } : undefined;
  return { rule, checks, relationship, guard: predicate === "writesRows" ? writeGuard : undefined };
}

export function sessionExtractionGraph(includeSchema: boolean) {
  const claims = {
    createsTable: evaluateSessionClaim("createsTable", includeSchema),
    writesRows: evaluateSessionClaim("writesRows", includeSchema),
  };
  const nodes = ziplineSessionLifecycle.nodes.filter(node => !omittedContainers.has(node.id)).map(node => node.id !== tableId ? node : {
    ...node,
    column: 1,
    detail: "The table created by the baseline migration. Session writes link here when their table binding is established.",
    sources: includeSchema ? node.sources : [sources.migration] as const,
  });
  const relationships = ziplineSessionLifecycle.relationships.filter(edge => edge.type !== "creates" && edge.type !== "writes"
    && !omittedContainers.has(edge.from) && !omittedContainers.has(edge.to));
  for (const { relationship } of Object.values(claims)) {
    if (relationship) relationships.push(relationship);
  }
  return { claims, graph: { nodes, relationships } };
}
