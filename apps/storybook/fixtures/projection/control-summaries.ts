import type { MapInspection, MapItem } from '@narys/ui/lib/architecture-map-layout';
import type { BranchView, Structure, branchViews } from './branches';
import type { InvestigationScene } from './callers';
import type { InlineChoice } from './inline-branches';

type Control = Structure['controls'][number];
export type Preview = { branch: BranchView; placement?: InlineChoice; lineage: Lineage };
export type Summary = { label: string; choices: readonly Preview[] };
export type LineageRow = {
  kind: 'operation' | 'call' | 'decision' | 'switch' | 'loop' | 'callable' | 'step' | 'check';
  label: string;
  nodeId?: string;
};
export type Lineage = { rows: readonly LineageRow[] };

function count(n: number, singular: string, plural = singular + 's') {
  return n ? n + ' ' + (n === 1 ? singular : plural) : '';
}

function describe({ decisions, loops, switches }: Structure['counts']) {
  return [count(decisions, 'decision'), count(loops, 'loop'), count(switches, 'switch', 'switches')]
    .filter(Boolean)
    .join(' · ');
}

function countControls(controls: readonly Control[]) {
  const counts = { decisions: 0, loops: 0, switches: 0 };
  for (const control of controls) {
    if (control.kind === 'Decision') counts.decisions++;
    else if (control.kind === 'MultiWaySelection') counts.switches++;
    else counts.loops++;
  }
  return counts;
}

function byLine(a: Preview, b: Preview) {
  return a.branch.root.binding.startLine - b.branch.root.binding.startLine;
}

// Placement is ordered from the body to the test. An omitted branch is
// an expression check only when its enclosing step establishes that context.
function expressionStep(c: Control, placed: ReadonlyMap<string, MapItem>) {
  if (c.kind !== 'Decision' || placed.has(c.id)) return;
  const id = c.placement.findLast((id) => placed.has(id));
  const step = id && placed.get(id);
  if (step && (step.node.kind === 'Action' || step.node.kind === 'ControlTransfer')) return step;
}

function implementation(caller: Structure, callee: Structure, item: MapItem) {
  const calls = caller.calls.filter((c) => c.placement.includes(item.node.primaryId));
  const [call] = calls;
  return calls.length === 1 &&
    call &&
    call.targetId === callee.targetId &&
    call.bindingIds.length &&
    call.evidenceIds.length
    ? call
    : undefined;
}

function localPlacements(item: MapItem) {
  const placed = new Map<string, MapItem>();
  function visit(items: readonly MapItem[]) {
    for (const child of items) {
      if (child.flow || child.routes) continue;
      placed.set(child.node.primaryId, child);
      visit(child.children ?? []);
      visit(child.branch?.steps ?? []);
    }
  }
  visit(item.children ?? []);
  return placed;
}

type Body = {
  owner: Structure;
  key: string;
  rows: LineageRow[];
  controls: Map<string, LineageRow>;
};

// Placement IDs navigate this particular map. Only projected ancestry and a
// witnessed implementation can explain how two of those placements relate.
export function controlSummaries(
  scene: InvestigationScene,
  catalog: ReturnType<typeof branchViews> | undefined,
  choices: ReadonlyMap<string, InlineChoice>,
  inspectionFor: (id: string, open: ReadonlySet<string>) => MapInspection | undefined,
) {
  const summaries = new Map<string, Summary[]>();
  const lineage = new Map<string, Lineage>();
  const checks = new Map<string, Preview[]>();
  const result = { summaries, lineage, checks };
  if (!catalog || scene.callers || scene.branchId || scene.accessId) return result;
  const { structures, records, entries } = catalog;
  function collect(items: readonly MapItem[], parents: string[], parent?: Body) {
    for (const item of items) {
      const ownerId =
        item.flow?.coverage.subjectId ?? (item.routes ? item.node.primaryId : undefined);
      const owner = ownerId ? structures.get(ownerId) : undefined;
      const body = owner
        ? describeBody(item, owner, parents, parent)
        : ownerId
          ? undefined
          : parent;
      const path = [...parents, item.node.id];
      collect(item.children ?? [], path, body);
      collect(item.branch?.steps ?? [], path, body);
    }
  }
  function describeBody(
    item: MapItem,
    owner: Structure,
    parents: string[],
    parent?: Body,
  ): Body | undefined {
    const { id: key, primaryId, recordKind } = item.node;
    const target = inspectionFor(key, new Set(parents))?.target;
    if (
      !target ||
      target.request.snapshotId !== owner.snapshotId ||
      JSON.stringify(target.context) !== JSON.stringify(owner.context) ||
      (target.node.primaryId !== primaryId && target.node.primaryId !== owner.targetId)
    )
      return;
    const operation = recordKind === 'Operation';
    if (operation && !owner.operations.some((o) => o.id === primaryId && o.supportId)) return;
    if (recordKind === 'Callable' && owner.targetId !== primaryId) return;

    const placed = localPlacements(item);
    const controls = new Map<string, LineageRow>();
    for (const c of owner.controls) {
      const child = placed.get(c.id);
      const step = expressionStep(c, placed);
      if (step)
        controls.set(step.node.primaryId, {
          kind: 'step',
          nodeId: step.node.id,
          label: step.label ?? step.node.label,
        });
      const kind = step
        ? 'check'
        : c.kind === 'Decision'
          ? 'decision'
          : c.kind === 'MultiWaySelection'
            ? 'switch'
            : 'loop';
      const entry = entries.get(c.id);
      const text =
        entry?.subject ??
        child?.label ??
        child?.node.label ??
        entry?.title ??
        records.get(c.id)?.binding.target.node.label;
      controls.set(c.id, {
        nodeId: child?.node.id,
        kind,
        label: kind[0].toUpperCase() + kind.slice(1) + (text ? ' · ' + text : ''),
      });
    }

    let rows: LineageRow[] = [
      {
        nodeId: key,
        kind: operation ? 'operation' : 'callable',
        label:
          operation && item.detail
            ? item.detail + ' · ' + (item.label ?? item.node.label)
            : owner.name,
      },
    ];
    const call: LineageRow = { kind: 'call', nodeId: key, label: 'Calls ' + owner.name };
    if (parent) {
      const link = implementation(parent.owner, owner, item);
      if (!link) return;
      const enclosing = link.placement.flatMap((id) => parent.controls.get(id) ?? []);
      rows = [...parent.rows, ...enclosing, call];
    } else if (!operation && recordKind !== 'Callable') {
      // A focused workflow can begin at the call instead of the operation.
      const callers = [...structures.values()].filter(
        (s) =>
          s.operations.some((o) => o.id === scene.workflowId && o.supportId) &&
          implementation(s, owner, item),
      );
      if (callers.length !== 1 || !callers[0]) return;
      rows = [{ kind: 'operation', label: scene.title }, call];
    }

    // The full inventory includes expression tests and controls omitted in
    // focused maps. A badge describes the nodes this particular map can open.
    const mapped: Control[] = [];
    const targets: Preview[] = [];
    for (const c of owner.controls) {
      const child = placed.get(c.id);
      if (child && child.node.recordKind !== c.kind) continue;
      const branch = entries.get(c.id);
      const members = c.placement.flatMap((id) => controls.get(id) ?? []);
      const trail = { rows: [...rows, ...members] };
      if (child) lineage.set(child.node.id, trail);
      if (c.kind === 'Loop' || c.kind === 'CollectionIteration') {
        if (child) mapped.push(c);
        continue;
      }
      if (!branch || branch.result.ownerId !== owner.targetId) continue;
      if (!child) {
        const step = members.findLast((row) => row.kind === 'step')?.nodeId;
        const preview = { branch, lineage: trail };
        for (const id of step ? [key, step] : [key]) {
          const list = checks.get(id) ?? [];
          list.push(preview);
          checks.set(id, list);
        }
        continue;
      }
      const placement = choices.get(child.node.id);
      if (!placement || !placement.parents.includes(key) || placement.branch !== branch) continue;
      const preview = { branch, placement, lineage: trail };
      mapped.push(c);
      targets.push(preview);
      // A grouped side branch still shows its Yes and No destinations.
      if (!child.children?.length) continue;
      const text = [count(c.cases?.length ?? 0, 'case'), branch.summary]
        .filter(Boolean)
        .join(' · ');
      summaries.set(child.node.id, [{ label: text, choices: [preview] }]);
    }
    targets.sort(byLine);
    for (const c of mapped) {
      const child = placed.get(c.id);
      if (!child || summaries.has(child.node.id)) continue;
      const text = describe(
        countControls(mapped.filter((member) => member.ancestors.includes(c.id))),
      );
      if (!text) continue;
      summaries.set(child.node.id, [
        {
          label: text,
          choices: targets.filter((t) => t.lineage.rows.some((r) => r.nodeId === child.node.id)),
        },
      ]);
    }
    const counts = countControls(mapped);
    const label = describe(counts);
    if (label) summaries.set(key, [{ label, choices: targets }]);
    if (parent) {
      const { loops, switches } = counts;
      const nested = [count(loops, 'loop'), count(switches, 'switch', 'switches')]
        .filter(Boolean)
        .join(', ');
      if (nested) {
        const links = targets.filter((t) => t.branch.root.node.recordKind === 'MultiWaySelection');
        const parts = summaries.get(parent.key) ?? [];
        parts.push({
          label: nested + ' in ' + owner.name,
          choices: links.length ? links : targets,
        });
        summaries.set(parent.key, parts);
      }
    }
    return { owner, key, rows, controls };
  }
  collect(scene.data.columns.flat(), []);
  for (const list of checks.values()) list.sort(byLine);
  return result;
}
