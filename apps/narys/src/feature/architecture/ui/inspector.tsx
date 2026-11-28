'use client';

import { Braces, Check, CircleHelp, ExternalLink, X } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { Badge } from '../../../ui/primitives/badge';
import { Button } from '../../../ui/primitives/button';
import type { ObservationView } from '../view-contract';

/** Describes one observation inspection in the current revision. */
export interface ArchitectureInspectorProps {
  readonly title: string;
  readonly revision: string;
  readonly loading: boolean;
  readonly observation?: ObservationView | undefined;
  readonly onClose: () => void;
}

/** Keeps supporting source and uncertainty beside the live Canvas. */
export function ArchitectureInspector({
  title,
  revision,
  loading,
  observation,
  onClose,
}: ArchitectureInspectorProps) {
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);

  const claim = observation && 'status' in observation ? observation : undefined;
  const evidence = claim?.evidence;
  return (
    <aside
      aria-labelledby={headingId}
      className="narys-inspector"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <header>
        <p className="narys-inspector-kicker">Architecture evidence</p>
        <Button
          className="narys-icon-button"
          variant="outline"
          size="icon-sm"
          type="button"
          aria-label="Close inspector"
          onClick={onClose}
        >
          <X size={16} aria-hidden="true" />
        </Button>
        <h2 id={headingId} ref={heading} tabIndex={-1}>
          {title}
        </h2>
        <code title={revision}>{revision.slice(0, 12)}</code>
      </header>
      {loading ? (
        <p role="status">Checking this observation…</p>
      ) : claim === undefined ? (
        <p role="status">Evidence is unavailable in this revision.</p>
      ) : (
        <>
          <Badge className="narys-claim-badge" variant="outline" data-status={claim.status}>
            {claim.status === 'supported' ? (
              <Check aria-hidden="true" size={14} />
            ) : (
              <CircleHelp aria-hidden="true" size={14} />
            )}
            {claim.status === 'supported' ? 'Supported by source' : 'Unconfirmed'}
          </Badge>
          <p>{claim.description}</p>
          {claim.uncertainty && <p>{claim.uncertainty}</p>}
          {evidence && (
            <details className="narys-source" key={evidence.revision + '/' + evidence.claimId}>
              <summary>
                <Braces aria-hidden="true" size={17} />
                Inspect source
              </summary>
              <a href={evidence.url} target="_blank" rel="noreferrer">
                <code>
                  {evidence.path} · {evidence.startLine}–{evidence.endLine}
                </code>
                <ExternalLink aria-hidden="true" size={14} />
              </a>
              <pre>{evidence.excerpt}</pre>
            </details>
          )}
        </>
      )}
    </aside>
  );
}
