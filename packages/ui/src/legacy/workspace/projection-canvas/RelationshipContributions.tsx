'use client';

import { Button } from '#components/button';
import type { ScopedContributionPageResponse } from '@narys/projection/scoped-model';
import { humanize } from './presentation';

interface RelationshipContributionsProps {
  readonly page: ScopedContributionPageResponse['page'];
  readonly selected?: string;
  readonly loading: boolean;
  readonly onPage: (offset: number) => void;
  readonly onSelect: (id: string) => void;
}

/** Displays the exact page of interactions and lets the reader select its canonical evidence. */
export function RelationshipContributions({
  page,
  selected,
  loading,
  onPage,
  onSelect,
}: RelationshipContributionsProps) {
  return (
    <div className="space-y-3" aria-busy={loading}>
      <p role="status" aria-atomic="true" className="text-sm">
        {page.entries.length === 0
          ? 'No contributions on this page.'
          : `Contributions ${page.offset + 1}–${page.offset + page.entries.length} of ${page.totalKnown}`}
      </p>
      <ul className="divide-y">
        {page.entries.map(({ id, sourceLabel, targetLabel, contribution }) => (
          <li key={id}>
            <Button
              className="h-auto w-full justify-start whitespace-normal py-2 text-start"
              variant="ghost"
              aria-pressed={selected === id}
              onClick={() => onSelect(id)}
            >
              <span className="grid min-w-0 gap-1 break-words">
                <span>
                  {sourceLabel} → {targetLabel}
                </span>
                <small className="text-muted-foreground">
                  {humanize(contribution.modality)}
                  {contribution.qualifierIds.length > 0 ? ' · Qualified' : ''}
                </small>
              </span>
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={loading || page.offset === 0}
          focusableWhenDisabled
          onClick={() => onPage(Math.max(0, page.offset - page.limit))}
        >
          Previous page
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={loading || page.nextOffset === undefined}
          focusableWhenDisabled
          onClick={() => {
            if (page.nextOffset !== undefined) onPage(page.nextOffset);
          }}
        >
          Next page
        </Button>
      </div>
    </div>
  );
}
