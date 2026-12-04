import { layoutExpandableFlow, type ExpandableFlow, type ExpandableLayout, type ExpandableState } from "./expandable-flow";
import type { FlowState, FlowTransition } from "./posthog-purge-review";
import type { FlowRegion } from "./narys-repository/Components/flow-types";
import type { InlineSourceNavigation } from "./source-navigation";
import { ziplineSemanticBoard } from "./zipline-semantic-map";
import { ziplineMigrationCards, ziplineSchemaEffects, ziplineTablesCard } from "./zipline-schema-graph";
import { relationshipWorkflow, ziplineOverviewTransitions, ziplineRelationshipPositions, ziplineWorkflowRelationships } from "./zipline-workflow-relationships";

function workflow(id: string): ExpandableState {
  const state = ziplineSemanticBoard.navigation.pathTo(id).at(-1);
  if (!state) throw new Error(`Missing Zipline graph node ${id}`);
  return relationshipWorkflow(state);
}

export const ziplineInlineRelationshipFlow: ExpandableFlow = {
  states: ziplineRelationshipPositions.map(({ id, kindLabel }) => {
    const state = workflow(id);
    if (id === "server" || id === "auth") return { ...state, kindLabel, body: undefined };
    if (id === "database") return { ...state, kindLabel, region: { kind: "runtime", label: "Data store" }, body: {
      states: [ziplineTablesCard, workflow("choose-database"), workflow("migrate-schema")], transitions: [], exit: id, entryEdge: false,
    } };
    if (id === "start-server" && state.body) return { ...state, kindLabel, body: { ...state.body,
      states: state.body.states.map(step => step.id === "start-server/db" ? {
        ...step, kind: "call", kindLabel: `Startup step · ${ziplineMigrationCards.length} migrations`,
        detail: "Startup loads the tracked Drizzle migration files. Which files run depends on the database history and the applicable baseline path.",
        region: { kind: "subflow", label: "Tracked migrations in order" },
        body: { states: ziplineMigrationCards, transitions: [], exit: step.id, entryEdge: false },
      } : step),
    } };
    return { ...state, kindLabel };
  }),
  transitions: ziplineOverviewTransitions,
  exit: "database",
};

const paths = new Map<string, readonly ExpandableState[]>();
const fileIds = new Map<string, string>();

function index(state: ExpandableState, ancestors: readonly ExpandableState[]) {
  const path = [...ancestors, state];
  paths.set(state.id, path);
  for (const source of state.sources) {
    if (!fileIds.has(source.path)) fileIds.set(source.path, state.id);
  }
  for (const child of state.body?.states ?? []) index(child, path);
}

for (const state of ziplineInlineRelationshipFlow.states) index(state, []);

const links = new Map([...ziplineSemanticBoard.navigation.links].map(([id, links]) => [id, links.filter(link => paths.has(link.target))]));
for (const effect of ziplineSchemaEffects) {
  const migration = paths.get(effect.from)?.at(-2);
  const forward = { target: effect.to, label: `${effect.label} ${effect.destination}` };
  links.set(effect.from, [forward]);
  if (migration) links.set(effect.to, [...(links.get(effect.to) ?? []), { target: effect.from, label: migration.title }]);
}

export const ziplineInlineRelationshipNavigation: InlineSourceNavigation = {
  fileIds, fileTarget: "component", searchLabel: "Find a workflow, migration, or table",
  pathTo: id => paths.get(id) ?? [],
  search: [...paths].map(([id, path]) => ({ id, title: path.at(-1)!.title, detail: path.at(-2)?.title ?? "Zipline" })),
  links,
};

export const ziplineInlineRelationshipFiles = {
  sourceRoot: ziplineSemanticBoard.repositoryIndex.sourceRoot,
  paths: [...fileIds.keys()].sort(),
  areas: {},
};

const cardHeight = 56;
const workflowCardAndPadding = 318;

export function layoutZiplineInlineRelationshipGraph(flow: ExpandableFlow, expanded: ReadonlySet<string>, title: string): ExpandableLayout {
  const states: FlowState[] = [];
  const transitions: FlowTransition[] = [];
  const regions: FlowRegion[] = [];
  const controls: ExpandableState[] = [];
  let workflowHeight = 0;
  let databaseShift = 0;
  let right = 1130;
  let bottom = 485;

  for (const [index, state] of flow.states.entries()) {
    const position = ziplineRelationshipPositions[index];
    const isWorkflow = position.kindLabel === "Workflow";
    const x = position.x + (position.id === "database" ? databaseShift : 0);
    const y = position.y + (isWorkflow ? workflowHeight : 0);
    const body = state.id === "start-server" && state.body && expanded.has("start-server/db") ? { ...state.body,
      transitions: state.body.transitions.map(edge => edge.from === "start-server/db" ? { ...edge, route: "skip" as const } : edge),
    } : state.body;
    const part = layoutExpandableFlow({ states: [{ ...state, column: 0, body }], transitions: [], exit: state.id }, expanded, title, 36);
    const offsetX = x - part.diagram.states[0].x;
    const region = part.regions[0];
    if (isWorkflow && region) {
      workflowHeight += region.y + region.height - cardHeight;
      databaseShift = Math.max(databaseShift, region.x + region.width + offsetX - x - workflowCardAndPadding);
    }
    right = Math.max(right, part.diagram.bounds.x + part.diagram.bounds.width + offsetX);
    bottom = Math.max(bottom, y + (region ? region.y + region.height : cardHeight) + 24);
    states.push(...part.diagram.states.map(node => ({ ...node, x: node.x + offsetX, y: node.y + y })));
    regions.push(...part.regions.map(region => ({ ...region, x: region.x + offsetX, y: region.y + y })));
    transitions.push(...part.diagram.transitions.map(edge => ({ ...edge, lane: edge.lane === undefined ? undefined : edge.lane + offsetX })));
    controls.push(...part.controls);
  }

  const visible = new Set(states.map(state => state.id));
  for (const edge of flow.transitions) {
    const relation = ziplineWorkflowRelationships.find(item => item.to === edge.to && paths.get(item.from)?.[0]?.id === edge.from);
    transitions.push({ ...edge,
      from: relation && visible.has(relation.from) ? relation.from : edge.from,
      lane: edge.lane === undefined ? undefined : edge.lane + (edge.to === "database" ? databaseShift : 0),
    });
  }
  for (const [index, effect] of ziplineSchemaEffects.filter(effect => visible.has(effect.from) && visible.has(effect.to)).entries()) {
    transitions.push({ from: effect.from, to: effect.to, label: effect.label,
      across: "right", lane: 730 + databaseShift + (index % 5) * 12, relationship: true,
    });
  }
  return { regions, controls, exit: flow.exit,
    diagram: { title, summary: "", states, transitions, bounds: { x: 0, y: 40, width: right, height: bottom - 40 } },
  };
}
