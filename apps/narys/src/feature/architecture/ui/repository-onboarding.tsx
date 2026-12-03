'use client';

import { ArrowLeft, ArrowRight, Check, FolderGit2, GitBranch, Layers3 } from 'lucide-react';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { Badge } from '../../../ui/primitives/badge';
import { Button } from '../../../ui/primitives/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '../../../ui/primitives/card';
import {
  AnalysisCoverage,
  onboardingCoverageReason,
  type ReadCoveragePaths,
} from './analysis-coverage';
import type { RepositoryAnalysisView } from '../view-contract';
import { CodeMap, type ReadRepositoryFiles } from './code-map';
import { WorkspaceProjectBar } from './workspace-project-bar';

/** The approved repository onboarding states and their authorized actions. */
export interface RepositoryOnboardingProps {
  readonly repository: string;
  readonly branch: string;
  readonly analysis?: RepositoryAnalysisView | undefined;
  readonly onConfirm?: (() => void) | undefined;
  readonly confirming?: boolean | undefined;
  readonly message?: string | undefined;
  readonly sessionAction?: ReactNode;
  readonly readFiles: ReadRepositoryFiles;
  readonly readCoverage?: ReadCoveragePaths | undefined;
  readonly components?: ReactNode;
  readonly map?: ReactNode;
}

/** Renders confirmation, background progress, and the same pinned Files view on return. */
export function RepositoryOnboarding({
  repository,
  branch,
  analysis,
  onConfirm,
  confirming,
  message,
  sessionAction,
  readFiles,
  readCoverage,
  components,
  map,
}: RepositoryOnboardingProps) {
  const [away, setAway] = useState(false);
  const shouldFocus = useRef(false);
  const focusAfterConfirmation = useRef(false);
  const confirmationButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const workspace = useRef<HTMLElement>(null);
  const accepted = analysis !== undefined;
  const filesReady = Boolean(analysis?.filesReady);
  const revision = analysis?.commit.slice(0, 7);
  const retrying = analysis?.status === 'failed';
  const progress = retrying
    ? filesReady
      ? 'TypeScript indexing will retry'
      : 'Repository indexing will retry'
    : filesReady
      ? analysis?.status === 'checked' && analysis.firstMap?.status !== 'pending'
        ? 'Files ready'
        : 'Analyzing architecture'
      : 'Indexing repository';
  const unavailable = analysis?.firstMap?.status === 'unavailable';
  const mapAvailable = map !== undefined && analysis?.firstMap?.publicationId != null;
  const title = away
    ? 'Workspaces'
    : analysis === undefined
      ? 'Confirm repository'
      : unavailable
        ? 'Architecture map unavailable'
        : progress;
  const gaps = analysis?.coverage.filter(({ status }) => status !== 'checked').length ?? 0;
  let announcement = analysis === undefined ? '' : `${progress} at ${revision}.`;
  if (analysis?.status === 'checked') {
    const coverage = gaps === 1 ? '1 coverage gap.' : `${gaps} coverage gaps.`;
    announcement = `TypeScript indexing complete at ${revision}. ${coverage}`;
  } else if (filesReady && !retrying) {
    announcement = `Files are ready at ${revision}. TypeScript indexing is in progress.`;
  }

  if (analysis?.firstMap?.status === 'pending')
    announcement = `Analyzing architecture at ${revision}.`;
  if (analysis?.firstMap?.status === 'partial')
    announcement = `Map available with partial coverage at ${revision}.`;
  if (analysis?.firstMap?.status === 'available') announcement = `Map available at ${revision}.`;
  if (unavailable)
    announcement = `Architecture map unavailable at ${revision}. Files are available.`;

  useLayoutEffect(() => {
    if (shouldFocus.current) {
      shouldFocus.current = false;
      const destination = mapAvailable && !away ? workspace.current : heading.current;
      destination?.focus({ preventScroll: true });
    }
    if (!focusAfterConfirmation.current) return;
    if (accepted && document.activeElement === document.body) {
      heading.current?.focus({ preventScroll: true });
    }
    if (accepted || (!confirming && message)) focusAfterConfirmation.current = false;
  }, [accepted, away, confirming, mapAvailable, message]);

  function goToWorkspaces(next: boolean): void {
    shouldFocus.current = true;
    setAway(next);
  }

  return (
    <main
      ref={workspace}
      tabIndex={mapAvailable && !away ? -1 : undefined}
      className="narys repository-onboarding"
      data-direction="light"
      data-look="carbon"
      data-schematic
      aria-labelledby={mapAvailable && !away ? undefined : 'repository-onboarding-title'}
      aria-label={mapAvailable && !away ? 'Repository architecture' : undefined}
    >
      <WorkspaceProjectBar
        repository={away ? undefined : repository}
        branch={!away && analysis ? analysis.branch : undefined}
        actions={
          <>
            {!away && analysis && (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => goToWorkspaces(true)}
                >
                  <ArrowLeft size={15} aria-hidden="true" /> Workspaces
                </Button>
                <AnalysisCoverage analysis={analysis} readCoverage={readCoverage} />
                <Button asChild variant="outline" size="sm" className="repository-pinned-source">
                  <a
                    href={`${analysis.sourceUrl}/tree/${analysis.commit}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Source at {revision}
                  </a>
                </Button>
              </>
            )}
            {sessionAction}
          </>
        }
      />
      <p className="sr-only" role="status">
        {announcement}
      </p>
      <div className="repository-onboarding-layout" data-away={away || undefined}>
        {!away && (
          <CodeMap
            analysis={analysis}
            readFiles={readFiles}
            components={mapAvailable ? components : undefined}
          />
        )}
        {!away && mapAvailable ? (
          map
        ) : (
          <div className="repository-onboarding-stage">
            <Card className="repository-onboarding-card">
              <CardHeader>
                <div className="repository-onboarding-symbol" aria-hidden="true">
                  {away || !analysis ? <FolderGit2 size={21} /> : <Layers3 size={21} />}
                </div>
                <CardTitle>
                  <h1 ref={heading} id="repository-onboarding-title" tabIndex={-1}>
                    {title}
                  </h1>
                </CardTitle>
                {!away && (
                  <CardDescription>
                    {!analysis
                      ? 'Build an architecture map of the entire repository.'
                      : unavailable
                        ? `No architecture findings were verified at ${revision}. Use Files in the Code map to browse the repository.`
                        : retrying
                          ? filesReady
                            ? 'Files are available at the accepted revision. TypeScript indexing will retry automatically.'
                            : 'The inventory could not be completed. Narys will retry at the accepted revision.'
                          : filesReady
                            ? 'Browse the tracked files at the accepted revision.'
                            : 'You can leave this workspace and return while Narys indexes the repository.'}
                  </CardDescription>
                )}
              </CardHeader>
              <CardContent>
                {away ? (
                  <Button
                    variant="outline"
                    className="repository-onboarding-entry"
                    aria-label={`Open workspace for ${repository}`}
                    onClick={() => goToWorkspaces(false)}
                  >
                    <FolderGit2 size={16} aria-hidden="true" />
                    <span>
                      <strong>{repository}</strong>
                      <small>
                        {analysis?.branch} · {revision}
                      </small>
                    </span>
                    <Badge variant={filesReady ? 'secondary' : 'outline'}>
                      {filesReady ? 'Files ready' : retrying ? 'Waiting to retry' : 'Indexing'}
                    </Badge>
                    <ArrowRight size={16} aria-hidden="true" />
                  </Button>
                ) : (
                  <dl className="repository-onboarding-details">
                    {analysis === undefined ? (
                      <>
                        <div>
                          <dt>Repository</dt>
                          <dd>{repository}</dd>
                        </div>
                        <div>
                          <dt>Tracked branch</dt>
                          <dd>
                            <GitBranch size={14} aria-hidden="true" /> <code>{branch}</code>
                          </dd>
                        </div>
                      </>
                    ) : (
                      <>
                        <div>
                          <dt>Files</dt>
                          <dd>
                            {filesReady ? (
                              <Badge variant="secondary">
                                <Check size={13} aria-hidden="true" /> Ready
                              </Badge>
                            ) : (
                              <Badge variant="outline">
                                {retrying ? 'Waiting to retry' : 'Indexing'}
                              </Badge>
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt>Components</dt>
                          <dd>
                            <Badge variant="outline">
                              {unavailable
                                ? 'Unavailable'
                                : filesReady
                                  ? 'Pending analysis'
                                  : 'Waiting for index'}
                            </Badge>
                          </dd>
                        </div>
                      </>
                    )}
                  </dl>
                )}
                {!away && analysis && analysis.coverage.length > 0 && (
                  <details className="repository-index-coverage">
                    <summary>Index coverage</summary>
                    <ul>
                      {analysis.coverage.map(({ project, status, reason }) => (
                        <li key={`${project}:${status}:${reason ?? ''}`}>
                          <strong>{project === '.' ? 'Repository root' : project}</strong>
                          <span>{coverageLabel(status, reason)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {message && (
                  <p role="status" className="repository-onboarding-message">
                    {message}
                  </p>
                )}
              </CardContent>
              {!analysis && onConfirm && (
                <CardFooter>
                  <Button
                    ref={confirmationButton}
                    type="button"
                    onClick={() => {
                      focusAfterConfirmation.current =
                        document.activeElement === confirmationButton.current;
                      onConfirm();
                    }}
                    disabled={confirming}
                  >
                    {confirming ? 'Starting…' : 'Build architecture map'}{' '}
                    <ArrowRight size={16} aria-hidden="true" />
                  </Button>
                </CardFooter>
              )}
            </Card>
          </div>
        )}
      </div>
    </main>
  );
}

function coverageLabel(status: string, reason: string | null): string {
  const configured = onboardingCoverageReason(reason);
  if (configured) return configured.label;
  switch (reason ?? '') {
    case 'missing-build-context':
      return 'Missing build context';
    case 'unsupported-language':
      return 'Unsupported language';
    case 'outside-typescript-project':
      return 'Outside TypeScript project';
    case 'excluded-by-narysignore':
      return 'Excluded by .narysignore';
    case 'index-unavailable':
      return status === 'unexamined' ? 'Not examined · indexer unavailable' : 'Index unavailable';
    default:
      return status === 'checked' ? 'Indexed' : 'Not examined';
  }
}
