'use client';

import { useEffect, useRef } from 'react';
import type { ObservationView } from '../view-contract';
import { EvidenceDisclosure, EvidencePanel, EvidenceStatus } from './evidence-panel';

/** Describes one observation inspection in the current revision. */
export interface ArchitectureInspectorProps {
  readonly title: string;
  readonly revision: string;
  readonly loading: boolean;
  readonly observation?: ObservationView | undefined;
  readonly onClose: () => void;
}

/** Adapts an authorized observation to the approved evidence panel. */
export function ArchitectureInspector({
  title,
  revision,
  loading,
  observation,
  onClose,
}: ArchitectureInspectorProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  const claim = observation && 'status' in observation ? observation : undefined;
  const evidence = claim?.evidence;

  return (
    <EvidencePanel
      title={title}
      titleRef={heading}
      onDismiss={onClose}
      leading={<span className="inspector-category">Architecture evidence</span>}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <section className="detail-section map-detail">
        <p className="observation-revision">
          Revision <code title={revision}>{revision.slice(0, 12)}</code>
        </p>
        {loading ? (
          <p role="status">Checking this observation…</p>
        ) : claim === undefined ? (
          <p role="status">Evidence is unavailable in this revision.</p>
        ) : (
          <>
            <EvidenceStatus kind={claim.status}>
              {claim.status === 'supported' ? 'Supported by source' : 'Unconfirmed'}
            </EvidenceStatus>
            <p>{claim.description}</p>
            {claim.uncertainty && <p>{claim.uncertainty}</p>}
            {evidence && (
              <EvidenceDisclosure
                key={evidence.revision + '/' + evidence.claimId}
                revision={revision}
                evidence={{
                  kind: 'available',
                  excerpts: [
                    {
                      path: evidence.path,
                      code: evidence.excerpt,
                      href: evidence.url,
                      range: `${evidence.startLine}–${evidence.endLine}`,
                    },
                  ],
                }}
              />
            )}
          </>
        )}
      </section>
    </EvidencePanel>
  );
}
