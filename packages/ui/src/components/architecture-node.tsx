'use client';

import type { Node, ProjectionKind } from '@narys/projection/model';
import { Toggle } from '@ui-sdk/react/toggle';
import {
  AppWindow,
  ArrowUpRight,
  Box,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Component,
  CornerDownRight,
  Database,
  FileBox,
  GitFork,
  Layers,
  Link2,
  ListOrdered,
  MousePointer2,
  Repeat,
  Route,
  ShieldAlert,
  Split,
  SquareFunction,
  SquareTerminal,
  type LucideIcon,
} from 'lucide-react';
import { ArchitectureNodeFrame } from '#components/architecture-node-frame';
import { Button } from '#components/button';
import { RevisionMarker, type NodeRevision } from '#components/revision-marker';
import { cn } from '#lib/utils';

type Classification = readonly [label: string, icon: LucideIcon];

const recordKinds: Partial<Record<Node['recordKind'], Classification>> = {
  Application: ['Application', AppWindow],
  Component: ['Component', Component],
  DataResource: ['Data resource', Database],
  SourceModule: ['Source module', FileBox],
  CallSite: ['Invocation', ArrowUpRight],
};

const kinds: Record<ProjectionKind, Classification> = {
  StructuralComponent: ['Structure', Box],
  Resource: ['Resource', Database],
  Operation: ['Operation', SquareTerminal],
  Callable: ['Callable', SquareFunction],
  Sequence: ['Sequence', ListOrdered],
  Loop: ['Loop', Repeat],
  Decision: ['Decision', GitFork],
  Selection: ['Selection', Split],
  BranchRegion: ['Branch', Route],
  ExceptionBoundary: ['Exception boundary', ShieldAlert],
  Action: ['Action', MousePointer2],
  ControlTransfer: ['Transfer', CornerDownRight],
  Summary: ['Summary', Layers],
  BoundaryReference: ['Scope reference', Link2],
  ControlPoint: ['Control point', CircleDot],
};

export function nodeClassification(node: Node): Classification {
  return node.identity === 'alias'
    ? kinds.BoundaryReference
    : (recordKinds[node.recordKind] ?? kinds[node.kind]);
}

export type NodeControls = {
  readonly label?: string;
  readonly detail?: string;
  readonly summary?: readonly {
    readonly label: string;
    readonly onPreview?: (trigger: HTMLElement) => void;
  }[];
  readonly switchLabel?: boolean;
  readonly expansion?: {
    readonly expanded: boolean;
    readonly onExpandedChange: (open: boolean) => void;
  };
  readonly inspectLabel?: string;
  readonly onInspect?: (trigger: HTMLElement) => void;
};

type ArchitectureNodeProps = {
  readonly node: Node;
  readonly ref?: React.Ref<HTMLDivElement>;
  readonly revision?: NodeRevision;
  readonly selected: boolean;
  readonly className?: string;
} & (
  | { readonly onSelectedChange?: (selected: boolean) => void; readonly controls?: never }
  | { readonly controls: NodeControls; readonly onSelectedChange?: never }
);

// The selection button covers the entire group. Keyboard focus follows the
// header even when its children extend beyond the visible canvas.
export function nodeFocusBounds(target: HTMLElement) {
  const heading = target.hasAttribute('data-node-select')
    ? target.parentElement?.querySelector<HTMLElement>('[data-node-kind]')
    : undefined;
  return (heading ?? target).getBoundingClientRect();
}

export function ArchitectureNode({
  node,
  ref,
  revision,
  selected,
  onSelectedChange,
  className,
  controls,
}: ArchitectureNodeProps) {
  const { expansion, onInspect, detail, label = node.label } = controls ?? {};
  const expandedLoop = expansion?.expanded && node.kind === 'Loop';
  const toggle = (expansion?.expanded ? 'Collapse ' : 'Expand ') + label;
  const inspect = controls?.inspectLabel ?? 'Inspect source for ' + label;
  const [kind, Icon] = nodeClassification(node);
  const showRevision =
    node.identity === 'primary' &&
    revision?.nodeId === node.id &&
    revision.recordId === node.primaryId;
  return (
    <ArchitectureNodeFrame
      ref={ref}
      nodeId={node.id}
      selected={selected}
      {...(onSelectedChange && {
        render: <Toggle pressed={selected} onPressedChange={onSelectedChange} />,
      })}
      className={cn(
        'w-72 min-w-48 gap-2 bg-card px-4 py-3 text-card-foreground',
        expansion && 'pe-12',
        expansion?.expanded && 'h-full bg-muted [&>[data-slot=selection-indicator]]:top-9',
        expandedLoop && 'before:border-action/25',
        className,
        showRevision && 'min-w-72',
      )}
    >
      {expandedLoop && (
        <span
          aria-hidden="true"
          data-slot="loop-body"
          className="pointer-events-none absolute inset-x-px top-18 bottom-px rounded-b-sm border-t border-action/15 bg-action/8"
        />
      )}
      {onInspect && (
        <Button
          variant="ghost"
          data-node-select=""
          aria-label={inspect}
          aria-pressed={selected}
          className="nodrag nokey pointer-events-auto absolute inset-0 size-full cursor-pointer rounded-sm border-0 p-0 transition-colors hover:bg-action/5 focus-visible:border-2 focus-visible:border-dashed focus-visible:border-card-foreground focus-visible:ring-0 active:translate-y-0 dark:hover:bg-action/10"
          onClick={(event) => onInspect(event.currentTarget)}
        />
      )}
      <span
        className={cn('flex w-full flex-col gap-2', expansion && 'h-12 shrink-0 justify-center')}
      >
        <span className="flex w-full shrink-0 items-center justify-between gap-1.5">
          <span
            data-node-kind=""
            className={cn(
              'flex items-center gap-2 text-xs font-medium',
              controls ? 'text-muted-foreground' : 'text-[color:var(--muted-foreground)]',
            )}
          >
            <Icon aria-hidden="true" className="size-5 shrink-0 text-foreground" />
            {controls?.switchLabel && node.recordKind === 'MultiWaySelection' ? 'Switch' : kind}
            {detail && <span className="font-mono">{detail}</span>}
          </span>
          {showRevision && <RevisionMarker revision={revision} />}
        </span>
        <span
          className="line-clamp-2 w-full shrink-0 font-heading text-sm font-semibold [overflow-wrap:anywhere]"
          dir="auto"
          title={label}
        >
          {label}
        </span>
      </span>
      {expansion && (
        <Button
          variant="ghost"
          size="icon-lg"
          data-node-disclosure=""
          aria-label={toggle}
          title={toggle}
          aria-expanded={expansion.expanded}
          className="nodrag nopan nokey pointer-events-auto absolute end-0.5 top-0.5 size-11 cursor-pointer rounded-sm text-action transition-colors hover:bg-transparent hover:text-action focus-visible:ring-action aria-expanded:bg-transparent aria-expanded:text-action dark:hover:bg-transparent"
          onClick={(event) => {
            event.stopPropagation();
            expansion.onExpandedChange(!expansion.expanded);
          }}
        >
          <span className="pointer-events-none grid size-6 place-items-center rounded-sm group-hover/button:bg-action/10">
            {expansion.expanded ? (
              <ChevronDown className="size-4" aria-hidden="true" />
            ) : (
              <ChevronRight className="size-4 rtl:rotate-180" aria-hidden="true" />
            )}
          </span>
        </Button>
      )}
      {!!controls?.summary?.length && !expansion?.expanded && (
        <span
          data-slot="control-summary"
          className="pointer-events-none relative flex h-6 w-full min-w-0 items-center gap-2 text-xs text-muted-foreground"
        >
          <GitFork className="size-3.5 shrink-0" aria-hidden="true" />
          {controls.summary.map(({ label: text, onPreview }, index) => (
            <span
              key={index}
              className={cn(
                'min-w-0 truncate',
                index > 0 && 'border-s border-border ps-2 text-action',
              )}
            >
              {onPreview ? (
                <Button
                  variant="link"
                  className="nodrag nopan nokey pointer-events-auto h-6 max-w-full justify-start gap-0 rounded-sm px-0 text-xs font-normal text-inherit ring-inset hover:text-action"
                  aria-label={'Preview ' + text + ' for ' + label}
                  title={text}
                  onClick={(event) => onPreview(event.currentTarget)}
                >
                  <span className="truncate">{text}</span>
                </Button>
              ) : (
                <span title={text}>{text}</span>
              )}
            </span>
          ))}
        </span>
      )}
    </ArchitectureNodeFrame>
  );
}
