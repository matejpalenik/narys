import type { DirectCallerResult } from '@narys/projection/engine';
import type { ScopedInspectorResponse } from '@narys/projection/scoped-model';
import type { RecordId, SnapshotId } from '@narys/semantic-model';
import type {
  ArchitectureMap,
  ArchitectureMapData,
  MapInspection,
  MapItem,
} from '@narys/ui/components/architecture-map';
import type { ComponentProps } from 'react';

// Identifiers are checked by the generator before serialization.
export type Recorded<T> = T extends RecordId | SnapshotId
  ? string
  : { [K in keyof T]: Recorded<T[K]> };
type Result = Recorded<DirectCallerResult>;
type Response = Extract<ScopedInspectorResponse, { section: 'source' }>;
export type ReadSource = ComponentProps<typeof ArchitectureMap>['readSource'];
export type CallerCatalog = {
  results: readonly Result[];
  sources: readonly { binding: MapInspection; response: Response }[];
};

type Location = {
  id: string;
  label: string;
  exact: MapInspection;
  context?: MapInspection;
  possible: boolean;
};
export type Caller = { method: string; sites: Location[] };
export type InvestigationScene = {
  branchId?: string;
  workflowId?: string;
  accessId?: string;
  title: string;
  file?: string;
  hint: string;
  data: ArchitectureMapData;
  open: readonly string[];
  method?: string;
  helper?: string;
  callers?: ReadonlyMap<string, Caller>;
};

type System = {
  data: ArchitectureMapData;
  inspectionFor: (id: string, open: ReadonlySet<string>) => MapInspection | undefined;
  replay: ReadSource;
};

function placements(item: MapItem): MapItem[] {
  return [
    item,
    ...(item.children ?? []).flatMap(placements),
    ...(item.branch?.steps ?? []).flatMap(placements),
  ];
}

function witnesses(sites: Result['callers'][number]['sites']) {
  return sites.flatMap((site) =>
    site.contributions.flatMap(({ witness, qualifierIds }) => {
      if (witness.kind !== 'binding' || witness.callSiteId !== site.id)
        throw Error('Missing binding witness.');
      return [site.id, witness.writtenReferenceId, ...witness.bindingIds, ...qualifierIds];
    }),
  );
}

function location(binding: MapInspection) {
  return binding.path.split('/').at(-1) + ':' + binding.startLine;
}

export function replaySources(
  sources: ReadonlyMap<string, CallerCatalog['sources'][number]>,
  fallback?: ReadSource,
): ReadSource {
  return async (request, signal) => {
    signal.throwIfAborted();
    const row =
      request.citation.kind === 'record' ? sources.get(request.citation.recordId) : undefined;
    if (row && row.response.sceneId === request.sceneId) {
      const response = row.response;
      if (
        response.snapshotId !== request.snapshotId ||
        response.schemaVersion !== request.schemaVersion ||
        response.selection.kind !== request.selection.kind ||
        response.selection.id !== request.selection.id ||
        response.contributionId !== request.contributionId ||
        response.data.location.id !== request.evidenceId
      )
        throw Error('Mismatched source inspection.');
      return response;
    }
    if (fallback) return fallback(request, signal);
    throw Error('Unrecorded source selection.');
  };
}

// Use a unique operation only when the engine witnessed its implementation. Otherwise show
// the callable itself, even when it has no placement on the original system map.
export function callerViews(catalog: CallerCatalog, system?: System) {
  const sources = new Map(catalog.sources.map((row) => [row.binding.target.node.primaryId, row]));
  function binding(id: string) {
    const row = sources.get(id);
    if (!row) throw Error('Missing recorded caller evidence.');
    return row.binding;
  }
  const recorded = new Map(catalog.sources.map(({ binding }) => [binding.target.node.id, binding]));
  const offsets = new Map(
    catalog.sources.map(({ binding, response }) => [binding, response.data.location.startByte]),
  );
  const inspectionFor = (id: string, open: ReadonlySet<string>) =>
    system?.inspectionFor(id, open) ?? recorded.get(id);
  const replay = replaySources(sources, system?.replay);
  const existing = system?.data.columns.flat().flatMap(placements) ?? [];
  const closed = new Set<string>();
  const items = new Map<string, MapItem>();
  for (const { binding: target } of catalog.sources) {
    if (target.target.node.kind !== 'Callable') continue;
    const targetId = target.target.node.primaryId;
    const { snapshotId } = target.target.request;
    const displayed = existing.filter((item) => {
      if (item.node.kind !== 'Operation' && item.node.kind !== 'Callable') return false;
      const selection = inspectionFor(item.node.id, closed)?.target;
      return selection?.request.snapshotId === snapshotId && selection.node.primaryId === targetId;
    });
    items.set(
      targetId,
      displayed.length === 1
        ? displayed[0]!
        : { node: target.target.node, detail: target.path.split('/').at(-1) },
    );
  }

  const scenes = new Map<string, InvestigationScene>();
  const incoming = new Set<string>();
  const connections: ArchitectureMapData['links'][number][] = [];
  for (const answer of catalog.results) {
    const helper = items.get(answer.targetId);
    if (!helper) throw Error('Missing selected implementation.');
    const rows = answer.callers
      .map((group) => {
        const represented = items.get(group.id);
        const operation = group.operations.find((o) => o.id === represented?.node.primaryId);
        const declaration = binding(group.id);
        const owner =
          represented && (operation || represented.node.primaryId === group.id)
            ? represented
            : { node: declaration.target.node, detail: declaration.path.split('/').at(-1) };
        const method = operation && owner.detail ? owner.detail : group.name;
        const sites = group.sites
          .map((site) => {
            const exact = binding(site.id);
            const request = exact.target.request;
            if (
              request.snapshotId !== answer.snapshotId ||
              !site.evidenceIds.includes(request.evidenceId)
            )
              throw Error('Stale call site recording.');
            // Show the enclosing decision if the expanded map represents this exact call.
            const statements = owner.children?.filter(
              ({ node }) =>
                node.represented.kind === 'inline' && node.represented.ids.includes(site.id),
            );
            const context =
              statements?.length === 1 ? inspectionFor(statements[0]!.node.id, closed) : undefined;
            const possible = !site.contributions.some((c) => c.modality === 'declared-target');
            return {
              id: site.id,
              exact,
              possible,
              label: location(exact),
              ...(context?.target.request.snapshotId === answer.snapshotId &&
                context.path === exact.path &&
                context.startLine === exact.startLine && { context }),
            };
          })
          .sort(
            (a, b) =>
              a.exact.path.localeCompare(b.exact.path) ||
              (offsets.get(a.exact) ?? 0) - (offsets.get(b.exact) ?? 0),
          );
        const first = sites[0];
        if (!first) throw Error('Missing direct call site.');
        const link = {
          source: owner.node.id,
          target: helper.node.id,
          label:
            (sites.some((site) => site.possible) ? 'Possible · ' : '') +
            (sites.length > 1 ? sites.length + ' calls' : first.label),
          pattern: 'dashed' as const,
          witnesses: [...witnesses(group.sites), ...(operation ? [operation.supportId] : [])],
        };
        return { owner, method, sites, link, first };
      })
      .sort(
        (a, b) =>
          a.first.exact.path.localeCompare(b.first.exact.path) ||
          a.first.exact.startLine - b.first.exact.startLine,
      );
    const callers = new Map(rows.map((row) => [row.owner.node.id, row]));
    // A recursive call uses the existing target placement. Never duplicate a node ID.
    const others = rows.filter((row) => row.owner.node.id !== helper.node.id);
    const links = others.map((row) => row.link);
    if (rows.length) incoming.add(helper.node.id);
    connections.push(...links);
    scenes.set(helper.node.id, {
      title: 'Direct callers of ' + answer.name,
      helper: answer.name,
      callers,
      open: [],
      hint: callers.has(helper.node.id)
        ? 'This function calls itself. Select it to inspect the recursive call.'
        : rows.length
          ? 'Select a caller to inspect its code. Dynamic calls can be missing.'
          : 'No known direct callers in this snapshot. Dynamic calls can be unresolved.',
      data: { columns: [[], others.map((r) => r.owner), [helper]], links },
    });
  }
  // With no architecture map, show source-backed functions and their projected calls.
  const nodes = [...items.values()];
  const data = system?.data ?? {
    columns: [
      [],
      nodes.filter((n) => !incoming.has(n.node.id)),
      nodes.filter((n) => incoming.has(n.node.id)),
    ] as const,
    links: connections,
  };
  return { scenes, data, inspectionFor, replay };
}

// Dimming changes presentation only. Walk each placement up to its nearest visible
// container, keeping ancestors legible without treating the whole container as a caller.
export function callerHighlights(
  data: ArchitectureMapData,
  visible: ReadonlyMap<string, unknown>,
  focus: InvestigationScene,
) {
  const kept = new Set<string>();
  const highlighted = new Set<string>();
  const represented = new Set<string>();
  const sites = new Map<string, Location>();
  for (const caller of focus.callers?.values() ?? [])
    for (const site of caller.sites) sites.set(site.id, site);
  const target = focus.data.columns[2][0]?.node.id;
  function visit(item: MapItem, parents: string[]) {
    const id = item.node.id;
    const path = visible.has(id) ? [...parents, id] : parents;
    const member = item.node.represented;
    const matches = member.kind === 'inline' ? member.ids.filter((key) => sites.has(key)) : [];
    const caller = focus.callers?.get(id);
    const direct = caller || matches.length;
    if (id === target || direct) {
      path.forEach((key) => kept.add(key));
      const nearest = path.at(-1);
      if (direct && nearest) {
        highlighted.add(nearest);
        caller?.sites.forEach((site) => represented.add(site.id));
        matches.forEach((site) => represented.add(site));
      }
    }
    item.children?.forEach((child) => visit(child, path));
    item.branch?.steps.forEach((child) => visit(child, path));
  }
  data.columns.flat().forEach((item) => visit(item, []));
  return { kept, highlighted, sites, represented };
}
