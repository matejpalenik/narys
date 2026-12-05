'use client';

import { useEffect, useRef } from 'react';
import {
  WorkspaceObservationStatus,
  type ObservationView,
  type SourceEvidenceView,
} from '../view-contract';
import {
  EvidenceDisclosure,
  EvidencePanel,
  EvidenceStatus,
  type SourceExcerpt,
} from './evidence-panel';

function sourceExcerpt(evidence: SourceEvidenceView, label?: string): SourceExcerpt {
  return {
    path: evidence.path,
    code: evidence.excerpt,
    href: evidence.url,
    range: `${evidence.startLine}–${evidence.endLine}`,
    label,
  };
}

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
  const confidence =
    claim &&
    {
      [WorkspaceObservationStatus.supported]: 'Supported by source',
      [WorkspaceObservationStatus.unconfirmed]: 'Unconfirmed',
      [WorkspaceObservationStatus.possibleDivergence]: 'Possible divergence',
    }[claim.status];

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
            {confidence && (
              <EvidenceStatus
                kind={
                  claim.status === WorkspaceObservationStatus.possibleDivergence
                    ? 'divergence'
                    : claim.status
                }
              >
                {confidence}
              </EvidenceStatus>
            )}
            <p>{claim.description}</p>
            {claim.uncertainty && <p>{claim.uncertainty}</p>}
            {evidence && (
              <EvidenceDisclosure
                key={evidence.revision + '/' + evidence.claimId}
                revision={revision}
                evidence={{
                  kind: 'available',
                  excerpts: claim.targetEvidence
                    ? [
                        sourceExcerpt(evidence, evidence.role ?? 'Invocation'),
                        sourceExcerpt(
                          claim.targetEvidence,
                          claim.targetEvidence.role ?? 'Target declaration',
                        ),
                        ...(claim.additionalEvidence ?? []).map((span) =>
                          sourceExcerpt(span, span.role?.replaceAll('-', ' ')),
                        ),
                      ]
                    : [
                        sourceExcerpt(evidence),
                        ...(claim.additionalEvidence ?? []).map((span) =>
                          sourceExcerpt(span, span.role?.replaceAll('-', ' ')),
                        ),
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
