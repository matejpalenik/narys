import { useRepositoryIntl } from '../repository-intl';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '../Primitives/Collapsible';
import { ChevronRight, Circle } from 'lucide-react';
import type { ExpandableState } from '../../expandable-flow';
import { Button } from '../Primitives/Button';
import { Toggle } from '../Primitives/Toggle';

export interface CodeMapBranchProps {
  readonly expanded: ReadonlySet<string>;
  readonly active?: string | undefined;
  readonly focused?: string | null | undefined;
  readonly onToggle: (id: string) => void;
  readonly onLocate: (id: string) => void;
}

export function CodeMapBranch({
  state,
  expanded,
  active,
  focused,
  onToggle,
  onLocate,
}: CodeMapBranchProps & {
  readonly state: ExpandableState;
}) {
  const { t, term } = useRepositoryIntl();
  const open = expanded.has(state.id);
  const labelProps = {
    variant: 'ghost',
    className: 'code-map-label',
    'aria-current': active === state.id ? 'location' : undefined,
    title: state.kindLabel ? `${state.title} · ${term(state.kindLabel)}` : state.title,
    children: <span>{state.title}</span>,
  } as const;
  const label =
    focused === undefined ? (
      <Button
        {...labelProps}
        aria-label={t('nodeLocate', { title: state.title })}
        onClick={() => onLocate(state.id)}
      />
    ) : (
      <Toggle
        {...labelProps}
        aria-label={t('nodeFocus', { title: state.title })}
        pressed={focused === state.id}
        onPressedChange={() => onLocate(state.id)}
      />
    );

  if (!state.body)
    return (
      <li>
        <div className="code-map-row">
          <Circle className="code-map-leaf" size={5} fill="currentColor" aria-hidden="true" />
          {label}
        </div>
      </li>
    );

  return (
    <Collapsible
      render={<li />}
      open={open}
      onOpenChange={(next) => {
        if (next !== open) onToggle(state.id);
      }}
    >
      <div className="code-map-row">
        <CollapsibleTrigger
          variant="ghost"
          size="icon-sm"
          className="code-map-chevron"
          aria-label={t(open ? 'nodeCollapse' : 'nodeExpand', { title: state.title })}
        >
          <ChevronRight size={14} aria-hidden="true" />
        </CollapsibleTrigger>
        {label}
      </div>
      <CollapsiblePanel render={<ul />} className="code-map-children">
        {state.body.states.map((child) => (
          <CodeMapBranch
            key={child.id}
            state={child}
            expanded={expanded}
            active={active}
            focused={focused}
            onToggle={onToggle}
            onLocate={onLocate}
          />
        ))}
      </CollapsiblePanel>
    </Collapsible>
  );
}
