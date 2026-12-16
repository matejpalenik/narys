import { Button } from '@narys/ui/components/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@narys/ui/components/select';
import { cn } from '@narys/ui/lib/utils';
import type { Lineage, Preview, Summary } from '../../fixtures/projection/control-summaries';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Braces,
  ChevronRight,
  CodeXml,
  GitFork,
  X,
  Repeat,
  ListOrdered,
  ListTree,
  SquareTerminal,
  SquareFunction,
  Split,
  Info,
} from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { type BranchView, type branchViews } from '../../fixtures/projection/branches';
import type { InlineChoice } from '../../fixtures/projection/inline-branches';
import { location } from '../../fixtures/projection/workflow-access';
import type { InvestigationScene } from '../../fixtures/projection/callers';
import { InspectorHeader, InspectorSection, InspectorSource } from './inspector-section';

type Catalog = ReturnType<typeof branchViews>;
type Source = BranchView['root'];
type Reference = BranchView['references'][number];

export function BranchPicker({
  branch,
  catalog,
  select,
}: {
  branch: BranchView;
  catalog: Catalog;
  select: (scene: InvestigationScene) => void;
}) {
  return (
    <Select
      value={branch.result.targetId}
      onValueChange={(id) => {
        const next = id && catalog.entries.get(id);
        if (next) select(next.scene);
      }}
    >
      <SelectTrigger aria-label="Decision or switch" className="max-w-64 text-sm">
        <SelectValue>
          {location(branch.root.binding)} ·{' '}
          {branch.root.node.recordKind === 'Decision' ? 'Decision' : 'Switch'}
        </SelectValue>
      </SelectTrigger>
      <SelectContent className="max-w-[min(94vw,30rem)]">
        {[...catalog.entries.values()].map(({ result, title, root }) => (
          <SelectItem key={result.targetId} value={result.targetId}>
            <span className="truncate">
              {result.ownerName} · {location(root.binding)} · {title}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function StructurePicker({
  summary,
  title,
  dismiss,
  select,
}: {
  summary: Summary;
  title: string;
  dismiss: () => void;
  select: (preview: Preview) => void;
}) {
  return (
    <>
      <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
        {summary.label}
        <Button variant="ghost" size="icon-sm" aria-label="Close preview" onClick={dismiss}>
          <X aria-hidden="true" />
        </Button>
      </div>
      <h2 className="font-heading text-xl font-semibold [overflow-wrap:anywhere]">{title}</h2>
      <section aria-label="Control structure" className="flex min-w-0 flex-col divide-y border-y">
        {summary.choices.map((preview, i) => {
          const { branch, placement } = preview;
          const loop = preview.lineage.rows.findLast((row) => row.kind === 'loop');
          return (
            <Button
              key={branch.result.targetId}
              data-inspector-focus={i === 0 ? '' : undefined}
              variant="ghost"
              className="h-auto justify-between gap-3 px-0 py-3 text-start"
              onClick={() => select(preview)}
            >
              <span className="flex min-w-0 flex-col gap-1">
                <span className="text-xs text-muted-foreground">
                  {branch.root.node.recordKind === 'Decision' ? 'Decision' : 'Switch'}
                  {loop && <span className="block truncate">{loop.label}</span>}
                </span>
                <span className="text-sm whitespace-normal [overflow-wrap:anywhere]">
                  {placement?.item.label ?? branch.title}
                </span>
              </span>
              <span className="ms-auto font-mono">{location(branch.root.binding)}</span>
              <ChevronRight aria-hidden="true" />
            </Button>
          );
        })}
      </section>
    </>
  );
}

export function CheckList({
  checks,
  selectedId,
  expanded,
  returnTo,
  toggle,
  select,
}: {
  checks: readonly Preview[];
  selectedId: string;
  expanded: boolean;
  returnTo?: string;
  toggle: () => void;
  select: (preview: Preview) => void;
}) {
  const label = checks.every((c) => c.lineage.rows.at(-1)?.kind === 'check')
    ? 'Expression checks'
    : 'Other branches in code';
  const steps = checks.map((c) => c.lineage.rows.findLast((row) => row.kind === 'step'));
  return (
    <InspectorSection title={label} icon={CodeXml} open={expanded} onOpenChange={toggle}>
      <section aria-label={label} className="flex flex-col divide-y">
        {checks.map((preview, i) => {
          const step = steps[i];
          return (
            <div key={preview.branch.result.targetId}>
              {step && step.nodeId !== selectedId && step !== steps[i - 1] && (
                <h3 className="pt-3 text-sm font-semibold [overflow-wrap:anywhere]">
                  {step.label}
                </h3>
              )}
              <Button
                data-inspector-focus={preview.branch.result.targetId === returnTo ? '' : undefined}
                variant="ghost"
                className="h-auto w-full justify-between gap-2 px-0 py-2 text-start hover:text-action"
                onClick={() => select(preview)}
              >
                <span className="flex min-w-0 flex-col gap-1">
                  <code className="text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">
                    {preview.branch.title}
                  </code>
                  <span className="text-xs text-muted-foreground">
                    {location(preview.branch.root.binding)}
                  </span>
                </span>
                <ChevronRight aria-hidden="true" />
              </Button>
            </div>
          );
        })}
      </section>
    </InspectorSection>
  );
}

const icons = {
  operation: SquareTerminal,
  call: ArrowUpRight,
  callable: SquareFunction,
  loop: Repeat,
  decision: GitFork,
  step: ListOrdered,
  check: CodeXml,
  switch: Split,
};

export function Ancestry({
  lineage,
  initiallyExpanded,
  navigate,
}: {
  lineage: Lineage;
  initiallyExpanded?: boolean;
  navigate?: (id: string) => void;
}) {
  const target = lineage.rows.at(-1);
  return (
    <InspectorSection
      title="Workflow lineage"
      icon={ListTree}
      defaultOpen={!!initiallyExpanded || !navigate}
    >
      <ol aria-label="Lineage" className="flex flex-col gap-0.5">
        {lineage.rows.map((row, i) => {
          const Icon = icons[row.kind];
          const nodeId = row.nodeId;
          const text = (
            <>
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span className="[overflow-wrap:anywhere]">{row.label}</span>
            </>
          );
          return (
            <li
              key={i}
              style={{ paddingInlineStart: Math.min(i, 5) * 14 }}
              className="relative flex min-w-0 items-center text-sm"
            >
              {i > 0 && (
                <span
                  aria-hidden="true"
                  className="relative -top-2 me-1 h-4 w-3 shrink-0 border-s border-b border-control"
                />
              )}
              {nodeId && row !== target && navigate ? (
                <Button
                  variant="ghost"
                  className="h-auto min-h-7 min-w-0 shrink justify-start gap-2 px-1 text-start text-sm font-normal whitespace-normal hover:text-action"
                  onClick={() => navigate(nodeId)}
                >
                  {text}
                </Button>
              ) : (
                <span
                  className={cn(
                    'flex min-h-7 min-w-0 items-center gap-2 px-1',
                    row === target && 'font-semibold text-action',
                  )}
                  aria-current={row === target ? 'location' : undefined}
                >
                  {text}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </InspectorSection>
  );
}

const roles = {
  parameter: 'Parameter',
  iteration: 'Loop variable',
  declaration: 'Declaration',
  initializer: 'Initializer',
  increment: 'Increment',
  compound: 'Update',
  decrement: 'Decrement',
  assignment: 'Reassignment',
};

function ValueOrigin({
  reference,
  revealChanges,
  root,
  inspect,
  source,
}: {
  reference: Reference;
  revealChanges?: () => void;
  root: Source;
  inspect: (source: Source) => void;
  source?: Source | null;
}) {
  const origin = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    // Keep the selector in view when the inspector is a short bottom sheet.
    origin.current?.querySelector('li')?.scrollIntoView({ block: 'nearest' });
  }, [reference]);
  const steps = reference.steps.map((step) => ({
    ...step,
    name: step.kind === 'declaration' && step.expression ? step.expression : step.name,
    role: step.kind === 'declaration' && reference.changes ? 'Initial value' : roles[step.kind],
    location: step.source.binding.path.split('/').at(-1) + ':' + step.line,
    detail:
      step.kind === 'declaration'
        ? undefined
        : step.kind === 'iteration'
          ? 'of ' + step.expression
          : step.expression,
  }));
  const { changes, writes } = reference;
  const single = writes.length === 1 ? writes[0] : undefined;
  const rows = [
    ...steps,
    ...writes.map((write) => ({
      name: write.expression,
      role: roles[write.kind],
      location: location(write.source.binding),
      source: write.source,
      detail: undefined,
    })),
    ...(single?.loop && single.loopExit
      ? [
          {
            name: single.loopExit.expression,
            role: 'Loop exit',
            location: location(single.loop.binding),
            source: single.loop,
            detail: undefined,
          },
        ]
      : []),
    {
      name: changes?.readExpression ?? reference.name,
      role: root.node.recordKind === 'Decision' ? 'Condition' : 'Switch expression',
      location: location(root.binding),
      source: root,
      detail: undefined,
    },
  ];
  return (
    <section ref={origin} aria-label="Value origin" className="mt-2 flex min-w-0 flex-col gap-1">
      <ol className="flex min-w-0 flex-col ps-1">
        {rows.map((row) => (
          <li
            key={row.source.node.primaryId}
            className={cn(
              'relative min-w-0 scroll-mt-20 ps-3',
              writes.length <= 1 &&
                'before:absolute before:start-1 before:inset-y-0 before:border-s before:border-control/50 first:before:top-3.5 last:before:bottom-auto last:before:h-3.5',
            )}
          >
            <span
              aria-hidden="true"
              className="absolute start-px top-[11px] size-[7px] rounded-full border border-control bg-card"
            />
            <Button
              className="h-auto min-h-10 w-full scroll-my-2 flex-col items-stretch gap-0.5 rounded-sm border-0 px-2 py-1 text-start font-normal whitespace-normal hover:text-action aria-pressed:bg-action/10 aria-pressed:text-action"
              variant="ghost"
              data-origin-step=""
              data-change={writes.some((w) => w.source === row.source) ? '' : undefined}
              aria-pressed={source === row.source}
              onClick={() => inspect(row.source)}
            >
              <span className="sr-only">Inspect </span>
              <span className="grid min-w-0 grid-cols-[minmax(0,1fr)_fit-content(42%)] items-baseline gap-x-2 [overflow-wrap:anywhere]">
                <code dir="ltr" className="text-[0.8125rem] leading-[1.125rem] font-medium">
                  {row.name}
                </code>
                <span className="col-start-1 row-start-2 text-xs text-muted-foreground">
                  {row.role}
                </span>
                <span className="col-start-2 row-start-1 text-end font-mono text-xs text-muted-foreground">
                  {row.location}
                </span>
              </span>
              {row.detail && (
                <span className="line-clamp-2 font-mono text-xs whitespace-normal text-muted-foreground [overflow-wrap:anywhere]">
                  {row.detail}
                </span>
              )}
            </Button>
          </li>
        ))}
      </ol>
      {reference.partial && (
        <p className="text-xs text-muted-foreground">Earlier source evidence is unavailable.</p>
      )}
      {changes && writes.length > 0 && (
        <p className="text-xs text-muted-foreground empty:hidden">
          {single?.loopExit?.repeats && 'This update can repeat. '}
          {writes.length > 1 && 'These changes can occur on different paths. '}
          {changes.continued ? (
            <>
              A path through <code>continue</code> can preserve the initial value.
            </>
          ) : (
            changes.unchanged && 'The test can also use the initial value.'
          )}
        </p>
      )}
      {revealChanges && (
        <Button
          size="sm"
          variant="link"
          className="self-start px-0"
          onClick={() => {
            origin.current
              ?.querySelector<HTMLButtonElement>('[data-change]')
              ?.focus({ preventScroll: true });
            revealChanges();
          }}
        >
          {writes.length === 1 ? 'Show change on canvas' : 'Show changes on canvas'}
          <ArrowUpRight aria-hidden="true" />
        </Button>
      )}
      {!changes && reference.steps.some((step) => step.kind === 'declaration') && (
        <p className="text-xs text-muted-foreground">
          Later assignments may change this value. Only its declaration is shown.
        </p>
      )}
      {reference.field && (
        <p className="text-xs text-muted-foreground">
          This traces the local binding. The last write to the field is unknown.
        </p>
      )}
    </section>
  );
}

export function BranchPanel({
  reference,
  revealChanges,
  selectReference,
  lineage,
  reveal,
  navigate,
  backToList,
  choice,
  hiddenDestinations,
  dismiss,
  branch,
  catalog,
  destination,
  source,
  stepSource,
  inspect,
}: {
  reference?: Reference;
  revealChanges?: () => void;
  selectReference: (ref?: Reference) => void;
  lineage?: Lineage;
  reveal?: () => void;
  navigate?: (id: string) => void;
  backToList?: () => void;
  choice?: InlineChoice;
  hiddenDestinations?: boolean;
  dismiss?: () => void;
  branch: BranchView;
  catalog: Catalog;
  destination?: Source;
  source?: Source | null;
  stepSource?: { binding: Source['binding']; replay: Catalog['replay'] };
  inspect: (source: Source | null) => void;
}) {
  const { result, paths, root } = branch;
  const title = choice?.item.label ?? branch.canvasLabel;
  const selected = source ?? destination ?? root;
  const binding = stepSource?.binding ?? selected.binding;
  const kind =
    lineage?.rows.at(-1)?.kind === 'check'
      ? 'Check'
      : root.node.recordKind === 'Decision'
        ? 'Decision'
        : 'Switch';
  const Icon = kind === 'Switch' ? Split : kind === 'Check' ? CodeXml : GitFork;
  const sourceData = catalog.records.get(selected.node.primaryId)?.response.data;
  const range = sourceData?.status === 'verified' ? sourceData.location : undefined;
  const ref = useRef<HTMLDivElement>(null);
  const evidence = useRef<HTMLDivElement>(null);
  function closeOrigin() {
    ref.current?.querySelector<HTMLButtonElement>('[data-reference][aria-expanded=true]')?.focus();
    selectReference();
  }
  function closeSource() {
    inspect(null);
    const selectedStep = ref.current?.querySelector<HTMLButtonElement>(
      '[data-origin-step][aria-pressed=true]',
    );
    const trigger = selectedStep ?? evidence.current?.querySelector('button');
    // The excerpt can scroll an already focused trace row out of view.
    trigger?.focus({ preventScroll: true });
    trigger?.scrollIntoView({ block: 'nearest' });
  }
  useLayoutEffect(() => {
    const section = evidence.current;
    if (!source || !section) return;
    // The verified excerpt arrives after the disclosure mounts. Keep it
    // inside the inspector without scrolling or zooming the canvas.
    const observer = new ResizeObserver(() => section.scrollIntoView({ block: 'nearest' }));
    observer.observe(section);
    return () => observer.disconnect();
  }, [source]);
  const lines =
    range &&
    (range.startLine === range.endLine
      ? 'Line ' + range.startLine
      : 'Lines ' + range.startLine + '–' + range.endLine);
  const conditionLabel = kind === 'Switch' ? 'Switch expression' : 'Condition';
  const expression = branch.condition !== title ? (branch.subject ?? branch.condition) : undefined;
  return (
    <div
      ref={ref}
      className="flex min-w-0 flex-col"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || (!reference && !source)) return;
        event.stopPropagation();
        if (source) closeSource();
        else closeOrigin();
      }}
    >
      {backToList && (
        <Button className="h-6 self-start px-0" variant="link" onClick={backToList}>
          <ArrowLeft aria-hidden="true" />
          {navigate ? 'Back to summary' : 'Back to checks'}
        </Button>
      )}
      <InspectorHeader
        icon={Icon}
        kind={kind === 'Check' ? 'Expression check' : kind}
        title={title}
        binding={root.binding}
        inspect={() => inspect(root)}
        close={dismiss}
      />
      {reveal && (
        <Button className="mb-3 self-start" data-reveal="" data-inspector-focus="" onClick={reveal}>
          Reveal on canvas <ArrowRight aria-hidden="true" />
        </Button>
      )}
      {expression && (
        <section aria-label={conditionLabel} className="mb-3 flex min-w-0 flex-col gap-1">
          <h3 className="text-xs font-medium text-muted-foreground">{conditionLabel}</h3>
          <code
            dir="ltr"
            className="rounded-sm bg-muted px-2.5 py-2 text-[0.8125rem] leading-5 whitespace-pre-wrap [overflow-wrap:anywhere]"
          >
            {expression}
          </code>
        </section>
      )}
      {!paths.length ? (
        <p className="mb-3 text-sm">No paths established for this selection.</p>
      ) : hiddenDestinations ? (
        <p className="mb-3 text-sm text-muted-foreground">
          Expand the {kind.toLowerCase()} to see its steps on the canvas.
        </p>
      ) : null}
      {branch.references.length > 0 && (
        <InspectorSection
          title="Values"
          icon={Braces}
          count={branch.references.length}
          primary={!reveal}
          defaultOpen={!!reference}
          onOpenChange={(open) => {
            if (!open && reference) selectReference();
          }}
        >
          <ul aria-label="References" className="flex min-w-0 flex-wrap gap-1.5">
            {branch.references.map((value) => (
              <li key={value.name} className="min-w-0 [overflow-wrap:anywhere]">
                {value.steps.length ? (
                  <Button
                    data-reference=""
                    variant="ghost"
                    aria-expanded={reference === value}
                    aria-label={'Show origin of ' + value.name}
                    className="h-auto min-h-6 max-w-full rounded-sm bg-action/5 px-2 py-0.5 text-action hover:bg-action/10 hover:text-action aria-expanded:border-action aria-expanded:bg-action/10 aria-expanded:text-action"
                    onClick={() => selectReference(reference === value ? undefined : value)}
                  >
                    <code className="whitespace-normal [overflow-wrap:anywhere]">{value.name}</code>
                  </Button>
                ) : (
                  <code
                    className="inline-block rounded-sm bg-muted px-2 py-1 text-xs"
                    title="Local origin unavailable"
                  >
                    {value.name}
                  </code>
                )}
              </li>
            ))}
          </ul>
          {reference && (
            <ValueOrigin
              reference={reference}
              revealChanges={revealChanges}
              root={root}
              inspect={inspect}
              source={source}
            />
          )}
        </InspectorSection>
      )}
      {lineage && <Ancestry lineage={lineage} initiallyExpanded={!!reveal} navigate={navigate} />}
      {lineage && !navigate && kind !== 'Check' && (
        <p className="text-sm text-muted-foreground">
          This {kind.toLowerCase()} has no separate node on this map.
        </p>
      )}
      <div ref={evidence}>
        <InspectorSource
          binding={binding}
          caption={
            selected === root
              ? undefined
              : (choice?.members.get(selected.node.primaryId)?.item.label ?? selected.label)
          }
          lines={lines}
          primary={!branch.references.length && !reveal}
          open={!!source}
          onOpenChange={(open) => inspect(open ? selected : null)}
          readSource={stepSource?.replay ?? catalog.replay}
        />
      </div>
      {result.incomplete && (
        <div className="flex items-start gap-2 border-t pt-2.5 text-xs leading-[1.125rem] text-muted-foreground">
          <Info aria-hidden="true" className="size-4 shrink-0" />
          <p>
            Partial coverage.{' '}
            {result.limitations.join(' ') || 'Some transitions could not be established.'}
          </p>
        </div>
      )}
    </div>
  );
}
