import { useRepositoryIntl } from '../repository-intl';
import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '../Primitives/Collapsible';
import { SegmentedControl, SegmentedControlItem } from '../Primitives/SegmentedControl';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Button } from '../Primitives/Button';
import { CodeMapBranch, type CodeMapBranchProps } from './CodeMapBranch';
import { CodeSourceSearch } from './CodeSourceSearch';
import type { ExpandableState } from '../../expandable-flow';
import { RepositoryFileIndex, type RepositoryIndex } from './RepositoryFileIndex';
import { RepositoryDesignContext } from '../../repository-design-direction';
import type { InlineSourceNavigation } from '../../source-navigation';
import '../../repository-file-index.css';

/** Mirrors the canvas hierarchy and uses its expansion state. */
export function ExpandableCodeMap({
  states,
  repository,
  inventoryOnly = false,
  onOverview,
  sourceNavigation,
  onOpenSource,
  defaultOpen,
  files,
  initiallyFiles,
  onFilesView,
  search,
  footer,
  ...branch
}: CodeMapBranchProps & {
  readonly states: readonly ExpandableState[];
  readonly repository?: RepositoryIndex | undefined;
  readonly inventoryOnly?: boolean | undefined;
  readonly onOverview?: (() => void) | undefined;
  readonly sourceNavigation?: InlineSourceNavigation | undefined;
  readonly onOpenSource?: ((id: string) => void) | undefined;
  readonly defaultOpen?: boolean | undefined;
  readonly files?: ReactNode;
  readonly initiallyFiles?: boolean | undefined;
  readonly onFilesView?: ((files: boolean) => void) | undefined;
  readonly search?: ReactNode;
  readonly footer?: ReactNode;
}) {
  const { t } = useRepositoryIntl();
  const direction = useContext(RepositoryDesignContext);
  const [visible, setVisible] = useState(defaultOpen ?? direction !== 'canvas-studio');
  const [showFiles, setShowFiles] = useState(initiallyFiles ?? false);
  const selectFiles = (files: boolean) => {
    setShowFiles(files);
    onFilesView?.(files);
  };
  const hasFiles = Boolean(repository || files);
  const filesSelected = inventoryOnly ? hasFiles : showFiles;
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
  return (
    <Collapsible
      render={<nav aria-label={t('mapNav')} />}
      className="expandable-code-map"
      open={visible}
      onOpenChange={setVisible}
    >
      <CollapsibleTrigger variant="ghost" className="code-map-heading" aria-label={t('mapNav')}>
        <Icon size={16} aria-hidden="true" />
        <span>{t('mapNav')}</span>
      </CollapsibleTrigger>
      {visible && (hasFiles || inventoryOnly) && (
        <SegmentedControl
          aria-label={t('mapMode')}
          className="repository-code-map-modes"
          value={filesSelected ? 'files' : 'components'}
          onValueChange={(value) => {
            if (value) selectFiles(value === 'files');
          }}
        >
          <SegmentedControlItem value="components" disabled={inventoryOnly}>
            {t('mapComponents')}
          </SegmentedControlItem>
          <SegmentedControlItem value="files" disabled={!hasFiles}>
            {t('mapFiles')}
          </SegmentedControlItem>
        </SegmentedControl>
      )}
      {visible && onOverview && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="repository-overview"
          onClick={() => {
            selectFiles(false);
            onOverview();
          }}
        >
          {t('mapOverview')}
        </Button>
      )}
      {visible &&
        !filesSelected &&
        (search ??
          (sourceNavigation && onOpenSource && (
            <CodeSourceSearch
              entries={sourceNavigation.search}
              label={sourceNavigation.searchLabel}
              onOpen={onOpenSource}
            />
          )))}
      <CollapsiblePanel ref={list} className="code-map-scroll" keepMounted>
        {filesSelected && files ? (
          files
        ) : filesSelected && repository ? (
          <RepositoryFileIndex
            index={repository}
            active={branch.active}
            locateFile={
              sourceNavigation && onOpenSource
                ? {
                    target: sourceNavigation.fileTarget ?? 'file',
                    canLocate: (path) => sourceNavigation.fileIds.has(path),
                    open(path) {
                      const id = sourceNavigation.fileIds.get(path);
                      if (id) {
                        selectFiles(false);
                        onOpenSource(id);
                      }
                    },
                  }
                : undefined
            }
          />
        ) : (
          !inventoryOnly && (
            <ul className="code-map-root">
              {states.map((state) => (
                <CodeMapBranch key={state.id} state={state} {...branch} />
              ))}
            </ul>
          )
        )}
        {!filesSelected && footer}
      </CollapsiblePanel>
    </Collapsible>
  );
}
