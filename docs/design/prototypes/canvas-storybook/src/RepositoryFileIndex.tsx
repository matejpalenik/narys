import { useMemo, useState } from "react";
import { ChevronRight, ExternalLink, FileCode2, Folder } from "lucide-react";
import { Input } from "../../../../../apps/narys/src/ui/primitives/input";
import { Button } from "./components/ui/button";

export interface RepositoryIndex {
  readonly paths: readonly string[];
  readonly sourceRoot: string;
  readonly areas: Readonly<Record<string, { readonly title: string; readonly paths: readonly string[] }>>;
}

interface FolderContents {
  readonly folders: Map<string, FolderContents>;
  readonly files: string[];
}

function folderContents(): FolderContents {
  return { folders: new Map(), files: [] };
}

function buildTree(paths: readonly string[]) {
  const root = folderContents();
  for (const path of paths) {
    let folder = root;
    for (const segment of path.split("/").slice(0, -1)) {
      let child = folder.folders.get(segment);
      if (!child) {
        child = folderContents();
        folder.folders.set(segment, child);
      }
      folder = child;
    }
    folder.files.push(path);
  }
  return root;
}

interface LocateFile {
  readonly target: "component" | "file";
  canLocate(path: string): boolean;
  open(path: string): void;
}

function FileLink({ path, sourceRoot, fullPath = false, locateFile }: {
  readonly path: string;
  readonly sourceRoot: string;
  readonly fullPath?: boolean;
  readonly locateFile?: LocateFile;
}) {
  const href = sourceRoot + path.split("/").map(encodeURIComponent).join("/");
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (locateFile?.canLocate(path)) return <li className="repository-file-location">
    <Button variant="ghost" type="button" className="repository-file-link" title={path}
      aria-label={locateFile.target === "component" ? `Locate component for ${path}` : `Locate ${path} on canvas`}
      onClick={() => locateFile.open(path)}>
      <FileCode2 size={14} aria-hidden="true" /><span>{fullPath ? path : name}</span>
    </Button>
    <a href={href} target="_blank" rel="noreferrer" aria-label={`Open ${path} on GitHub`}><ExternalLink size={13} aria-hidden="true" /></a>
  </li>;
  return <li>
    <a className="repository-file-link" href={href} target="_blank" rel="noreferrer"
      aria-label={`Open ${path} on GitHub`} title={path}>
      <FileCode2 size={14} aria-hidden="true" />
      <span>{fullPath ? path : name}</span>
    </a>
  </li>;
}

function Directory({ name, contents, sourceRoot, locateFile }: {
  readonly name: string;
  readonly contents: FolderContents;
  readonly sourceRoot: string;
  readonly locateFile?: LocateFile;
}) {
  const [open, setOpen] = useState(false);
  return <li>
    <details onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className="repository-directory">
        <ChevronRight size={14} aria-hidden="true" /><Folder size={14} aria-hidden="true" /><span>{name}</span>
      </summary>
      {open && <FileTree contents={contents} sourceRoot={sourceRoot} locateFile={locateFile} />}
    </details>
  </li>;
}

function FileTree({ contents, sourceRoot, locateFile }: {
  readonly contents: FolderContents; readonly sourceRoot: string; readonly locateFile?: LocateFile;
}) {
  return <ul className="repository-files">
    {[...contents.folders].map(([name, folder]) => <Directory key={name} name={name} contents={folder}
      sourceRoot={sourceRoot} locateFile={locateFile} />)}
    {contents.files.map(path => <FileLink key={path} path={path} sourceRoot={sourceRoot} locateFile={locateFile} />)}
  </ul>;
}

const searchPageSize = 50;

export function RepositoryFileIndex({ index, active, locateFile }: {
  readonly index: RepositoryIndex; readonly active?: string; readonly locateFile?: LocateFile;
}) {
  const area = active ? index.areas[active] : undefined;
  const [wholeRepository, setWholeRepository] = useState(false);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(searchPageSize);
  const scope = !wholeRepository ? area : undefined;
  const paths = scope?.paths ?? index.paths;
  const normalized = query.trim().toLowerCase();
  const matches = normalized ? paths.filter(path => path.toLowerCase().includes(normalized)) : paths;
  const tree = useMemo(() => buildTree(paths), [paths]);
  const count = normalized ? `${matches.length} of ${paths.length} files`
    : `${paths.length} ${paths.length === 1 ? "file" : "files"}`;

  return <section className="repository-file-index" aria-label="Repository files">
    <div className="repository-file-controls">
      {area && <Button type="button" variant="outline" size="sm" className="repository-scope"
        onClick={() => { setWholeRepository(!wholeRepository); setLimit(searchPageSize); }}>
        {scope ? "Search whole repository" : `Limit to ${area.title}`}
      </Button>}
      <Input type="search" aria-label="Search tracked files" placeholder="Filter by file path"
        value={query} onChange={event => { setQuery(event.target.value); setLimit(searchPageSize); }} />
      <p role="status">{count} · {scope?.title ?? "Whole repository"}</p>
    </div>
    {normalized ? <>
      <ul className="repository-files search-results">
        {matches.slice(0, limit).map(path => <FileLink key={path} path={path} fullPath sourceRoot={index.sourceRoot} locateFile={locateFile} />)}
      </ul>
      {matches.length > limit && <Button type="button" size="sm" variant="outline" className="repository-more"
        onClick={() => setLimit(limit + searchPageSize)}>Show more matches</Button>}
    </> : <FileTree key={scope?.title ?? "repository"} contents={tree} sourceRoot={index.sourceRoot} locateFile={locateFile} />}
  </section>;
}
