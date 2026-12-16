import type { SqlAccessResult } from '@narys/projection/engine';
import type {
  ArchitectureMapData,
  MapInspection,
  MapItem,
} from '@narys/ui/components/architecture-map';
import {
  replaySources,
  type CallerCatalog,
  type InvestigationScene,
  type Recorded,
} from './callers';

export type AccessCatalog = {
  results: readonly Recorded<SqlAccessResult>[];
  sources: CallerCatalog['sources'];
};
export type SqlSite = {
  id: string;
  action: string;
  location: string;
  binding: MapInspection;
  read: boolean;
  qualified: boolean;
};
export type RelationAccess = {
  name: string;
  item: MapItem;
  sites: SqlSite[];
  gapIds: readonly string[];
  scene: InvestigationScene;
};

// The browser plays the engine's result for a single pin. It never interprets SQL.
export function sqlViews(catalog: AccessCatalog, sourceFiles: Record<string, string>) {
  const files = new Map(
    Object.entries(sourceFiles).map(([path, text]) => [path.replace(/^\.\//, ''), text]),
  );
  const sources = new Map(catalog.sources.map((row) => [row.binding.target.node.primaryId, row]));
  const byNode = new Map(catalog.sources.map(({ binding }) => [binding.target.node.id, binding]));
  const tables = new Map<string, RelationAccess>();
  const byStatement = new Map<string, { tableId: string; siteId: string }[]>();
  const allStatements = new Map<string, MapItem>();
  const allLinks: ArchitectureMapData['links'][number][] = [];
  for (const result of catalog.results) {
    const target = sources.get(result.targetId)?.binding;
    if (!target || target.target.request.snapshotId !== result.snapshotId)
      throw Error('Missing selected relation');
    const item = { node: target.target.node };
    const links: ArchitectureMapData['links'][number][] = [];
    const sites = [...result.reads, ...result.writes]
      .map((entry) => {
        const { contribution, statementId, evidenceIds } = entry;
        const { witness } = contribution;
        const binding = sources.get(statementId)?.binding;
        if (
          !binding ||
          binding.target.request.snapshotId !== result.snapshotId ||
          !evidenceIds.includes(binding.target.request.evidenceId) ||
          contribution.sourceId !== statementId ||
          contribution.targetId !== result.targetId ||
          contribution.modality !== 'potential-effect' ||
          witness.kind !== 'qualified' ||
          witness.recordKind !== 'sql_database.StatementEffect'
        )
          throw Error('Mismatched SQL statement or effect');
        const read = entry.action === 'read';
        const action = read ? 'SELECT' : entry.action.toUpperCase();
        const location = binding.path.split('/').at(-1) + ':' + binding.startLine;
        const node = binding.target.node;
        // The exact statement can carry more than one effect. Keep its placement unique.
        const previous = allStatements.get(node.id);
        allStatements.set(node.id, {
          node,
          label: previous && previous.label !== action ? 'SQL statement' : action,
          detail: location,
        });
        links.push({
          source: node.id,
          target: item.node.id,
          label: read ? 'May read' : 'May write',
          summary: 'May access',
          pattern: read ? 'dashed' : 'dotted',
          witnesses: [witness.recordId, ...witness.orderedWitness],
        });
        const matches = byStatement.get(node.id) ?? [];
        matches.push({ tableId: item.node.id, siteId: witness.recordId });
        byStatement.set(node.id, matches);
        return {
          id: witness.recordId,
          read,
          action,
          location,
          binding,
          qualified: contribution.qualifierIds.length > 0,
        };
      })
      .sort(
        (a, b) =>
          a.binding.path.localeCompare(b.binding.path) || a.binding.startLine - b.binding.startLine,
      );
    const statements = [...new Set(sites.map((site) => site.binding.target.node.id))].map((id) =>
      allStatements.get(id)!,
    );
    const scene: InvestigationScene = {
      title: 'SQL access to ' + result.name,
      hint: 'Select a statement to inspect its source. Each connection shows a possible effect.',
      data: { columns: [[], statements, [item]], links },
      open: [],
    };
    tables.set(result.targetId, { name: result.name, item, sites, gapIds: result.gapIds, scene });
    allLinks.push(...links);
  }
  const data: ArchitectureMapData = {
    columns: [
      [],
      [...allStatements.values()].sort((a, b) =>
        (a.detail ?? '').localeCompare(b.detail ?? '', undefined, { numeric: true }),
      ),
      [...tables.values()].map((t) => t.item),
    ],
    links: allLinks,
  };
  const replay = replaySources(sources);
  // Start the example on a relation with evidence. Selection always uses identity.
  const initial = [...tables.values()].toSorted((a, b) => b.sites.length - a.sites.length)[0];
  if (!initial) throw Error('Missing a SQL relation for the example.');
  return {
    initial: initial.item.node,
    tables,
    byStatement,
    data,
    files,
    replay,
    inspectionFor: (id: string) => byNode.get(id),
    scenes: new Map<string, InvestigationScene>(),
  };
}
