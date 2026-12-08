'use client';

import { Alert, AlertDescription, AlertTitle } from '#components/alert';
import { Button } from '#components/button';

/** Describes the status and optional recovery for one open scope. */
export interface ScopeReadNoticeProps {
  readonly scopeLabel: string;
  readonly state: 'limited' | 'context-refused' | 'available';
  readonly entries?: readonly { readonly recordId: string; readonly label: string }[];
  readonly action?: {
    readonly label: string;
    readonly disabled?: boolean;
    readonly run: () => void;
  };
}

/** Announces scoped recovery without taking focus away from the canvas or inspector. */
export function ScopeReadNotice({ scopeLabel, state, action, entries = [] }: ScopeReadNoticeProps) {
  const content = {
    limited: {
      title: 'Read limit reached',
      detail:
        action === undefined
          ? 'The total is unknown. Open a smaller scope to inspect more detail.'
          : 'The displayed entries are verified. The total is still unknown.',
    },
    'context-refused': {
      title: 'Requested context unavailable',
      detail: 'The open scope still uses its previous context.',
    },
    available: {
      title: 'Open scope available',
      detail: 'You can continue to explore the open map.',
    },
  }[state];

  return (
    <Alert
      role="region"
      aria-label="Scope result"
      className="has-[>ul]:grid-rows-[auto_minmax(0,auto)]"
    >
      <div role="status" aria-atomic="true">
        <AlertTitle>
          {content.title} · {scopeLabel}
        </AlertTitle>
        <AlertDescription>{content.detail}</AlertDescription>
      </div>
      {state === 'limited' && entries.length > 0 && (
        <ul
          aria-label="Verified entries"
          className="mt-2 max-h-40 list-disc overflow-auto ps-4"
          tabIndex={0}
        >
          {entries.map(({ recordId, label }) => (
            <li key={recordId}>{label}</li>
          ))}
        </ul>
      )}
      {action !== undefined && (
        <Button
          className="mt-2 justify-self-start"
          variant="outline"
          size="sm"
          disabled={action.disabled ?? false}
          focusableWhenDisabled
          onClick={action.run}
        >
          {action.label}
        </Button>
      )}
    </Alert>
  );
}
