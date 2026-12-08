'use client';

import type { ReactNode } from 'react';
import { Button } from '../../components/button';
import type { SceneLocation } from './contracts';
import { ProjectionCanvas, type ProjectionThemeControl } from './ProjectionCanvas';
import { WorkspaceInspection } from './WorkspaceInspection';
import { projectionIcons } from './workspace-icons';
import type {
  ComparisonSide,
  WorkspaceArchitecturePair,
  WorkspaceProjectionProvider,
} from './workspace-provider';
import { humanize } from './presentation';

/** Selection state and commands for an available immutable revision comparison. */
export interface WorkspaceComparisonControls {
  readonly baseline: string;
  readonly target: string;
  readonly selected: string | undefined;
  readonly selectedSide?: ComparisonSide;
  readonly open: boolean;
  readonly onToggle: (open: boolean) => void;
  readonly onSelect: (snapshotId: string | undefined, side?: ComparisonSide) => void;
  readonly architecture?: WorkspaceArchitecturePair;
}

interface WorkspaceCanvasProps {
  readonly initial: SceneLocation;
  readonly projectLabel: string;
  readonly provider: WorkspaceProjectionProvider;
  readonly comparison?: WorkspaceComparisonControls | undefined;
  readonly sessionAction?: ReactNode;
  readonly themeControl?: ProjectionThemeControl;
}

/** Composes the same authorized projection, inspector and controls in the app and Storybook. */
export function WorkspaceCanvas({
  initial,
  projectLabel,
  provider,
  comparison,
  sessionAction,
  themeControl,
}: WorkspaceCanvasProps) {
  return (
    <ProjectionCanvas
      initial={initial}
      themeControl={themeControl}
      projectLabel={projectLabel}
      provider={provider}
      icons={projectionIcons}
      inspection={(context) => (
        <WorkspaceInspection
          key={JSON.stringify([context.scene.sceneId, context.selection])}
          {...context}
          provider={provider}
        />
      )}
      extraControls={
        <>
          {comparison && (
            <details
              className="projection-comparison"
              open={comparison.open}
              onToggle={(event) => comparison.onToggle(event.currentTarget.open)}
            >
              <summary>Latest comparison</summary>
              <Button
                variant="outline"
                size="sm"
                aria-pressed={
                  comparison.selectedSide === undefined
                    ? comparison.selected === comparison.baseline
                    : comparison.selectedSide === 'baseline'
                }
                onClick={() => comparison.onSelect(comparison.baseline, 'baseline')}
              >
                Before
              </Button>
              <Button
                variant="outline"
                size="sm"
                aria-pressed={
                  comparison.selectedSide === undefined
                    ? comparison.selected === comparison.target
                    : comparison.selectedSide === 'target'
                }
                onClick={() => comparison.onSelect(comparison.target, 'target')}
              >
                After
              </Button>
              {comparison.selected !== undefined && (
                <Button variant="outline" size="sm" onClick={() => comparison.onSelect(undefined)}>
                  Active map
                </Button>
              )}
              {comparison.open && comparison.architecture && (
                <ArchitectureChanges pair={comparison.architecture} />
              )}
            </details>
          )}
          {sessionAction}
        </>
      }
    />
  );
}

const uncertainty = {
  'insufficient-coverage': 'Coverage is incomplete',
  'insufficient-evidence': 'Matching evidence is insufficient',
  'ambiguous-correspondence': 'More than one element matches',
};

const relationshipVerbs = {
  StructuralPart: 'contains',
  Declares: 'declares',
  DependsOn: 'depends on',
  ExposesOperation: 'exposes',
  ImplementedBy: 'is implemented by',
};

function describeRelationship(
  side: 'Before' | 'After',
  relationship: { kind: keyof typeof relationshipVerbs; sourceId: string; targetId: string },
  labels: ReadonlyMap<string, string>,
) {
  const source = labels.get(relationship.sourceId) ?? 'Endpoint label unavailable';
  const target = labels.get(relationship.targetId) ?? 'Endpoint label unavailable';
  return `${side} · ${source} ${relationshipVerbs[relationship.kind]} ${target}`;
}

function ArchitectureRelationships({ pair }: { readonly pair: WorkspaceArchitecturePair }) {
  const baseline = new Map(pair.relationshipLabels?.baseline.map(({ id, label }) => [id, label]));
  const target = new Map(pair.relationshipLabels?.target.map(({ id, label }) => [id, label]));
  return (
    <>
      {pair.relationshipChanges.length > 0 && (
        <ul aria-label="Relationship changes">
          {pair.relationshipChanges.map((change) => {
            const before = 'before' in change ? change.before : undefined;
            const after = 'after' in change ? change.after : undefined;
            const description = [
              before && describeRelationship('Before', before, baseline),
              after && describeRelationship('After', after, target),
              humanize(change.kind),
              change.kind === 'undetermined' ? uncertainty[change.reason] : undefined,
            ];
            return (
              <li key={JSON.stringify([change.kind, before?.id, after?.id])}>
                {description.filter(Boolean).join(' · ')}
              </li>
            );
          })}
        </ul>
      )}
      {pair.changedRelationshipCount > pair.relationshipChanges.length && (
        <p>
          Showing {pair.relationshipChanges.length} of {pair.changedRelationshipCount} relationship
          changes.
        </p>
      )}
    </>
  );
}

function ArchitectureChanges({ pair }: { readonly pair: WorkspaceArchitecturePair }) {
  const purpose = {
    'branch-landing': 'Branch landing',
    'pull-request-contribution': 'Pull request contribution',
    'same-revision-correction': 'Analysis correction',
  }[pair.purpose.kind];
  const coverage = [
    ['Before', pair.baselineCoverage],
    ['After', pair.targetCoverage],
  ] as const;
  return (
    <section aria-label="Architecture changes" tabIndex={0}>
      <p>{purpose}</p>
      {pair.nature === 'same-revision-knowledge' && <p>Knowledge changed at the same revision.</p>}
      {pair.outcome === 'incompatible' ? (
        <p role="status">The snapshot analysis versions are incompatible.</p>
      ) : pair.outcome === 'work-limited' ? (
        <p role="status">The comparison reached its work limit.</p>
      ) : (
        <>
          <p>
            {pair.subjectCount} element observations and {pair.relationshipCount} relationship
            observations.
          </p>
          {coverage.map(([side, { completeKinds, completePredicates }]) => {
            const complete = [...completeKinds, ...completePredicates].map((item) =>
              humanize(item).toLowerCase(),
            );
            return (
              <p key={side}>
                {complete.length === 0
                  ? `${side} coverage is unconfirmed.`
                  : `${side} has complete coverage for ${complete.join(', ')}.`}
              </p>
            );
          })}
          {pair.subjectChanges.length > 0 && (
            <ul aria-label="Element changes">
              {pair.subjectChanges.map(({ kind, before, after, reason }) => (
                <li key={JSON.stringify([kind, before?.id, after?.id])}>
                  {[
                    after?.label ?? before?.label ?? 'Element',
                    kind === 'source-only' ? 'Source changed' : humanize(kind),
                    kind === 'source-only' ? 'Behavior undetermined' : undefined,
                    kind === 'undetermined' && reason !== undefined
                      ? uncertainty[reason]
                      : undefined,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </li>
              ))}
            </ul>
          )}
          {pair.changedSubjectCount > pair.subjectChanges.length && (
            <p>
              Showing {pair.subjectChanges.length} of {pair.changedSubjectCount} element changes.
            </p>
          )}
          <ArchitectureRelationships pair={pair} />
        </>
      )}
    </section>
  );
}
