import type { ExpandableState } from "./expandable-flow";
import type { SourceExcerpt } from "./presentation";
import type { WorkflowRelationship } from "./workflow-relationships";
import fixture from "./zipline-schema-fixture.json";
import { ziplineSnapshot } from "./zipline-runtime-fixture";

if (fixture.revision !== ziplineSnapshot.revision) throw new Error("Zipline schema evidence must match the pinned source.");

function pin(excerpt: Omit<SourceExcerpt, "href">): SourceExcerpt {
  return { ...excerpt, href: `https://github.com/${ziplineSnapshot.repository}/blob/${ziplineSnapshot.revision}/${excerpt.path}#${excerpt.range}` };
}

const titles: Readonly<Record<string, string>> = {
  Creates: "Create", "Adds columns to": "Add columns to", Alters: "Alter",
  Indexes: "Change indexes on", "Updates rows in": "Update rows in", Changes: "Change",
};

export const ziplineSchemaEffects: readonly WorkflowRelationship[] = fixture.migrations.flatMap(migration =>
  migration.effects.map(effect => ({
    id: `${migration.id}/${effect.table}`, from: `effect/${migration.id}/${effect.table}`, to: `table/${effect.table}`,
    open: `table/${effect.table}`, label: effect.label, destination: effect.table,
  })));

export const ziplineMigrationCards: readonly ExpandableState[] = fixture.migrations.map((migration, order) => {
  const states = migration.effects.map((effect): ExpandableState => ({
    id: `effect/${migration.id}/${effect.table}`, kind: "action", kindLabel: "Schema effect",
    title: `${titles[effect.label]} ${effect.table}${effect.label === "Creates" ? " table" : ""}`,
    detail: `SQL statements in ${migration.id} that affect the ${effect.table} table.`,
    sources: [pin(effect.evidence[0]), ...effect.evidence.slice(1).map(pin)],
  }));
  return {
    id: `migration/${migration.id}`, kind: "migration", title: migration.title,
    kindLabel: `Migration ${order + 1}/${fixture.migrations.length}`,
    detail: `${migration.id} affects ${states.length} ${states.length === 1 ? "table" : "tables"}. Whether it runs on startup depends on the database's migration history.`,
    sources: [pin(migration.evidence)], region: { kind: "subflow", label: "Table effects" },
    body: { states, transitions: [], exit: `migration/${migration.id}`, entryEdge: false },
  };
});

export const ziplineTablesCard: ExpandableState = {
  id: "database/tables", kind: "schema", kindLabel: `Schema · ${fixture.tables.length} tables`, title: "Tables",
  detail: "Physical tables declared in the pinned Drizzle schema.",
  sources: [pin({ ...fixture.tables[0].evidence, label: "Example table declaration" })], region: { kind: "subflow", label: "Database schema" },
  body: {
    states: fixture.tables.map(table => ({ id: `table/${table.name}`, kind: "table", title: table.name,
      detail: `The ${table.name} table in the pinned Drizzle schema. Related migrations link to their SQL effects.`,
      sources: [pin(table.evidence)],
    })),
    transitions: [], exit: "database/tables", entryEdge: false,
  },
};
