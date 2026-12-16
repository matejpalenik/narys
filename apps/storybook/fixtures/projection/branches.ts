import type {
  BranchNavigationResult,
  ControlStructureResult,
  InlineBranchLink,
} from '@narys/projection/engine';
import type { ArchitectureMapData, MapItem } from '@narys/ui/components/architecture-map';
import {
  replaySources,
  type CallerCatalog,
  type InvestigationScene,
  type Recorded,
} from './callers';

type Result = Recorded<BranchNavigationResult> & {
  readonly routes: readonly (readonly InlineBranchLink[])[];
};
type Path = Result['paths'][number];
export type Structure = Recorded<ControlStructureResult>;
export type BranchCatalog = {
  structures: readonly Structure[];
  results: readonly Result[];
  sources: readonly (CallerCatalog['sources'][number] & { readonly caption?: string })[];
};

function pathLabel(path: Path) {
  const first = path.steps[0];
  switch (first?.transitionKind) {
    case 'case':
      return 'Case ' + first.caseExpression;
    case 'default':
      return 'Default';
    case 'case-unmatched':
      return 'No match';
    default: {
      const outcomes = path.steps.filter((s) => s.guardId).map((s) => s.transitionKind);
      if (outcomes.length > 2 && new Set(outcomes).size === 1)
        return 'All ' + outcomes.length + ' ' + outcomes[0];
      return outcomes.map((value) => (value === 'true' ? 'True' : 'False')).join(' → ');
    }
  }
}

// BranchNavigation stops at the next choice. Earlier guards of this
// decision describe short-circuit evaluation. Only the final one decides
// Yes or No. Each switch dispatch has its own identity, even after a join.
function groupOutcomes(paths: readonly Path[], selection: boolean) {
  const groups = new Map<string, { label: string; indices: number[] }>();
  const incomplete: number[] = [];
  for (const [index, path] of paths.entries()) {
    const first = path.steps[0];
    if (
      selection &&
      first &&
      ['case', 'default', 'case-unmatched'].includes(first.transitionKind)
    ) {
      groups.set(first.id, { label: pathLabel(path), indices: [index] });
      continue;
    }
    const guard = path.steps.findLast((s) => s.guardId);
    const kind = guard?.transitionKind;
    if (selection || path.stop === 'gap' || (kind !== 'true' && kind !== 'false')) {
      incomplete.push(index);
      continue;
    }
    const group = groups.get(kind) ?? { label: kind === 'true' ? 'Yes' : 'No', indices: [] };
    group.indices.push(index);
    groups.set(kind, group);
  }
  const outcomes = [...groups.values()];
  const count = outcomes.length;
  const summary = count ? count + (count === 1 ? ' outcome' : ' outcomes') : 'Flow unavailable';
  return { outcomes, incomplete, summary };
}
function compact(value: string) {
  const text = value.replace(/\s+/gu, ' ').trim();
  return text.length > 26 ? text.slice(0, 25) + '…' : text;
}

function view(result: Result, records: ReadonlyMap<string, BranchCatalog['sources'][number]>) {
  function source(id: string) {
    const row = records.get(id);
    const target = row?.binding.target;
    if (
      !row ||
      row.response.data.status !== 'verified' ||
      !target ||
      target.request.snapshotId !== result.snapshotId ||
      row.response.snapshotId !== result.snapshotId ||
      row.response.scopeId !== target.scopeId ||
      row.response.sceneId !== target.request.sceneId ||
      row.response.selection.kind !== 'node' ||
      row.response.selection.id !== target.node.id ||
      target.node.primaryId !== id ||
      row.response.citation.kind !== 'record' ||
      row.response.citation.recordId !== id ||
      JSON.stringify(row.response.context) !== JSON.stringify(result.context) ||
      JSON.stringify(target.context) !== JSON.stringify(result.context) ||
      target.request.citation.kind !== 'record' ||
      target.request.citation.recordId !== id ||
      target.request.evidenceId !== row.response.data.location.id ||
      target.resultId !== row.response.resultId
    )
      throw Error('Missing branch source for this selection.');
    const node = target.node;
    const label =
      row.caption ??
      (node.labelBasis === 'registered-kind'
        ? row.response.data.excerpt.split('\n')[0]?.trim() || node.label
        : node.label);
    return { binding: row.binding, node, label, evidence: row.response.data };
  }
  const root = source(result.targetId);
  const references = (result.references ?? []).map((ref) => ({
    ...ref,
    writes: (ref.changes?.writes ?? []).map((write) => {
      const at = source(write.recordId);
      const data = records.get(write.recordId)?.response.data;
      if (
        at.node.recordKind !== 'Assignment' ||
        at.binding.target.request.evidenceId !== write.evidenceId ||
        at.binding.startLine !== write.line ||
        at.binding.path !== root.binding.path ||
        data?.status !== 'verified' ||
        !write.entryTransitionIds.length ||
        write.toUse[0]?.sourceId !== write.recordId ||
        write.toUse[0]?.transitionKind !== 'normal' ||
        write.toUse.at(-1)?.recordId !== result.targetId ||
        write.toUse.some(
          (s, i) => !s.evidenceIds.length || (i > 0 && s.sourceId !== write.toUse[i - 1]?.targetId),
        )
      )
        throw Error('Incompatible value change evidence.');
      const exit = write.loopExit;
      const loop = exit && source(exit.recordId);
      if (
        loop &&
        (loop.node.recordKind !== 'CollectionIteration' ||
          loop.binding.path !== root.binding.path ||
          loop.binding.target.request.evidenceId !== exit.evidenceId ||
          !write.toUse.some(
            (s, i) =>
              s.transitionKind === 'iteration-exhausted' &&
              write.toUse[i - 1]?.recordId === exit.recordId,
          ))
      )
        throw Error('Incompatible loop exit evidence.');
      return { ...write, expression: data.excerpt, source: { ...at, label: data.excerpt }, loop };
    }),
    steps: ref.steps.map((step) => {
      const at = source(step.sourceId);
      const input = step.kind === 'parameter';
      if (
        at.binding.target.request.evidenceId !== step.sourceEvidenceId ||
        at.binding.path !== root.binding.path ||
        (input
          ? step.sourceId !== result.ownerId || at.node.recordKind !== 'Callable'
          : step.recordId !== step.sourceId ||
            step.evidenceId !== step.sourceEvidenceId ||
            at.binding.startLine !== step.line ||
            at.node.recordKind !==
              (step.kind === 'iteration' ? 'CollectionIteration' : 'Assignment'))
      )
        throw Error('Incompatible value origin evidence.');
      const { expression, ...origin } = step;
      const data = records.get(step.sourceId)?.response.data;
      let detail =
        step.kind === 'declaration' && data?.status === 'verified' ? data.excerpt : undefined;
      if (expression && data?.status === 'verified') {
        const bytes = new TextEncoder().encode(data.excerpt);
        const { startByte, endByteExclusive } = expression;
        if (startByte < 0 || endByteExclusive > bytes.length || startByte >= endByteExclusive)
          throw Error('Value expression is outside its source.');
        detail = new TextDecoder('utf-8', { fatal: true }).decode(
          bytes.subarray(startByte, endByteExclusive),
        );
      }
      return {
        ...origin,
        expression: detail,
        source: { ...at, label: input ? result.ownerName : step.name },
      };
    }),
  }));
  // A bare identifier may have no Evaluation. Quote only a complete, single-line
  // switch header from the selected, verified source. Never guess from operands.
  const sourceData = records.get(result.targetId)?.response.data;
  const header =
    root.node.recordKind === 'MultiWaySelection' && sourceData?.status === 'verified'
      ? /^\s*(switch\s*\((.*)\))\s*\{\s*$/u.exec(sourceData.excerpt.split('\n')[0] ?? '')
      : null;
  const condition = header?.[1] ?? result.expression;
  const caption = records.get(result.targetId)?.caption;
  const title = caption ?? condition ?? root.label;
  const canvasLabel = caption ?? compact(title);
  const item: MapItem = {
    node: root.node,
    label: canvasLabel,
    detail: 'L' + root.binding.startLine,
  };
  const targets = new Map<string, MapItem>();
  const links: ArchitectureMapData['links'][number][] = [];
  const selection = root.node.recordKind === 'MultiWaySelection';
  const grouped = groupOutcomes(result.paths, selection);
  const paths = result.paths.map((path, index) => {
    const { steps } = path;
    if (
      !steps.length ||
      !result.entryTransitionIds.length ||
      !result.routes[index] ||
      result.routes[index].some(
        (link, i) =>
          !link.witnesses.length ||
          link.source !== (i === 0 ? result.targetId : result.routes[index][i - 1].target) ||
          link.witnesses.some((id) => !steps.some((step) => step.id === id)),
      ) ||
      steps.some(
        (s, i) => !s.evidenceIds.length || (i > 0 && steps[i - 1]?.targetId !== s.sourceId),
      )
    )
      throw Error('Missing branch transition evidence.');
    const label = pathLabel(path);
    const guards = steps.filter((step) => step.guardId);
    const trace = steps.flatMap((step, i) => {
      if (step.recordKind === 'Sequence' || step.recordId === result.targetId) return [];
      const record = source(step.recordId);
      return [{ ...record, step, index: i, fallthrough: step.fallthrough }];
    });
    const destination = trace.find((t) => t.step.targetId === path.destinationId);
    if (path.destinationId && !destination) throw Error('Missing witnessed branch destination.');
    const exceptions = path.exceptions.map((edge) => {
      // Match the exact operation, including multiple evaluations on the same line.
      const start = trace.find((t) => t.step.targetId === edge.sourceId);
      if (!start || !edge.evidenceIds.length) throw Error('Missing exception source on this path.');
      const to = edge.recordKind === 'Sequence' ? undefined : source(edge.recordId);
      return {
        id: edge.id,
        targetId: edge.targetId,
        start,
        to,
        kind:
          edge.pointKind === 'exception-exit' && !to
            ? ('exit' as const)
            : to?.node.recordKind === 'CatchClause'
              ? ('catch' as const)
              : edge.transitionKind === 'finally-enter'
                ? ('finally' as const)
                : ('other' as const),
      };
    });
    const caption =
      steps[0]?.caseExpression ??
      grouped.outcomes.find((o) => o.indices.includes(index))?.label ??
      label;
    const edgeLabel = caption.length > 14 ? 'Path ' + (index + 1) : caption;
    if (destination) {
      const { node, binding } = destination;
      targets.set(node.id, {
        node,
        label: records.get(node.primaryId)?.caption ?? compact(destination.label),
        detail: 'L' + binding.startLine,
      });
      links.push({
        source: item.node.id,
        target: node.id,
        label: edgeLabel,
        pattern: 'dashed',
        witnesses: steps.slice(0, destination.index + 1).map((s) => s.id),
      });
    }
    return { guards, trace, exceptions, destination };
  });
  const scene: InvestigationScene = {
    title: 'Branches · ' + result.ownerName,
    branchId: result.targetId,
    open: [],
    hint: paths.length
      ? 'Select an arrow or a destination to inspect its source.'
      : 'Inspect the selected source and its coverage.',
    data: {
      columns: [[item], [...targets.values()], []],
      links: links.map((link) => {
        const count = links.filter((l) => l.target === link.target).length;
        return { ...link, summary: count + ' paths' };
      }),
    },
  };
  return {
    scene,
    paths,
    root,
    references,
    title,
    canvasLabel,
    result,
    condition,
    subject: header?.[2],
    ...grouped,
  };
}

export type BranchView = ReturnType<typeof view>;
export function branchViews(catalog: BranchCatalog) {
  const records = new Map(catalog.sources.map((row) => [row.binding.target.node.primaryId, row]));
  const structures = new Map(catalog.structures.map((s) => [s.targetId, s]));
  const pin = catalog.results[0];
  if (
    !pin ||
    structures.size !== catalog.structures.length ||
    records.size !== catalog.sources.length
  )
    throw Error('Ambiguous control structure.');
  for (const structure of structures.values()) {
    const { snapshotId, context, targetId, controls } = structure;
    if (snapshotId !== pin.snapshotId || JSON.stringify(context) !== JSON.stringify(pin.context))
      throw Error('Incompatible control structure scope.');
    const ids = new Set(controls.map((c) => c.id));
    if (ids.size !== controls.length) throw Error('Duplicate control.');
    for (const entry of [{ id: targetId, kind: 'Callable' } as const, ...controls]) {
      const row = records.get(entry.id);
      const target = row?.binding.target;
      if (
        !row ||
        !target ||
        row.response.data.status !== 'verified' ||
        target.request.snapshotId !== snapshotId ||
        JSON.stringify(target.context) !== JSON.stringify(context) ||
        target.node.recordKind !== entry.kind ||
        target.request.citation.kind !== 'record' ||
        target.request.citation.recordId !== entry.id ||
        target.request.evidenceId !== row.response.data.location.id ||
        target.resultId !== row.response.resultId ||
        ('placement' in entry &&
          (!entry.evidenceIds.includes(target.request.evidenceId) ||
            entry.placement.at(-1) !== entry.id ||
            JSON.stringify(entry.ancestors) !==
              JSON.stringify(entry.placement.slice(0, -1).filter((id) => ids.has(id)))))
      )
        throw Error('Missing control structure evidence.');
    }
  }
  const views = catalog.results
    .map((result) => view(result, records))
    .sort(
      (a, b) =>
        a.root.binding.path.localeCompare(b.root.binding.path) ||
        a.root.binding.startLine - b.root.binding.startLine ||
        a.title.localeCompare(b.title),
    );
  const initial = views.find((v) => v.root.node.recordKind === 'MultiWaySelection') ?? views[0];
  if (!initial || views.some((v) => v.result.snapshotId !== initial.result.snapshotId))
    throw Error('Missing single-snapshot branch catalog.');
  const entries = new Map(views.map((v) => [v.result.targetId, v]));
  if (
    entries.size !== views.length ||
    views.some(
      ({ result }) =>
        JSON.stringify(result.context) !== JSON.stringify(pin.context) ||
        !structures.get(result.ownerId)?.controls.some((c) => c.id === result.targetId),
    )
  )
    throw Error('Branch has no unique control in this scope.');
  const data = initial.scene.data;
  const bindings = new Map(catalog.sources.map(({ binding }) => [binding.target.node.id, binding]));
  return {
    entries,
    structures,
    records,
    initial: initial.scene,
    data,
    scenes: new Map<string, InvestigationScene>(),
    inspectionFor: (id: string) => bindings.get(id),
    replay: replaySources(records),
  };
}
