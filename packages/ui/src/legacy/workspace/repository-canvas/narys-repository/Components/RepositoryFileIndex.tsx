import { useRepositoryIntl } from '../repository-intl';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../Primitives/Button';
import { SearchInput } from './SearchInput';
import { RepositoryFileTree } from './RepositoryFileTree';
import { RepositoryFileLink } from './RepositoryFileLink';
import type { FolderContents, LocateFile, RepositoryIndex } from './repository-file-types';
import '../../repository-file-index.css';

export type { RepositoryIndex } from './repository-file-types';

class RepositoryIndexTree {
  private constructor() {}

  public static build(paths: readonly string[]): FolderContents {
    const root = RepositoryIndexTree.#folder();
    for (const path of paths) {
      let folder = root;
      for (const segment of path.split('/').slice(0, -1)) {
        let child = folder.folders.get(segment);
        if (!child) {
          child = RepositoryIndexTree.#folder();
          folder.folders.set(segment, child);
        }
        folder = child;
      }
      folder.files.push(path);
    }
    return root;
  }

  static #folder(): FolderContents {
    return { folders: new Map(), files: [] };
  }
}

const searchPageSize = 50;

export function RepositoryFileIndex({
  index,
  active,
  locateFile,
}: {
  readonly index: RepositoryIndex;
  readonly active?: string | undefined;
  readonly locateFile?: LocateFile | undefined;
}) {
  const { t } = useRepositoryIntl();
  const area = active ? index.areas[active] : undefined;
  const [wholeRepository, setWholeRepository] = useState(false);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(searchPageSize);
  const results = useRef<HTMLUListElement>(null);
  const nextResult = useRef<number | null>(null);
  const scope = !wholeRepository ? area : undefined;
  const paths = scope?.paths ?? index.paths;
  const normalized = query.trim().toLowerCase();
  const matches = useMemo(
    () => (normalized ? paths.filter((path) => path.toLowerCase().includes(normalized)) : paths),
    [normalized, paths],
  );
  const tree = useMemo(() => RepositoryIndexTree.build(paths), [paths]);
  const count = normalized
    ? t('filesMatchingCount', { count: matches.length, total: paths.length })
    : t('filesCount', { count: paths.length });

  useLayoutEffect(() => {
    if (nextResult.current === null) return;
    results.current?.children
      .item(nextResult.current)
      ?.querySelector<HTMLElement>('button, a[href]')
      ?.focus();
    nextResult.current = null;
  }, [limit]);

  return (
    <section className="repository-file-index" aria-label={t('filesHeading')}>
      <div className="repository-file-controls">
        {area && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="repository-scope"
            onClick={() => {
              setWholeRepository(!wholeRepository);
              setLimit(searchPageSize);
            }}
          >
            {scope ? t('filesSearchWhole') : t('filesLimitTo', { title: area.title })}
          </Button>
        )}
        <SearchInput
          name="file-path"
          aria-label={t('filesSearch')}
          placeholder={t('filesFilter')}
          value={query}
          onValueChange={(value) => {
            setQuery(value);
            setLimit(searchPageSize);
          }}
        />
        <p role="status">
          {count} · {scope?.title ?? t('filesWhole')}
        </p>
      </div>
      {normalized ? (
        <>
          <ul ref={results} className="repository-files search-results">
            {matches.slice(0, limit).map((path) => (
              <RepositoryFileLink
                key={path}
                path={path}
                fullPath
                sourceRoot={index.sourceRoot}
                locateFile={locateFile}
              />
            ))}
          </ul>
          {matches.length > limit && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="repository-more"
              onClick={() => {
                nextResult.current = limit;
                setLimit(limit + searchPageSize);
              }}
            >
              {t('filesMore')}
            </Button>
          )}
        </>
      ) : (
        <RepositoryFileTree
          key={scope?.title ?? 'repository'}
          contents={tree}
          sourceRoot={index.sourceRoot}
          locateFile={locateFile}
        />
      )}
    </section>
  );
}
