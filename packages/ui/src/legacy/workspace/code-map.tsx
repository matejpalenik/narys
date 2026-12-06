'use client';

import { useEffect, useState, type ReactNode } from 'react';
import {
  ChevronRight,
  ExternalLink,
  FileCode2,
  Folder,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { Button } from '../components/button';
import { Input } from '../components/input';

/** A page of file and directory entries ready for display. */
export interface RepositoryFilesPage {
  readonly entries: readonly {
    readonly id: string;
    readonly path: string;
    readonly sourcePath: string;
    readonly mode: string;
  }[];
  readonly nextCursor: string | null;
}

/** Identifies the pinned repository revision whose inventory is available to this view. */
export interface PinnedFileRevision {
  readonly commit: string;
  readonly sourceUrl: string;
  readonly filesReady: boolean;
}

/** Reads the next authorized page of one pinned directory. */
export type ReadRepositoryFiles = (input: {
  readonly commit: string;
  readonly parent?: string;
  readonly cursor?: string;
  readonly search?: string;
  readonly signal: AbortSignal;
}) => Promise<RepositoryFilesPage>;

interface FileTreeProps {
  readonly analysis: PinnedFileRevision;
  readonly readFiles: ReadRepositoryFiles;
  readonly parent?: string;
  readonly search?: string | undefined;
}

/** Shows incremental pinned Files beside the future Components view. */
export function CodeMap({
  analysis,
  readFiles,
  components,
  fileNavigation,
}: {
  readonly analysis?: PinnedFileRevision | undefined;
  readonly readFiles: ReadRepositoryFiles;
  readonly components?: ReactNode;
  readonly fileNavigation?: FileNavigation | undefined;
}) {
  const [visible, setVisible] = useState(true);
  const [view, setView] = useState<'files' | 'components'>(
    components === undefined ? 'files' : 'components',
  );
  const reachable = components !== undefined;
  const selected = reachable ? view : 'files';
  const [search, setSearch] = useState('');
  return (
    <nav className="repository-code-map" aria-label="Code map" data-open={visible || undefined}>
      <Button
        type="button"
        variant="ghost"
        className="repository-code-map-heading"
        aria-expanded={visible}
        aria-label={visible ? 'Hide code map' : 'Show code map'}
        onClick={() => setVisible((open) => !open)}
      >
        {visible ? (
          <PanelLeftClose size={16} aria-hidden="true" />
        ) : (
          <PanelLeftOpen size={16} aria-hidden="true" />
        )}
        <span>Code map</span>
      </Button>
      <div hidden={!visible} className="repository-code-map-content">
        <div className="repository-code-map-views" role="group" aria-label="Code map view">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!reachable}
            aria-pressed={selected === 'components'}
            onClick={() => {
              setView('components');
              fileNavigation?.onViewChange(false);
            }}
          >
            Components
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!analysis?.filesReady}
            aria-pressed={selected === 'files' && Boolean(analysis?.filesReady)}
            onClick={() => {
              setView('files');
              fileNavigation?.onViewChange(true);
            }}
          >
            Files
          </Button>
        </div>
        {selected === 'components' && components}
        {selected === 'files' && analysis?.filesReady && (
          <PinnedFiles
            analysis={analysis}
            readFiles={readFiles}
            search={fileNavigation?.search ?? search}
            setSearch={fileNavigation?.setSearch ?? setSearch}
          />
        )}
      </div>
    </nav>
  );
}

/** Retains the Files query when the pending workspace becomes an architecture canvas. */
export interface FileNavigation {
  readonly search: string;
  readonly setSearch: (search: string) => void;
  readonly onViewChange: (files: boolean) => void;
}

/** Renders authorized, paged Files in either workspace state. */
export function PinnedFiles({
  analysis,
  readFiles,
  search,
  setSearch,
}: FileTreeProps & {
  readonly search: string;
  readonly setSearch: (search: string) => void;
}) {
  return (
    <>
      <label className="sr-only" htmlFor="repository-file-search">
        Filter by file path
      </label>
      <Input
        id="repository-file-search"
        type="search"
        className="repository-file-search"
        placeholder="Filter by file path"
        value={search}
        onChange={(event) => setSearch(event.currentTarget.value)}
      />
      <DirectoryContents
        key={`${analysis.commit}:${search.trim()}`}
        analysis={analysis}
        readFiles={readFiles}
        search={search.trim()}
      />
    </>
  );
}

function DirectoryContents({ analysis, readFiles, parent, search }: FileTreeProps) {
  const [entries, setEntries] = useState<RepositoryFilesPage['entries']>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string>();
  const [attempted, setAttempted] = useState(0);
  const [completed, setCompleted] = useState(false);
  const [failed, setFailed] = useState(false);
  const readPage = readFiles;
  const commit = analysis.commit;

  useEffect(() => {
    const controller = new AbortController();
    void readPage({
      commit,
      ...(parent === undefined ? {} : { parent }),
      ...(cursor === undefined ? {} : { cursor }),
      ...(search ? { search } : {}),
      signal: controller.signal,
    }).then(
      (page) => {
        if (controller.signal.aborted) return;
        setEntries((current) =>
          cursor === undefined ? page.entries : [...current, ...page.entries],
        );
        setNextCursor(page.nextCursor);
        setCompleted(true);
        setFailed(false);
      },
      () => {
        if (!controller.signal.aborted) {
          setCompleted(true);
          setFailed(true);
        }
      },
    );
    return () => controller.abort();
  }, [attempted, commit, cursor, parent, readPage, search]);

  return (
    <>
      {entries.length > 0 && (
        <ul className="repository-code-tree">
          {entries.map((entry) => (
            <FileEntry
              key={entry.id}
              entry={entry}
              analysis={analysis}
              readFiles={readFiles}
              search={search}
            />
          ))}
        </ul>
      )}
      {!completed && <p role="status">Loading files…</p>}
      {completed && !failed && entries.length === 0 && (
        <p role="status">{search ? 'No matching files' : 'No files'}</p>
      )}
      {failed && (
        <Button
          variant="outline"
          type="button"
          size="sm"
          onClick={() => setAttempted((value) => value + 1)}
        >
          Retry loading files
        </Button>
      )}
      {!failed && nextCursor !== null && (
        <Button
          variant="ghost"
          type="button"
          size="sm"
          onClick={() => {
            setCursor(nextCursor);
            setNextCursor(null);
          }}
        >
          Show more files
        </Button>
      )}
    </>
  );
}

function FileEntry({
  entry,
  analysis,
  readFiles,
  search,
}: FileTreeProps & {
  readonly entry: RepositoryFilesPage['entries'][number];
}) {
  const [open, setOpen] = useState(false);
  const name = search ? entry.path : entry.path.slice(entry.path.lastIndexOf('/') + 1);
  if (entry.mode === '040000')
    return (
      <li>
        <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary title={entry.path}>
            <ChevronRight size={14} aria-hidden="true" />
            <Folder size={14} aria-hidden="true" />
            <span>{name}</span>
          </summary>
          {open && (
            <DirectoryContents analysis={analysis} readFiles={readFiles} parent={entry.id} />
          )}
        </details>
      </li>
    );
  const source = entry.mode === '160000' ? 'tree' : 'blob';
  return (
    <li>
      <a
        href={`${analysis.sourceUrl}/${source}/${analysis.commit}/${entry.sourcePath}`}
        title={entry.path}
        target="_blank"
        rel="noreferrer"
      >
        <FileCode2 size={14} aria-hidden="true" />
        <span>{name}</span>
        <ExternalLink size={12} aria-hidden="true" />
      </a>
    </li>
  );
}
