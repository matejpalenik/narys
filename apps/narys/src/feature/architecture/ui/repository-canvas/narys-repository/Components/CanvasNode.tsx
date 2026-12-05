import { Popover, PopoverTrigger } from '../Primitives/Popover';
import { CanvasDirectionControls } from './CanvasDirectionControls';
import { useRepositoryIntl } from '../repository-intl';
import { memo, type KeyboardEvent, type ReactNode } from 'react';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Braces,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CornerDownLeft,
  Database,
  GitBranch,
  GripVertical,
  ListTree,
  Play,
  Repeat2,
  ScrollText,
  Table2,
  Timer,
  Workflow,
} from 'lucide-react';
import type { NodeProps } from '@xyflow/react';
import { Button } from '../Primitives/Button';
import { Toggle } from '../Primitives/Toggle';
import type { FlowCard } from './flow-types';
import { FlowHandles } from './FlowHandles';

const stateKinds = {
  entry: { label: 'Entry', icon: Play },
  action: { label: 'Action', icon: Braces },
  call: { label: 'Call', icon: ArrowUpRight },
  decision: { label: 'Choice', icon: GitBranch },
  database: { label: 'Database', icon: Database },
  migration: { label: 'Migration', icon: ScrollText },
  schema: { label: 'Schema', icon: ListTree },
  table: { label: 'Table', icon: Table2 },
  wait: { label: 'Wait', icon: Timer },
  return: { label: 'Return', icon: CornerDownLeft },
  throw: { label: 'Exception', icon: CircleAlert },
  continue: { label: 'Next phase', icon: ArrowRight },
  subflow: { label: 'Subflow', icon: Workflow },
  loop: { label: 'Loop', icon: Repeat2 },
} as const;

export function moveFlowCardWithKey(
  event: KeyboardEvent,
  onMove: NonNullable<FlowCard['data']['onMove']>,
) {
  const step = event.shiftKey ? 64 : 16;
  const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
  const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
  if (!dx && !dy) return;
  event.preventDefault();
  event.stopPropagation();
  onMove(dx, dy);
}

type CanvasNodeCardProps = Omit<FlowCard['data'], 'state'> & {
  readonly state: Pick<FlowCard['data']['state'], 'kind' | 'kindLabel' | 'title' | 'id'>;
  readonly glyph?: ReactNode;
  readonly handles?: ReactNode;
};

export const CanvasNode = memo(function CanvasNode({ data }: NodeProps<FlowCard>) {
  return <CanvasNodeCard {...data} />;
});

export function CanvasNodeCard({ glyph, handles, ...data }: CanvasNodeCardProps) {
  const { t, term } = useRepositoryIntl();
  const {
    state,
    selected,
    located,
    focused,
    onFocus,
    onSelect,
    children,
    drilldown,
    reference,
    onMove,
    dragFromCard,
  } = data;
  const { label, icon: Icon } = stateKinds[state.kind];
  const hasChildren = Boolean(children?.length);
  const toggle = drilldown?.expanded;
  const isGroupHeader = Boolean(dragFromCard && onMove && onFocus && toggle);
  const icon = glyph ?? (
    <Icon size={18} className={onMove ? 'size-[18px]' : undefined} aria-hidden="true" />
  );
  const badge = (
    <span className="posthog-flow-icon" aria-hidden="true">
      {icon}
    </span>
  );
  const kind = term(state.kindLabel ?? label);
  const cardLabel = kind + ' ' + state.title;
  const name = (
    <span className="posthog-flow-step-name">
      <small>{kind}</small> <strong>{state.title}</strong>
    </span>
  );
  const face = (
    <>
      {badge}
      {name}
    </>
  );
  const referenceLabel =
    reference &&
    [reference.condition && term(reference.condition), term(reference.label)]
      .filter(Boolean)
      .join(' ');
  const referenceHint =
    reference &&
    t(
      reference.expanded === undefined
        ? 'relationFollow'
        : reference.expanded
          ? 'relationCollapse'
          : 'relationExpand',
      { title: reference.label },
    );
  const inspectSource = (
    <Toggle
      variant="ghost"
      className="posthog-flow-source nodrag nopan"
      pressed={selected}
      data-flow-step={state.id}
      data-posthog-focus={`flow-${state.id}`}
      title={t('nodeInspectSource')}
      aria-label={t('nodeInspect', { title: state.title })}
      onPressedChange={onSelect}
    >
      {onMove ? icon : <Braces size={16} aria-hidden="true" />}
    </Toggle>
  );
  const focusButton = onFocus && (
    <Toggle
      variant="ghost"
      className={dragFromCard ? 'posthog-flow-focus nopan' : 'posthog-flow-focus nodrag nopan'}
      title={isGroupHeader ? t('nodeGroupDragTitle', { title: state.title }) : state.title}
      aria-label={t('nodeFocus', { title: reference && !drilldown ? state.title : cardLabel })}
      pressed={focused}
      onPressedChange={onFocus}
      aria-description={
        dragFromCard && onMove ? t(isGroupHeader ? 'nodeGroupMoveHelp' : 'nodeMoveHelp') : undefined
      }
      onKeyDown={dragFromCard && onMove ? (event) => moveFlowCardWithKey(event, onMove) : undefined}
    >
      {reference && !drilldown ? (
        <strong className="posthog-flow-inline-title">{state.title}</strong>
      ) : onMove ? (
        name
      ) : (
        face
      )}
      {isGroupHeader && (
        <GripVertical className="posthog-flow-group-grip" size={16} aria-hidden="true" />
      )}
    </Toggle>
  );
  const drilldownLabel =
    drilldown &&
    (toggle === undefined
      ? (drilldown.action ?? t('nodeOpen', { title: drilldown.label }))
      : t(toggle ? 'nodeCollapse' : 'nodeExpand', { title: drilldown.label }));
  const grip = onMove && !dragFromCard && (
    <span className="posthog-flow-grip">
      <Popover>
        <PopoverTrigger
          variant="ghost"
          size="icon-sm"
          className="posthog-flow-drag-handle nopan"
          type="button"
          aria-label={t('nodeMove', { title: state.title })}
          aria-description={t('nodeMoveHelp')}
          title={t('nodeMoveTitle')}
          onKeyDown={(event) => moveFlowCardWithKey(event, onMove)}
        >
          <GripVertical size={14} aria-hidden="true" />
        </PopoverTrigger>
        <CanvasDirectionControls
          mode="move"
          title={t('nodeMove', { title: state.title })}
          announcement={t('nodeMoved', { title: state.title })}
          onStep={(x, y) => onMove(x * 16, y * 16)}
        />
      </Popover>
    </span>
  );
  const expandButton = drilldown && (
    <Button
      variant="ghost"
      type="button"
      size={onFocus ? 'icon-sm' : undefined}
      className={
        onFocus ? 'posthog-flow-expand-handle nodrag nopan' : 'posthog-flow-open nodrag nopan'
      }
      data-flow-open={`${state.id}:${drilldown.id}`}
      aria-expanded={toggle}
      aria-label={onFocus ? drilldownLabel : [cardLabel, drilldownLabel].join(' ')}
      title={onFocus ? drilldownLabel : state.title}
      onClick={drilldown.onOpen}
    >
      {!onFocus && (onMove ? name : face)}
      {toggle === true ? (
        <ChevronDown size={16} aria-hidden="true" />
      ) : toggle === false ? (
        <ChevronRight size={16} aria-hidden="true" />
      ) : drilldown.action ? (
        <ArrowRight size={16} aria-hidden="true" />
      ) : (
        <ArrowDownRight size={16} aria-hidden="true" />
      )}
    </Button>
  );
  const leadingExpansion = dragFromCard && onFocus;
  return (
    <div
      className="posthog-flow-state"
      data-kind={state.kind}
      data-has-children={hasChildren || undefined}
      data-located={located || undefined}
      data-movable={Boolean(onMove) || undefined}
      data-canvas-focus={Boolean(onFocus) || undefined}
      data-drag-from-card={dragFromCard || undefined}
    >
      {handles === undefined ? <FlowHandles childPreviews={hasChildren} /> : handles}
      {drilldown ? (
        <div
          className="posthog-flow-target-card"
          data-inspected={selected || undefined}
          data-split-controls={Boolean(onFocus) || undefined}
          data-group-header={isGroupHeader || undefined}
        >
          {leadingExpansion ? expandButton : grip}
          {focusButton}
          {!leadingExpansion && expandButton}
          {inspectSource}
        </div>
      ) : reference ? (
        <div className="posthog-flow-reference-card" data-inspected={selected || undefined}>
          {grip ?? (!onFocus && badge)}
          <div className="posthog-flow-reference-body">
            <Button
              variant="ghost"
              type="button"
              className="posthog-flow-inline-reference nodrag nopan"
              data-handoff-control={reference.control}
              aria-expanded={reference.expanded}
              aria-description={referenceHint}
              title={referenceHint}
              onClick={reference.onOpen}
            >
              <span>{referenceLabel}</span>
              {reference.expanded === true ? (
                <ChevronDown size={12} aria-hidden="true" />
              ) : reference.expanded === false ? (
                <ChevronRight size={12} aria-hidden="true" />
              ) : (
                <ArrowUpRight size={12} aria-hidden="true" />
              )}
            </Button>
            {focusButton ??
              (onMove ? (
                <strong className="posthog-flow-inline-title nopan" title={state.title}>
                  {state.title}
                </strong>
              ) : (
                <Button
                  variant="ghost"
                  type="button"
                  className="posthog-flow-inline-evidence nodrag nopan"
                  data-flow-step={state.id}
                  aria-label={t('nodeInspect', { title: state.title })}
                  onClick={onSelect}
                >
                  <strong className="posthog-flow-inline-title">{state.title}</strong>
                </Button>
              ))}
          </div>
          {(onMove || onFocus) && inspectSource}
        </div>
      ) : onMove || onFocus ? (
        <div
          className="posthog-flow-target-card posthog-flow-leaf-card"
          data-inspected={selected || undefined}
        >
          {grip}
          {focusButton ?? (
            <div className="posthog-flow-leaf-label nopan" title={state.title}>
              {name}
            </div>
          )}
          {inspectSource}
        </div>
      ) : (
        <Toggle
          variant="outline"
          className="posthog-flow-inspect-card nodrag nopan"
          pressed={selected}
          data-flow-step={state.id}
          data-posthog-focus={`flow-${state.id}`}
          aria-label={t('nodeInspect', { title: cardLabel })}
          onPressedChange={onSelect}
        >
          {face}
        </Toggle>
      )}
      {hasChildren && (
        <div className="posthog-flow-child-list">
          {children?.map((child) => (
            <Button
              key={child.id}
              variant="outline"
              type="button"
              className="posthog-flow-child nodrag nopan"
              data-flow-preview={`${state.id}:${child.id}`}
              title={child.label}
              onClick={child.onOpen}
            >
              {child.condition && (
                <span className="posthog-flow-child-condition" title={child.condition}>
                  {child.condition.split(' · ', 1)[0]}
                </span>
              )}
              <span>{child.label}</span>
              <ArrowDownRight size={14} aria-hidden="true" />
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
