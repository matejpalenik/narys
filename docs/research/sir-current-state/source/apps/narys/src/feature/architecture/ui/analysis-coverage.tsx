'use client';

import { ChevronDown, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../../../ui/primitives/button';
import { Badge } from '../../../ui/primitives/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../ui/primitives/card';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../ui/primitives/collapsible';
import type { RepositoryAnalysisView, WorkspaceReadResult } from '../view-contract';

type CoveragePage = NonNullable<WorkspaceReadResult['coveragePaths']>;

/** Reads paths attached to one authorized coverage reason at the accepted revision. */
export type ReadCoveragePaths = (
  commit: string,
  groupId: string,
  signal: AbortSignal,
  cursor?: string,
) => Promise<CoveragePage>;

function CoverageMembers({
  revision,
  group,
  analysis,
  read,
}: {
  readonly revision: string;
  readonly group: string;
  readonly analysis: RepositoryAnalysisView;
  readonly read: ReadCoveragePaths;
}) {
  const [pages, setPages] = useState<readonly CoveragePage[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const request = new AbortController();
    void read(revision, group, request.signal, cursor).then(
      (page) => {
        if (!request.signal.aborted) setPages((existing) => [...existing, page]);
      },
      () => {
        if (!request.signal.aborted) setFailed(true);
      },
    );
    return () => request.abort();
  }, [revision, group, read, cursor]);
  const next = pages.at(-1)?.nextCursor;
  return (
    <>
      {failed && <p role="status">Affected paths could not be loaded.</p>}
      {pages.length === 0 && !failed && <p role="status">Loading affected paths…</p>}
      <ul>
        {pages
          .flatMap(({ entries }) => entries)
          .map((entry) => (
            <li key={entry.id}>
              <Button asChild size="sm" variant="link">
                <a
                  href={`${analysis.sourceUrl}/blob/${revision}/${entry.sourcePath}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {entry.path}
                </a>
              </Button>
            </li>
          ))}
      </ul>
      {next && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={next === cursor}
          onClick={() => setCursor(next)}
        >
          Load more affected paths
        </Button>
      )}
    </>
  );
}

/** Supplies the same configured-scope reason in index and first-map coverage. */
export function onboardingCoverageReason(
  reason: string | null,
): { readonly label: string; readonly detail: string } | undefined {
  switch (reason) {
    case 'managed-usage-blocked':
    case 'managed-destination-waiting':
      return {
        label: 'Managed provider limit reached',
        detail: 'Check project usage or billing in OpenAI.',
      };
    case 'managed-container-failed':
      return {
        label: 'Managed environment failed',
        detail: 'The worker could not resume the hosted environment for this scope.',
      };
    case 'managed-reservation-uncertain':
    case 'managed-submission-uncertain':
      return {
        label: 'Managed request could not be confirmed',
        detail: 'The worker retained the request without starting a duplicate.',
      };
    case 'configuration-invalid':
      return {
        label: 'Invalid configuration',
        detail: 'Check the pinned narys.toml. Files remains available.',
      };
    case 'policy-unreadable':
      return {
        label: 'Configuration unreadable',
        detail: 'The worker could not read this policy file at the pinned revision.',
      };
    case 'configured-directory-unavailable':
      return {
        label: 'Configured folder unavailable',
        detail: 'This path must identify a tracked folder at the pinned revision.',
      };
    case 'no-supported-project':
      return {
        label: 'No supported project found',
        detail: 'The worker found no compatible configuration in this folder.',
      };
    case 'no-eligible-projects':
      return {
        label: 'No eligible projects',
        detail: 'Files remains available for the pinned revision.',
      };
    case 'policy-reindex-required':
      return {
        label: 'Scoped index required',
        detail: 'Reindex this revision with the pinned configuration before resuming extraction.',
      };
    case 'legacy-plan-requires-restart':
      return {
        label: 'Analysis needs a restart',
        detail: 'The saved investigation uses an earlier plan. Its recorded results were retained.',
      };
    case 'outside-typescript-project':
      return {
        label: 'Outside TypeScript project',
        detail: 'These files were outside the compiler project.',
      };
    case 'missing-build-context':
      return {
        label: 'Missing build context',
        detail: 'Some imports could not be resolved by the TypeScript compiler.',
      };
    case 'source-file-limit':
      return {
        label: 'File exceeds investigation limit',
        detail: 'The file is available in Files.',
      };
    case 'source-unavailable':
      return {
        label: 'Source unavailable to the worker',
        detail: 'The tracked path remains in Files.',
      };
    case 'scope-unexamined':
      return {
        label: 'Investigation unexamined',
        detail: 'The semantic investigation did not examine these inputs.',
      };
    case 'no-analysis-progress':
      return {
        label: 'No further analysis progress',
        detail: 'Analysis ended after a continuation left the same source or proof outstanding.',
      };
    case 'source-stage-unconfirmed':
      return {
        label: 'Source upload unconfirmed',
        detail: 'The managed environment could not confirm the interrupted upload.',
      };
    case 'incomplete-source-proof':
      return {
        label: 'Unresolved evidence',
        detail: 'Some proposed findings could not be established from the pinned source.',
      };
    case 'missing-evidence-role':
      return {
        label: 'Incomplete endpoint evidence',
        detail: 'A proposed relationship lacked a required citation for an endpoint or binding.',
      };
    case 'binding-target-unresolved':
      return {
        label: 'Unresolved evidence',
        detail: 'No target declaration was verified for this call.',
      };
    case 'investigation-limitation-unlocalized':
      return {
        label: 'Unresolved evidence',
        detail: 'The investigation reported a limitation without identifying a path.',
      };
    case null:
    default:
      return undefined;
  }
}

/** Discloses the failure or gap beside the pinned revision without changing the map viewport. */
export function AnalysisCoverage({
  analysis,
  readCoverage,
}: {
  readonly analysis: RepositoryAnalysisView;
  readonly readCoverage?: ReadCoveragePaths | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState<string>();
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useId();
  const map = analysis.firstMap;
  if (!map || map.status === 'available') return null;
  const unavailable = map.status === 'unavailable';
  const pending = map.status === 'pending';
  const details = unavailable
    ? map.scopes
    : map.scopes.filter((scope) => scope.status !== 'checked');
  return (
    <Collapsible
      className="repository-first-map-coverage"
      open={open}
      onOpenChange={setOpen}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }}
    >
      <CollapsibleTrigger asChild>
        <Button ref={trigger} type="button" variant="outline" size="sm">
          <TriangleAlert aria-hidden="true" data-icon="inline-start" />
          {unavailable
            ? 'View failure details'
            : pending
              ? 'Analysis coverage'
              : 'Partial coverage'}
          <ChevronDown aria-hidden="true" data-icon="inline-end" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="repository-first-map-coverage-panel">
        <Card role="region" aria-labelledby={heading}>
          <CardHeader>
            <CardTitle>
              <h2 id={heading}>{unavailable ? 'Analysis details' : 'Coverage details'}</h2>
            </CardTitle>
            <CardDescription>
              Revision <code>{analysis.commit.slice(0, 7)}</code>
            </CardDescription>
          </CardHeader>
          <CardContent>
            {details.length === 0 ? (
              <p>
                {pending
                  ? 'Semantic analysis is in progress.'
                  : 'No architecture findings passed verification.'}
              </p>
            ) : (
              <dl>
                {details.map((scope) => (
                  <div key={scope.id}>
                    <dt>{scope.label === '.' ? 'Repository root' : scope.label}</dt>
                    <dd>
                      <p>
                        {scope.phase === 'index'
                          ? 'TypeScript indexing'
                          : scope.phase === 'selection'
                            ? 'Ontology selection'
                            : scope.phase === 'verification'
                              ? 'Evidence verification'
                              : 'Semantic extraction'}
                      </p>
                      <Badge variant="outline">
                        {onboardingCoverageReason(scope.reason)?.label ??
                          (scope.reason === 'excluded-by-narysignore'
                            ? 'Excluded by .narysignore'
                            : scope.status === 'checked'
                              ? 'No findings verified'
                              : scope.status === 'unsupported'
                                ? 'Unsupported language'
                                : scope.status === 'queued' || scope.status === 'running'
                                  ? 'Pending'
                                  : scope.status === 'failed'
                                    ? 'Failed'
                                    : scope.status === 'unresolved'
                                      ? 'Unresolved evidence'
                                      : 'Unexamined')}
                      </Badge>
                      <p>
                        {onboardingCoverageReason(scope.reason)?.detail ??
                          (scope.reportedReason ? scope.reason : null) ??
                          (scope.reason === 'excluded-by-narysignore'
                            ? 'Source is available in Files.'
                            : scope.status === 'checked'
                              ? 'The checked source did not support an architecture finding.'
                              : scope.status === 'unsupported'
                                ? 'Source is available in Files. This language is outside semantic coverage.'
                                : scope.reason === 'source-bundle-limit'
                                  ? 'Only part of this source scope fit the current analysis budget.'
                                  : scope.reason === 'missing-build-context'
                                    ? 'Some links could not be resolved from the indexed project.'
                                    : scope.reason === 'scope-deadline'
                                      ? 'Architecture analysis did not finish in time.'
                                      : scope.status === 'failed'
                                        ? `The ${scope.phase} phase did not complete successfully.`
                                        : scope.status === 'queued' || scope.status === 'running'
                                          ? 'Semantic investigation is pending.'
                                          : scope.status === 'unresolved'
                                            ? 'Some proposed findings could not be established from the pinned source.'
                                            : 'Source is available in Files. This scope could not be examined.')}
                      </p>
                      {readCoverage && scope.pathCount !== undefined && scope.pathCount > 0 && (
                        <>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-expanded={group === scope.id}
                            onClick={() => setGroup(group === scope.id ? undefined : scope.id)}
                          >
                            {scope.pathCount}{' '}
                            {scope.pathCount === 1 ? 'affected path' : 'affected paths'}
                          </Button>
                          {group === scope.id && (
                            <CoverageMembers
                              key={`${analysis.commit}/${scope.id}`}
                              revision={analysis.commit}
                              group={scope.id}
                              analysis={analysis}
                              read={readCoverage}
                            />
                          )}
                        </>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </CardContent>
        </Card>
      </CollapsibleContent>
    </Collapsible>
  );
}
