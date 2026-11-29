'use client';

import { ArrowLeft, ArrowRight, GitMerge, History, TriangleAlert } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { Button } from '../../../ui/primitives/button';
import {
  RevisionSide,
  type MergeComparisonView,
  type MergeListEntry,
  type WorkspaceMapView,
  type WorkspaceProgress,
} from '../view-contract';
import type { CanvasInspection, InspectClaim } from './canvas-inspection';
import { EvidencePanel } from './evidence-panel';
import { RevisionSwitch } from './revision-switch';

/** Identifies an open comparison independently of the latest workspace summary. */
export interface WorkspaceComparisonSelection {
  readonly id: string;
  readonly side: RevisionSide;
  readonly entry?: MergeListEntry | undefined;
  readonly comparison?: MergeComparisonView | undefined;
  readonly loading: boolean;
  readonly onSideChange: (side: RevisionSide) => void;
}

/** Supplies the available integrations and their review navigation. */
export interface WorkspaceMerges {
  readonly open: boolean;
  readonly entries: readonly MergeListEntry[];
  readonly selection?: WorkspaceComparisonSelection | undefined;
  readonly onToggle: () => void;
  readonly onSelect: (entry: MergeListEntry) => void;
  readonly onClosePanel: () => void;
  readonly onCloseDetails: () => void;
}

/** Describes a map target the overlay can reveal or inspect without changing revision. */
export type ExploreClaim = (selection: CanvasInspection, opener: HTMLElement) => void;

/** Supplies the revision-scoped map and actions for the open review panel. */
interface RecentMergesPanelProps {
  readonly id: string;
  readonly merges: WorkspaceMerges;
  readonly map: WorkspaceMapView;
  readonly scopeId: string;
  readonly onInspect: InspectClaim;
  readonly onExplore: ExploreClaim;
}

function mergeTitle(attribution: MergeListEntry['attribution']): string {
  return attribution.kind === 'pull-request'
    ? `PR #${attribution.number} · ${attribution.title}`
    : 'Branch update';
}

/** Creates revision-specific actions from observations actually present in the selected map. */
export class ComparisonActions {
  /** Resolves a supported map target or an available, possibly unconfirmed, standalone claim. */
  static inspection(
    map: WorkspaceMapView,
    claimId: string,
    label: string,
    defaultScopeId: string,
    subjectId?: string,
  ): CanvasInspection | undefined {
    const claim = map.observations?.find((candidate) => candidate.id === claimId);
    const subject = subjectId ?? claimId;
    const mapTarget =
      map.elements?.find((item) => item.id === subject) ??
      map.relationships?.find((item) => item.id === subject);
    if (!claim && !mapTarget) return undefined;
    return {
      id: mapTarget?.id ?? 'observation:' + claimId,
      claimId: claim?.id ?? mapTarget?.evidenceClaimId ?? claimId,
      scopeId: claim?.scopeId ?? mapTarget?.scopeId ?? defaultScopeId,
      label,
    };
  }

  /** Finds the primary responsibility and its evidence-bearing path on the selected side. */
  static primaryNodes(
    map: WorkspaceMapView,
    comparison: MergeComparisonView,
    side: RevisionSide,
  ): readonly string[] {
    const transfer = comparison.responsibilityChanges[0];
    if (!transfer || !map.elements) return [];
    const relationships = map.relationships ?? [];
    const evidence = relationships.find(
      ({ evidenceClaimId }) => evidenceClaimId === transfer[side].claimId,
    );
    const owner =
      evidence?.sourceElementId ??
      map.elements.find(({ evidenceClaimId }) => evidenceClaimId === transfer[side].claimId)?.id;
    if (!owner) return [];
    // The former owner may remain the call entry point on the after side. Only match a unique label.
    const former = map.elements.filter(({ name }) => name === transfer.before.owner);
    const entry = former.length === 1 ? former[0]?.id : undefined;
    const bridge =
      entry && entry !== owner
        ? relationships.find(
            ({ sourceElementId, targetElementId }) =>
              sourceElementId === entry &&
              relationships.some(
                (relationship) =>
                  relationship.sourceElementId === targetElementId &&
                  relationship.targetElementId === owner,
              ),
          )?.targetElementId
        : undefined;
    return Array.from(
      new Set(
        [entry, bridge, owner, evidence?.targetElementId].filter(
          (id): id is string => id !== undefined,
        ),
      ),
    );
  }

  /** Finds a visible architectural subject suitable for guided canvas exploration. */
  static canvasTarget(map: WorkspaceMapView, comparison: MergeComparisonView, side: RevisionSide) {
    const primary = this.primaryNodes(map, comparison, side)[0];
    const primaryElement = map.elements?.find(({ id }) => id === primary);
    if (primaryElement) {
      const { id, evidenceClaimId, name, scopeId } = primaryElement;
      return this.inspection(map, evidenceClaimId, name, scopeId, id);
    }
    const subjects = comparison.changes.filter((change) =>
      side === RevisionSide.before ? change.kind !== 'added' : change.kind !== 'removed',
    );
    const changedById = new Map(subjects.map((change) => [change.subjectId, change]));
    const changedElement = map.elements?.find(({ id }) => changedById.has(id));
    if (changedElement) {
      return this.inspection(
        map,
        changedElement.evidenceClaimId,
        changedElement.name,
        changedElement.scopeId,
        changedElement.id,
      );
    }
    const relationship = map.relationships?.find(({ id }) => changedById.has(id));
    const source =
      relationship && map.elements?.find(({ id }) => id === relationship.sourceElementId);
    return source
      ? this.inspection(map, source.evidenceClaimId, source.name, source.scopeId, source.id)
      : undefined;
  }
}

/** Supplies contextual actions for architecture facts and recorded records. */
interface ComparisonDetailsProps {
  readonly comparison: MergeComparisonView;
  readonly side: RevisionSide;
  readonly map: WorkspaceMapView;
  readonly scopeId: string;
  readonly onInspect: InspectClaim;
  readonly onExplore: ExploreClaim;
}

function ComparisonDetails({
  comparison,
  side,
  map,
  scopeId,
  onInspect,
  onExplore,
}: ComparisonDetailsProps) {
  const { attribution, revisions, roots } = comparison.entry;
  const { rationale, deployment, responsibilityChanges, affectedBehavior, changes } = comparison;
  const root = roots[side] || scopeId;
  const explore = ComparisonActions.canvasTarget(map, comparison, side);
  const primaryClaim =
    responsibilityChanges[0]?.[side].claimId ?? affectedBehavior[0]?.claimId ?? explore?.claimId;
  const direct =
    primaryClaim &&
    ComparisonActions.inspection(map, primaryClaim, 'Implementation evidence', root);
  const behaviorForSide = affectedBehavior.flatMap(({ label, claimId, scopeId: targetScope }) => {
    const target = ComparisonActions.inspection(map, claimId, label, targetScope);
    return target ? [{ label, claimId, target }] : [];
  });
  const changesForSide = changes.flatMap((change) => {
    if (side === RevisionSide.before && change.kind === 'added') return [];
    if (side === RevisionSide.after && change.kind === 'removed') return [];
    const target = ComparisonActions.inspection(
      map,
      change.claimId,
      'Architecture change',
      root,
      change.subjectId,
    );
    if (!target) return [];
    const element = map.elements?.find(({ id }) => id === change.subjectId);
    const relationship = map.relationships?.find(({ id }) => id === change.subjectId);
    const from =
      relationship && map.elements?.find(({ id }) => id === relationship.sourceElementId)?.name;
    const to =
      relationship && map.elements?.find(({ id }) => id === relationship.targetElementId)?.name;
    const label = element?.name ?? (from && to ? `${from} → ${to}` : 'Architecture observation');
    return [{ ...change, label, target }];
  });

  return (
    <>
      <section className="detail-section narys-review-section" aria-label="Merge and attribution">
        <p>
          <GitMerge size={15} aria-hidden="true" /> Merged
        </p>
        {attribution.kind === 'pull-request' ? (
          <Button asChild variant="link" className="inspector-reference">
            <a href={attribution.url} target="_blank" rel="noreferrer">
              Open PR #{attribution.number} on GitHub
            </a>
          </Button>
        ) : (
          <p>PR attribution unconfirmed. {attribution.reason}</p>
        )}
      </section>
      {(direct || explore) && (
        <div
          className="detail-section narys-review-actions"
          aria-label="Explore the selected revision"
        >
          {explore && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-review-action="explore"
              onClick={(event) => onExplore(explore, event.currentTarget)}
            >
              Explore on canvas <ArrowRight size={14} aria-hidden="true" />
            </Button>
          )}
          {direct && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={(event) => onInspect(direct, event.currentTarget)}
            >
              Inspect implementation <ArrowRight size={14} aria-hidden="true" />
            </Button>
          )}
        </div>
      )}
      {responsibilityChanges.length > 0 && (
        <section className="detail-section narys-review-section">
          <h3>Responsibility changes</h3>
          {responsibilityChanges.map(({ before, after }) => (
            <dl className="narys-ownership" key={before.claimId + '/' + after.claimId}>
              <div data-current={side === RevisionSide.before}>
                <dt>Before</dt>
                <dd>{before.owner}</dd>
              </div>
              <div data-current={side === RevisionSide.after}>
                <dt>After</dt>
                <dd>{after.owner}</dd>
              </div>
            </dl>
          ))}
        </section>
      )}
      {behaviorForSide.length > 0 && (
        <section className="detail-section narys-review-section">
          <h3>Affected behaviour</h3>
          <ul className="narys-review-facts">
            {behaviorForSide.map(({ label, claimId, target }) => (
              <li key={claimId + '/' + label}>
                <Button
                  type="button"
                  size="sm"
                  variant="link"
                  className="inspector-reference"
                  onClick={(event) => onInspect(target, event.currentTarget)}
                >
                  {label}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="detail-section narys-review-section">
        <h3>Recorded rationale</h3>
        {rationale.kind === 'recorded' ? (
          <>
            <p>{rationale.summary}</p>
            <Button asChild variant="link" className="inspector-reference">
              <a href={rationale.url} target="_blank" rel="noreferrer">
                Read record · {rationale.source}
              </a>
            </Button>
          </>
        ) : (
          <p>Rationale is missing from the available records.</p>
        )}
      </section>
      <section className="detail-section narys-review-section">
        <h3>Deployment</h3>
        {deployment.kind === 'confirmed' && deployment.revision === revisions.after ? (
          <>
            <p>
              Confirmed for <strong>{deployment.environment}</strong> at{' '}
              <code>{deployment.revision.slice(0, 12)}</code>.
            </p>
            <Button asChild variant="link" className="inspector-reference">
              <a href={deployment.url} target="_blank" rel="noreferrer">
                Read deployment evidence
              </a>
            </Button>
          </>
        ) : (
          <p>Deployment unconfirmed.</p>
        )}
      </section>
      {changesForSide.length > 0 && (
        <section className="detail-section narys-review-section">
          <h3>Architectural changes</h3>
          <ul className="narys-review-facts">
            {changesForSide.map(({ kind, subjectId, label, target }) => (
              <li key={kind + '/' + subjectId}>
                <span className="narys-change-label" data-change={kind}>
                  {kind}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="link"
                  className="inspector-reference"
                  onClick={(event) => onInspect(target, event.currentTarget)}
                >
                  {label}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** Overlays recent integrations and pinned comparison details on the persistent canvas. */
export function RecentMergesPanel({
  id,
  merges,
  map,
  scopeId,
  onInspect,
  onExplore,
}: RecentMergesPanelProps) {
  const { entries, selection } = merges;
  const selectedId = selection?.id;
  const [retainedEntry, setRetainedEntry] = useState<MergeListEntry>();
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const previousId = useRef<string>(undefined);
  useLayoutEffect(() => {
    const previous = previousId.current;
    previousId.current = selectedId;
    if (previous !== undefined && selectedId === undefined) {
      const selected = Array.from(
        list.current?.querySelectorAll<HTMLButtonElement>('[data-merge-id]') ?? [],
      ).find((element) => element.dataset.mergeId === previous);
      if (selected) {
        selected.focus();
        return;
      }
    }
    heading.current?.focus({ preventScroll: true });
  }, [selectedId]);

  const entry =
    selection?.comparison?.entry ??
    selection?.entry ??
    (retainedEntry?.id === selectedId ? retainedEntry : undefined);
  const listedEntry = entry ?? (selectedId === undefined ? retainedEntry : undefined);
  const listedEntries =
    listedEntry && !entries.some(({ id }) => id === listedEntry.id)
      ? [listedEntry, ...entries]
      : entries;
  function closeDetails(): void {
    if (entry) setRetainedEntry(entry);
    merges.onCloseDetails();
  }
  const close = selection ? closeDetails : merges.onClosePanel;
  function selectMerge(event: MouseEvent<HTMLButtonElement>, merge: MergeListEntry): void {
    if (merge.id === selectedId) {
      heading.current?.focus({ preventScroll: true });
      return;
    }
    event.currentTarget.focus({ preventScroll: true });
    setRetainedEntry(merge);
    merges.onSelect(merge);
  }

  return (
    <EvidencePanel
      id={id}
      title={
        selection ? (entry ? mergeTitle(entry.attribution) : 'Merge comparison') : 'Recent merges'
      }
      titleRef={heading}
      onDismiss={close}
      dismissLabel={selection ? 'Close comparison' : 'Close recent merges'}
      leading={
        selection ? (
          <Button type="button" variant="ghost" size="sm" onClick={closeDetails}>
            <ArrowLeft size={15} aria-hidden="true" /> Recent merges
          </Button>
        ) : (
          <span className="inspector-category">Architecture activity</span>
        )
      }
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          close();
        }
      }}
    >
      {listedEntries.length > 0 ? (
        <ul className="narys-merge-list" aria-label="Recent architecture merges" ref={list}>
          {listedEntries.map((merge) => (
            <li key={merge.id}>
              <Button
                type="button"
                variant="ghost"
                data-merge-id={merge.id}
                aria-pressed={merge.id === selectedId}
                onClick={(event) => selectMerge(event, merge)}
              >
                <GitMerge size={16} aria-hidden="true" />
                <span>
                  {mergeTitle(merge.attribution)}
                  <code title={merge.revisions.after}>{merge.revisions.after.slice(0, 7)}</code>
                </span>
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="detail-section">No architecture changes have been published for this area.</p>
      )}
      {selection && (
        <>
          {entry && (
            <RevisionSwitch
              revisions={entry.revisions}
              side={selection.side}
              onSide={selection.onSideChange}
            />
          )}
          {selection.loading ? (
            <p className="detail-section" role="status">
              Checking this comparison…
            </p>
          ) : selection.comparison ? (
            <ComparisonDetails
              comparison={selection.comparison}
              side={selection.side}
              map={map}
              scopeId={scopeId}
              onInspect={onInspect}
              onExplore={onExplore}
            />
          ) : (
            <p className="detail-section" role="status">
              This comparison is unavailable.
            </p>
          )}
        </>
      )}
    </EvidencePanel>
  );
}

/** Announces merge progress and unrelated analysis gaps without changing focus. */
export function MergeProgress({
  progress,
  retainedRevision,
}: {
  readonly progress?: WorkspaceProgress | undefined;
  readonly retainedRevision?: string | undefined;
}) {
  return (
    <div className="narys-merge-progress" role="status" aria-live="polite" aria-atomic="true">
      {progress?.checking && (
        <p>
          <History size={15} aria-hidden="true" /> Checking latest merges
        </p>
      )}
      {!!progress?.gaps.length && retainedRevision && (
        <p>
          Current area map <code title={retainedRevision}>{retainedRevision.slice(0, 12)}</code>
        </p>
      )}
      {progress?.gaps.map(({ label, reason }) => (
        <p key={label + '/' + reason}>
          <TriangleAlert size={15} aria-hidden="true" />{' '}
          <span>
            <strong>Unresolved analysis · {label}</strong>
            <br />
            {reason}
          </span>
        </p>
      ))}
    </div>
  );
}
