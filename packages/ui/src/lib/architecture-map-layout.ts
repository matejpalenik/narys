import type { CoverageEntry, FlowQualifier, PrimaryNode } from '@narys/projection/model';
import { type EdgeFork, ForkLayout } from '#lib/edge-fork';
import { Position, type NodeHandle } from '@xyflow/react';
import { architectureConnection, type ArchitectureEdge } from '#components/architecture-edge';
import type { ArchitectureFlowNode } from '#components/architecture-flow';
import type { NodeControls } from '#components/architecture-node';
import type { ConnectionHandleProps } from '#components/connection-handle';
import type { InspectionTarget } from '#components/contextual-inspection';
import type { SourceEvidenceProps } from '#components/source-evidence';

export type MapInspection = Pick<SourceEvidenceProps, 'highlights' | 'invocationResolution'> & {
  readonly target: InspectionTarget;
  readonly path: string;
  readonly startLine: number;
};

type Transfer = {
  readonly source: string;
  readonly target: string;
  readonly kind: FlowQualifier['transitionKind'];
  readonly caseExpression?: string;
};

export type MapFlow = {
  readonly sceneId: string;
  readonly coverage: CoverageEntry;
  readonly limitations: readonly (CoverageEntry & { readonly subjectKind: string })[];
  readonly inventory: readonly (FlowQualifier & {
    readonly id: string;
    readonly sourceId: string;
    readonly targetId: string;
    readonly evidenceIds: readonly string[];
    readonly edgeId?: string;
  })[];
  readonly illustration?: readonly {
    readonly source: string;
    readonly target: string;
    readonly kind: 'true' | 'false' | 'normal';
  }[];
  readonly transitions: readonly (Transfer & {
    readonly witness: string;
  })[];
};

export type MapItem = {
  readonly node: PrimaryNode;
  readonly label?: string;
  readonly detail?: string;
  readonly children?: readonly MapItem[];
  readonly flow?: MapFlow;
  /** Witnessed slice of a callable when a full flow scene is unavailable. */
  readonly routes?: readonly (Transfer & { readonly witnesses: readonly string[] })[];
  readonly branch?: {
    readonly regionId: string;
    readonly steps: readonly MapItem[];
    readonly summary?: MapItem;
  };
};

type MapLink = {
  readonly source: string;
  readonly target: string;
  readonly label: string;
  readonly pattern: 'dashed' | 'dotted';
  readonly summary?: string;
  readonly overview?: string;
  readonly witnesses: readonly string[];
};
export type ArchitectureMapData = {
  readonly columns: readonly [readonly MapItem[], readonly MapItem[], readonly MapItem[]];
  readonly links: readonly MapLink[];
};

export type MapAnchor = { readonly id: string; readonly x: number; readonly y: number };

type Placement = {
  item: MapItem;
  controls: NodeControls;
  column: number;
  x: number;
  y: number;
  width: number;
  height: number;
  parent?: Placement;
  expanded: boolean;
  flowX: number;
  handles: ConnectionHandleProps[];
  bounds: NodeHandle[];
};
type Connection = { source: Placement; target: Placement; links: MapLink[] };

const header = 72;
const loopEntryY = header + 16;
const loopRailInset = 14;
const inset = 12;
const gap = 12;
const mainWidth = 292;
const branchWidth = 244;
const branchGap = 80;
const stepGap = 36;
const labelGap = 52;
// A single step is already the most compact representation of that branch.
function branchSummary(item: MapItem) {
  const branch = item.branch;
  return branch && branch.steps.length > 1 ? branch.summary : undefined;
}

export function canExpand(item: MapItem) {
  return !!item.children?.length || !!branchSummary(item);
}

function choiceRow(item: MapItem) {
  return item.node.kind === 'Selection' || item.node.kind === 'Decision';
}

function port(
  p: Placement,
  edgeId: string,
  type: 'source' | 'target',
  position: Position,
  y: number | 'loop-entry',
  x = p.width / 2,
) {
  const id = type + '-' + edgeId;
  const vertical = position === Position.Top || position === Position.Bottom;
  const internal = y === 'loop-entry';
  const offsetY = internal ? loopEntryY : y;
  p.handles.push({
    id,
    type,
    position,
    ...((vertical || internal) && { offsetX: x }),
    ...((!vertical || internal) && { offsetY }),
  });
  p.bounds.push({
    id,
    type,
    position,
    width: 8,
    height: 8,
    x: vertical || internal ? x - 4 : position === Position.Right ? p.width : -8,
    y: vertical && !internal ? (position === Position.Bottom ? p.height : -8) : offsetY - 4,
  });
  return id;
}

function end(item: MapItem) {
  return { id: item.node.id, label: item.label ?? item.node.label };
}

// A visible connection summarizes the underlying witnesses at their nearest open boundaries.
// Never change the endpoints of a projection edge to describe this presentation.
function connections(
  links: readonly MapLink[],
  owners: ReadonlyMap<string, Placement>,
  left: number,
  right: number,
  center: number,
  stacked: boolean,
) {
  const groups = new Map<string, Connection>();
  for (const link of links) {
    const source = owners.get(link.source);
    const target = owners.get(link.target);
    if (!source || !target || !link.witnesses.length)
      throw Error('Missing map endpoint or witness');
    const key = source.item.node.id + '--' + target.item.node.id;
    const existing = groups.get(key);
    if (existing) existing.links.push(link);
    else groups.set(key, { source, target, links: [link] });
  }
  const peers = Array.from(groups.values());
  function offset(connection: Connection, side: 'source' | 'target') {
    const p = connection[side];
    const other = side === 'source' ? 'target' : 'source';
    const siblings = peers
      .filter((c) => c[side] === p && c[other].column !== p.column)
      .sort((a, b) => a[other].y - b[other].y);
    const step = Math.min(28, (header - 20) / Math.max(1, siblings.length - 1));
    return header / 2 + step * (siblings.indexOf(connection) - (siblings.length - 1) / 2);
  }
  const edges: ArchitectureEdge[] = [];
  for (const [id, connection] of groups) {
    const { source, target, links } = connection;
    const first = links[0];
    if (!first) throw Error('Missing map relationship');
    const around = stacked && target.y - source.y > header * 3;
    const vertical = stacked ? !around : source.column === target.column;
    const incoming = source.column === 0;
    const summary =
      !source.parent && !target.parent ? (first.overview ?? first.summary) : first.summary;
    const label = links.every((link) => link.label === first.label)
      ? first.label
      : (summary ?? first.label);
    const bypass = source.item.branch && !incoming ? source.y - 20 : undefined;
    const lane = incoming
      ? {
          startX: left + 8,
          endX: center - 88,
          labelX: links.length > 1 ? (left + center) / 2 : center - 48,
          anchor: 'target' as const,
        }
      : {
          ...(bypass !== undefined && { bypassY: bypass }),
          startX: right + 126,
          endX: right + 212,
          labelX: right + 63,
          anchor: 'source' as const,
        };
    const edge = architectureConnection(id, end(source.item), end(target.item), {
      witnesses: links.flatMap((link) => link.witnesses),
      label,
      pattern: first.pattern,
      hideUntilSelected: false,
      ...(!stacked && !vertical && { lane }),
    });
    edges.push({
      ...edge,
      sourceHandle: port(
        source,
        id,
        'source',
        vertical ? Position.Bottom : bypass !== undefined ? Position.Top : Position.Right,
        around ? header / 2 : offset(connection, 'source'),
        bypass !== undefined ? source.width - 32 : source.width / 2,
      ),
      targetHandle: port(
        target,
        id,
        'target',
        vertical ? Position.Top : around ? Position.Right : Position.Left,
        around ? header / 2 : offset(connection, 'target'),
      ),
      zIndex: 8,
    });
  }
  return edges;
}

class OperationLayout {
  private constructor() {}

  public static spacing(steps: readonly MapItem[], fork?: EdgeFork) {
    const source = fork && steps.find((child) => child.node.id === fork.source);
    const side =
      source?.branch &&
      (source.branch.summary?.node.id === fork?.target ||
        source.branch.steps.some((step) => step.node.id === fork?.target));
    const lanes = source && fork && !side ? fork.paths.length : 0;
    return {
      main: Math.max(mainWidth, lanes * 154),
      side: Math.max(
        branchWidth,
        source?.children?.some((child, i) => i > 0 && child.node.id === fork?.target)
          ? lanes * 154
          : 0,
      ),
      sideFork: !!side,
      extraWidth: side ? ForkLayout.sideGap - branchGap : 0,
    };
  }

  public static width(item: MapItem, open: ReadonlySet<string>, fork?: EdgeFork): number {
    if (!open.has(item.node.id) || !item.children?.length || choiceRow(item)) return 0;
    const lane = this.inset(item);
    const cases = Math.max(
      0,
      ...item.children.map((child) =>
        choiceRow(child) && open.has(child.node.id) ? (child.children?.length ?? 0) : 0,
      ),
    );
    const branches = item.children.some((child) => child.branch);
    // A group with coverage disclosures needs the full row so its heading
    // stays above the first child, even when the body has no side branch.
    const spacing = this.spacing(item.children, fork);
    const minimum =
      spacing.main +
      spacing.extraWidth +
      Math.max(branches || item.flow?.limitations.length ? 1 : 0, cases - 1) *
        (branchGap + spacing.side);
    return (
      2 * lane + Math.max(minimum, ...item.children.map((child) => this.width(child, open, fork)))
    );
  }

  public static inset(item: MapItem) {
    return item.node.kind === 'Loop' ? 44 : inset;
  }

  public static connect(
    visible: ReadonlyMap<string, Placement>,
    owners: ReadonlyMap<string, Placement>,
    fork?: EdgeFork,
  ) {
    const edges: ArchitectureEdge[] = [];
    const groups = new Map<string, string[]>();
    for (const parent of visible.values()) {
      const flow = parent.item.flow;
      const routes = parent.item.routes;
      if ((!flow && !routes) || !parent.expanded) continue;
      const illustrative = flow?.illustration !== undefined;
      if (
        illustrative &&
        (flow.coverage.status !== 'partial' || flow.inventory.length || flow.transitions.length)
      )
        throw Error('Illustrations require an explicitly missing flow');
      const inventory = new Map(flow?.inventory.map((transition) => [transition.id, transition]));
      for (const link of flow?.illustration ?? flow?.transitions ?? routes ?? []) {
        const source = owners.get(link.source);
        const target = owners.get(link.target);
        if (!source || !target) throw Error('Missing flow endpoint');
        if ('witness' in link) {
          const transfer = inventory.get(link.witness);
          if (
            !transfer?.edgeId ||
            transfer.transitionKind !== link.kind ||
            transfer.caseExpression !== link.caseExpression
          )
            throw Error('Missing or inconsistent flow witness');
        }
        const ids = 'witness' in link ? [link.witness] : 'witnesses' in link ? link.witnesses : [];
        if (!illustrative && !ids.length) throw Error('Missing route witness');
        if (source === target) continue;
        const id = 'flow-' + source.item.node.id + '--' + target.item.node.id;
        // A collapsed switch and a short-circuit guard may have several witnesses.
        const group = groups.get(id);
        if (group) {
          group.push(...ids);
          continue;
        }
        const witnesses = [...ids];
        groups.set(id, witnesses);
        const repeat = target.item.node.kind === 'Loop' && source.parent === target;
        const next = link.kind === 'iteration-next';
        const closedChoice = source.item.node.kind === 'Selection' && !source.expanded;
        const bypass = link.kind === 'case-unmatched' && !closedChoice;
        const toSide = source.x < target.x && !next;
        const fromSide = target.x < source.x && !repeat;
        let from = Position.Bottom;
        let to = Position.Top;
        let label = 'Next';
        if (repeat) {
          const skip = link.kind === 'continue';
          from = skip ? Position.Right : Position.Left;
          // Both returns meet the next-item port, still targeting the loop test.
          to = from;
          label = skip ? 'Continue' : 'Repeat';
        } else if (bypass) {
          from = Position.Left;
          to = Position.Left;
          label = 'Unmatched';
        } else if (!closedChoice) {
          if (toSide) {
            from = Position.Right;
            // A callable-only scene lays out the alternatives in a row below
            // the decision. Only a branch beside its parent needs left ports.
            if (link.kind === 'true' && source.item.branch) to = Position.Left;
          }
          if (fromSide) to = Position.Right;
          if (link.kind === 'true') label = 'Yes';
          if (link.kind === 'false') label = 'No';
          if (link.kind === 'case') label = link.caseExpression?.replaceAll("'", '') ?? 'Case';
          if (link.kind === 'default') label = 'Default';
          if (next) label = 'Next item';
          if (link.kind === 'iteration-exhausted') label = 'Done';
        }
        const expanded =
          fork &&
          fork.source === source.item.node.id &&
          fork.target === target.item.node.id &&
          (to === Position.Top || to === Position.Left) &&
          !bypass &&
          !repeat
            ? fork
            : undefined;
        const side = to === Position.Left;
        const ports =
          expanded &&
          ForkLayout.ports(expanded.paths.length, side ? target.height : target.width, side);
        const first = ports?.[0];
        const data = architectureConnection(id, end(source.item), end(target.item), {
          ...(expanded &&
            ports &&
            first !== undefined && {
              fork: { paths: expanded.paths, offsets: ports.map((p) => p - first) },
            }),
          witnesses,
          pattern: illustrative ? 'dash-dot' : repeat || bypass ? 'dashed' : 'solid',
          label,
          control: true,
          ...(repeat && {
            loopReturnX:
              target.x + (from === Position.Right ? target.width - loopRailInset : loopRailInset),
          }),
          ...(bypass && { labelBelow: (header + labelGap) / 2 }),
          hideUntilSelected: label === 'Next' || repeat,
        });
        edges.push({
          ...data,
          ...(illustrative && { ariaLabel: 'Inferred flow · ' + data.ariaLabel }),
          sourceHandle: port(
            source,
            id,
            'source',
            from,
            next ? 'loop-entry' : header / 2,
            source.flowX,
          ),
          targetHandle: port(
            target,
            id,
            'target',
            to,
            repeat ? 'loop-entry' : side && first !== undefined ? first : header / 2,
            !side && first !== undefined ? first : target.flowX,
          ),
          zIndex: 8,
        });
        ports
          ?.slice(1)
          .forEach((offset, i) =>
            port(
              target,
              id + '-path-' + i,
              'target',
              to,
              side ? offset : header / 2,
              side ? target.flowX : offset,
            ),
          );
      }
    }
    return edges;
  }
}

export function layoutArchitectureMap(
  data: ArchitectureMapData,
  open: ReadonlySet<string>,
  controls: (item: MapItem) => NodeControls,
  narrow: boolean,
  anchor?: MapAnchor,
  fork?: EdgeFork,
) {
  const owners = new Map<string, Placement>();
  const visible = new Map<string, Placement>();
  function visit(item: MapItem, p: Placement) {
    owners.set(item.node.id, p);
    for (const child of item.children ?? []) visit(child, p);
    for (const step of item.branch?.steps ?? []) visit(step, p);
  }
  function place(
    item: MapItem,
    column: number,
    x: number,
    y: number,
    width: number,
    parent?: Placement,
  ): Placement {
    const actions = controls(item);
    const p: Placement = {
      item,
      controls: actions,
      column,
      x,
      y,
      width,
      height: header + (actions.summary?.length && !open.has(item.node.id) ? 32 : 0),
      expanded: canExpand(item) && open.has(item.node.id),
      flowX: width / 2,
      handles: [],
      bounds: [],
      ...(parent && { parent }),
    };
    visible.set(item.node.id, p);
    owners.set(item.node.id, p);
    if (!item.children?.length || !p.expanded) {
      for (const child of item.children ?? []) visit(child, p);
    } else if (item.flow || item.routes || item.node.kind === 'Loop') {
      sequence(p, item.children);
    } else if (!choiceRow(item)) {
      for (const child of item.children) {
        const member = place(child, column, x + inset, y + p.height, width - inset * 2, p);
        p.height += member.height + gap;
      }
    }
    return p;
  }

  function sequence(p: Placement, steps: readonly MapItem[]) {
    const indent = OperationLayout.inset(p.item);
    const inner = p.width - 2 * indent;
    const sideCount = Math.max(
      0,
      ...steps.map((child) =>
        choiceRow(child) && open.has(child.node.id) && child.children?.length
          ? child.children.length - 1
          : child.branch
            ? 1
            : 0,
      ),
    );
    const spacing = OperationLayout.spacing(steps, fork);
    const main = inner - sideCount * (spacing.side + branchGap) - spacing.extraWidth;
    const x = p.x + indent;
    p.flowX = indent + main / 2;
    const loop = p.item.node.kind === 'Loop';
    let top = p.y + (loop ? loopEntryY + labelGap : header + 8);
    for (const child of steps) {
      const paths = fork?.source === child.node.id ? fork : undefined;
      const sideFork = paths && spacing.sideFork;
      const right = x + main + (sideFork ? ForkLayout.sideGap : branchGap);
      const wide = OperationLayout.width(child, open, fork) > main;
      const row = place(child, p.column, x, top, wide ? inner : main, p);
      if (wide) row.flowX = main / 2;
      let bottom = top + row.height;
      const branch = child.branch;
      if (branch) {
        let sideTop = top + (sideFork ? ForkLayout.sideOffset(paths.paths.length) : 0);
        const group = branchSummary(child);
        if (group && !row.expanded) {
          const summary = place(group, p.column, right, sideTop, spacing.side, p);
          bottom = Math.max(bottom, sideTop + summary.height);
          for (const step of branch.steps) visit(step, summary);
        } else {
          for (const step of branch.steps) {
            const side = place(step, p.column, right, sideTop, spacing.side, p);
            bottom = Math.max(bottom, sideTop + side.height);
            sideTop += side.height + stepGap;
          }
        }
      }
      if (sideFork)
        bottom = Math.max(
          bottom,
          top + header + 40 + (paths.paths.length - 1) * ForkLayout.rowHeight,
        );
      const vertical = paths && !sideFork;
      const forkCases = vertical && child.children?.some((c) => c.node.id === paths.target);
      if (choiceRow(child) && row.expanded) {
        const caseY = bottom + (forkCases ? ForkLayout.verticalGap : labelGap);
        child.children?.forEach((destination, index) => {
          const caseX = index === 0 ? x : right + (index - 1) * (spacing.side + branchGap);
          const placed = place(
            destination,
            p.column,
            caseX,
            caseY,
            index === 0 ? main : spacing.side,
            p,
          );
          bottom = Math.max(bottom, caseY + placed.height);
        });
      }
      p.height = bottom - p.y + inset;
      top =
        bottom +
        (vertical && !forkCases
          ? ForkLayout.verticalGap
          : branch || child.node.kind === 'Loop'
            ? labelGap
            : stepGap);
    }
  }
  const stacked =
    narrow && data.columns.every((roots) => roots.every((item) => !open.has(item.node.id)));
  const widths = data.columns.map((roots, i) =>
    Math.max(
      roots.some((r) => open.has(r.node.id)) ? (i === 1 ? 392 : 316) : 224,
      ...roots.map((root) => OperationLayout.width(root, open, fork)),
    ),
  );
  const [left = 240, middle = 240] = widths;
  const center = left + (middle >= mainWidth + branchGap + branchWidth ? 128 : 164);
  const right = center + middle;
  const origins = [0, center, right + 220];
  const columns = data.columns.map((items, i) => {
    const start = visible.size;
    let height = 0;
    for (const item of items) {
      if (height) height += 88;
      height += place(item, i, origins[i] ?? 0, height, widths[i] ?? 240).height;
    }
    const cells = Array.from(visible.values()).slice(start);
    return { height, cells };
  });
  let height = Math.max(...columns.map((c) => c.height));
  if (stacked) {
    let y = 0;
    for (const p of visible.values()) {
      p.x = 0;
      p.y = y;
      y += p.height + 64;
    }
    height = y - 64;
  } else {
    for (const column of columns) {
      for (const p of column.cells) p.y += (height - column.height) / 2;
    }
  }
  // Keep the toggled header in graph coordinates even when a stacked
  // overview unfolds into columns. Connection lanes share the same origin.
  const pinned = anchor && visible.get(anchor.id);
  const dx = pinned && anchor ? anchor.x - pinned.x : 0;
  const dy = pinned && anchor ? anchor.y - pinned.y : 0;
  const anchors = new Map<string, MapAnchor>();
  for (const p of visible.values()) {
    p.x += dx;
    p.y += dy;
    const id = p.item.node.id;
    if (p.controls.expansion) anchors.set(id, { id, x: p.x, y: p.y });
  }
  const edges = connections(data.links, owners, left + dx, right + dx, center + dx, stacked);
  edges.push(...OperationLayout.connect(visible, owners, fork));
  const nodes = Array.from(visible.values(), (p): ArchitectureFlowNode => {
    const { item, parent, width, height } = p;
    const actions = p.controls;
    return {
      id: item.node.id,
      type: 'architecture',
      position: parent ? { x: p.x - parent.x, y: p.y - parent.y } : { x: p.x, y: p.y },
      ...(parent && { parentId: parent.item.node.id, extent: 'parent' }),
      width,
      height,
      measured: { width, height },
      handles: p.bounds,
      ariaRole: 'group',
      ariaLabel: item.label ?? item.node.label,
      focusable: false,
      selectable: false,
      data: { node: item.node, handles: p.handles, controls: actions, fillWidth: true },
    };
  });
  return {
    nodes,
    edges,
    visible,
    owners,
    anchors,
    width: stacked ? left + 108 : right + 220 + (widths[2] ?? 240),
    height,
  };
}
