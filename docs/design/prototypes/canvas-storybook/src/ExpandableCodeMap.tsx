import { useId, useLayoutEffect, useRef, useState } from "react";
import { ChevronRight, Circle, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Button } from "./components/ui/button";
import { CodeSourceSearch } from "./CodeSourceSearch";
import type { ExpandableState } from "./expandable-flow";
import { RepositoryFileIndex, type RepositoryIndex } from "./RepositoryFileIndex";
import type { InlineSourceNavigation } from "./source-navigation";
import "./repository-file-index.css";

interface CodeMapProps {
  readonly states: readonly ExpandableState[];
  readonly expanded: ReadonlySet<string>;
  readonly active?: string;
  readonly focused?: string | null;
  readonly onToggle: (id: string) => void;
  readonly onLocate: (id: string) => void;
}

function CodeMapBranch({ state, expanded, active, focused, onToggle, onLocate }: Omit<CodeMapProps, "states"> & {
  readonly state: ExpandableState;
}) {
  const childrenId = useId();
  const open = expanded.has(state.id);
  return <li>
    <div className="code-map-row">
      {state.body ? <Button variant="ghost" size="icon-sm" className="code-map-chevron" aria-controls={childrenId}
        aria-expanded={open} aria-label={`${open ? "Collapse" : "Expand"} ${state.title}`} onClick={() => onToggle(state.id)}>
        <ChevronRight size={14} aria-hidden="true" />
      </Button> : <Circle className="code-map-leaf" size={5} fill="currentColor" aria-hidden="true" />}
      <Button variant="ghost" className="code-map-label" aria-current={active === state.id ? "location" : undefined}
        aria-pressed={focused === undefined ? undefined : focused === state.id}
        title={state.kindLabel ? `${state.title} · ${state.kindLabel}` : state.title}
        aria-label={`${focused === undefined ? "Locate" : "Focus"} ${state.title} on canvas`} onClick={() => onLocate(state.id)}>
        <span>{state.title}</span>
      </Button>
    </div>
    {state.body && <ul id={childrenId} className="code-map-children" hidden={!open}>
      {open && state.body.states.map(child => <CodeMapBranch key={child.id} state={child}
        expanded={expanded} active={active} focused={focused} onToggle={onToggle} onLocate={onLocate} />)}
    </ul>}
  </li>;
}

/** Mirrors the canvas hierarchy and uses its expansion state. */
export function ExpandableCodeMap({ states, repository, inventoryOnly = false, onOverview, sourceNavigation, onOpenSource, ...branch }: CodeMapProps & {
  readonly repository?: RepositoryIndex;
  readonly inventoryOnly?: boolean;
  readonly onOverview?: () => void;
  readonly sourceNavigation?: InlineSourceNavigation;
  readonly onOpenSource?: (id: string) => void;
}) {
  const [visible, setVisible] = useState(true);
  const [showFiles, setShowFiles] = useState(false);
  const filesSelected = inventoryOnly ? Boolean(repository) : showFiles;
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);
  const Icon = visible ? PanelLeftClose : PanelLeftOpen;
  useLayoutEffect(() => {
    if (!sourceNavigation || !visible || filesSelected || !list.current) return;
    const scroll = list.current;
    const active = scroll.querySelector<HTMLElement>('[aria-current="location"]');
    if (!active) return;
    const container = scroll.getBoundingClientRect();
    const row = active.getBoundingClientRect();
    if (row.top < container.top) scroll.scrollTop += row.top - container.top;
    else if (row.bottom > container.bottom) scroll.scrollTop += row.bottom - container.bottom;
  }, [sourceNavigation, visible, filesSelected, branch.active, branch.expanded]);
  return <nav className="expandable-code-map" aria-label="Code map" data-open={visible || undefined}>
    <Button variant="ghost" className="code-map-heading" aria-controls={listId} aria-expanded={visible}
      aria-label={visible ? "Hide code map" : "Show code map"} onClick={() => setVisible(open => !open)}>
      <Icon size={16} aria-hidden="true" />
      <span>Code map</span>
    </Button>
    {visible && (repository || inventoryOnly) && <div className="repository-code-map-modes" role="group" aria-label="Code map view">
      <Button type="button" variant="ghost" size="sm" aria-pressed={!inventoryOnly && !filesSelected}
        disabled={inventoryOnly} onClick={() => setShowFiles(false)}>Components</Button>
      <Button type="button" variant="ghost" size="sm" aria-pressed={filesSelected}
        disabled={!repository} onClick={() => setShowFiles(true)}>Files</Button>
    </div>}
    {visible && onOverview && <Button type="button" variant="ghost" size="sm" className="repository-overview"
      onClick={() => { setShowFiles(false); onOverview(); }}>Return to overview</Button>}
    {visible && !filesSelected && sourceNavigation && onOpenSource &&
      <CodeSourceSearch entries={sourceNavigation.search} label={sourceNavigation.searchLabel} onOpen={onOpenSource} />}
    <div id={listId} ref={list} className="code-map-scroll" hidden={!visible}>
      {filesSelected && repository ? <RepositoryFileIndex index={repository} active={branch.active}
        locateFile={sourceNavigation && onOpenSource ? {
          target: sourceNavigation.fileTarget ?? "file",
          canLocate: path => sourceNavigation.fileIds.has(path),
          open(path) {
            const id = sourceNavigation.fileIds.get(path);
            if (id) {
              setShowFiles(false);
              onOpenSource(id);
            }
          },
        } : undefined} /> : !inventoryOnly && <ul className="code-map-root">
        {states.map(state => <CodeMapBranch key={state.id} state={state} {...branch} />)}
      </ul>}
    </div>
  </nav>;
}
