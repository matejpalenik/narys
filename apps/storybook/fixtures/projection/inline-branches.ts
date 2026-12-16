import type { InlineBranchLink } from '@narys/projection/engine';
import type {
  ArchitectureMapData,
  MapInspection,
  MapItem,
} from '@narys/ui/lib/architecture-map-layout';
import type { BranchView, branchViews } from './branches';
import type { InvestigationScene } from './callers';

type Catalog = ReturnType<typeof branchViews>;
type Placement = { item: MapItem; parents: readonly string[] };
export type InlineChoice = Placement & {
  branch: BranchView;
  members: ReadonlyMap<string, Placement>;
  paths: readonly (readonly InlineBranchLink[])[];
};

function routes(
  branch: BranchView,
  binding: MapInspection,
  ownerId: string,
  placements: ReadonlyMap<string, Placement>,
) {
  const { result } = branch;
  if (
    result.snapshotId !== binding.target.request.snapshotId ||
    result.ownerId !== ownerId ||
    result.targetId !== binding.target.node.primaryId ||
    JSON.stringify(result.context) !== JSON.stringify(binding.target.context)
  )
    throw Error('Incompatible branch placement.');
  return result.routes.map((row) => {
    const visible: InlineBranchLink[] = [];
    for (const link of row) {
      const source = placements.get(link.source);
      const target = placements.get(link.target);
      if (!source || !target) break;
      visible.push({ ...link, source: source.item.node.id, target: target.item.node.id });
    }
    return visible;
  });
}

// Key by placement, never by display name. Entering a nested implementation starts
// a separate set of possible endpoints even if the same helper is expanded twice.
export function inlineChoices(
  data: ArchitectureMapData,
  catalog: Catalog | undefined,
  inspectionFor: (id: string, open: ReadonlySet<string>) => MapInspection | undefined,
) {
  const choices = new Map<string, InlineChoice>();
  if (!catalog) return choices;
  function collect(
    items: readonly MapItem[],
    parents: readonly string[],
    members: Map<string, Placement>,
  ) {
    for (const item of items) {
      const { id, primaryId } = item.node;
      members.set(primaryId, { item, parents });
      const nested = !!(item.flow || item.routes);
      const body = nested ? new Map<string, Placement>() : members;
      const ancestors = [...parents, id];
      collect(item.children ?? [], ancestors, body);
      collect(item.branch?.steps ?? [], ancestors, body);
      if (!nested) continue;
      for (const [target, placement] of body) {
        const branch = catalog?.entries.get(target);
        if (!branch) continue;
        const key = placement.item.node.id;
        const binding = inspectionFor(key, new Set(placement.parents));
        if (!binding || binding.target.node.primaryId !== target) continue;
        const paths = routes(
          branch,
          binding,
          item.flow?.coverage.subjectId ?? item.node.primaryId,
          body,
        );
        choices.set(key, { ...placement, branch, paths, members: body });
      }
    }
  }
  collect(data.columns.flat(), [], new Map());
  return choices;
}

// A source-only repository can have choices but no authored architecture. Display
// its callable and the reached outcomes. The engine supplies all links, including
// the link to any subsequent decision. A shared action gets one placement.
export function callableScene(catalog: Catalog, ownerId: string): InvestigationScene {
  const root = catalog.records.get(ownerId)?.binding;
  if (!root || root.target.node.recordKind !== 'Callable') throw Error('Missing branch owner.');
  const entries = [...catalog.entries.values()].filter((b) => b.result.ownerId === ownerId);
  const members = new Map<string, Placement>();
  const children: MapItem[] = [];
  function add(item: MapItem, into: MapItem[]) {
    if (members.has(item.node.primaryId)) return;
    members.set(item.node.primaryId, { item, parents: [] });
    into.push(item);
  }
  for (const entry of entries) {
    const outcomes: MapItem[] = [];
    add({ node: entry.root.node, label: entry.canvasLabel, children: outcomes }, children);
    for (const path of entry.paths) {
      const action = path.destination;
      if (!action || catalog.entries.has(action.node.primaryId)) continue;
      add(
        { node: action.node, label: action.label, detail: 'L' + action.binding.startLine },
        outcomes,
      );
    }
  }
  const links = entries.flatMap((entry) =>
    routes(entry, entry.root.binding, ownerId, members).flat(),
  );
  const item: MapItem = { node: root.target.node, children, routes: links };
  return {
    title: root.target.node.label,
    hint: 'Select a branch label to follow its path. Use the chevron to reveal hidden steps.',
    open: [item.node.id],
    data: { columns: [[], [item], []], links: [] },
  };
}
