import { useRepositoryIntl } from '../repository-intl';
import { useMemo, useState } from 'react';
import { Button } from '../Primitives/Button';
import { SearchInput } from './SearchInput';
import type { SourceSearchItem } from '../../source-navigation';

const resultLimit = 16;

export function CodeSourceSearch({
  entries,
  onOpen,
  label,
}: {
  readonly entries: readonly SourceSearchItem[];
  readonly onOpen: (id: string) => void;
  readonly label?: string | undefined;
}) {
  const { t } = useRepositoryIntl();
  const name =
    label === 'Find a node on this canvas'
      ? t('searchNode')
      : !label || label === 'Find code by symbol or path'
        ? t('searchSymbol')
        : label;
  const [query, setQuery] = useState('');
  const results = useMemo(() => {
    const value = query.trim().toLowerCase();
    if (!value) return [];
    const words = value.split(/\s+/);
    return entries
      .map((entry) => {
        const title = entry.title.toLowerCase();
        const label = `${title} ${entry.detail.toLowerCase()}`;
        if (!words.every((word) => label.includes(word))) return undefined;
        return {
          entry,
          rank: title === value ? 3 : title.startsWith(value) ? 2 : title.includes(value) ? 1 : 0,
        };
      })
      .filter((item) => item !== undefined)
      .sort((a, b) => b.rank - a.rank || a.entry.title.length - b.entry.title.length)
      .slice(0, resultLimit)
      .map((item) => item.entry);
  }, [entries, query]);

  return (
    <section className="code-source-search" aria-label={t('searchHere')}>
      <SearchInput
        aria-label={name}
        name="canvas-query"
        placeholder={t('searchExample')}
        value={query}
        onValueChange={setQuery}
      />
      {query.trim() && results.length > 0 && (
        <ul className="code-source-results">
          {results.map((entry) => (
            <li key={entry.id}>
              <Button
                variant="ghost"
                type="button"
                onClick={() => {
                  setQuery('');
                  onOpen(entry.id);
                }}
              >
                <strong translate="no">{entry.title}</strong>
                <small translate="no">{entry.detail}</small>
              </Button>
            </li>
          ))}
        </ul>
      )}
      <p role="status" className={!query.trim() || results.length ? 'sr-only' : undefined}>
        {query.trim() &&
          (results.length ? t('searchCount', { count: results.length }) : t('searchNone'))}
      </p>
    </section>
  );
}
