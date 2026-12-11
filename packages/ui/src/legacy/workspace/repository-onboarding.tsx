'use client';

import { ArrowLeft, ArrowRight, Check, FolderGit2, GitBranch, Layers3 } from 'lucide-react';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { Badge } from '../components/badge';
import { Button } from '../components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '../components/card';
import { CodeMap, type PinnedFileRevision, type ReadRepositoryFiles } from './code-map';
import { WorkspaceProjectBar } from './workspace-project-bar';

/** Progress shown while a repository inventory and compiler analysis are prepared. */
export interface RepositoryOnboardingAnalysis extends PinnedFileRevision {
  readonly branch: string;
  readonly status: 'queued' | 'running' | 'checked' | 'failed';
  readonly coverage: readonly {
    readonly project: string;
    readonly status: string;
    readonly reason: string | null;
  }[];
}

/** The approved repository onboarding states and their authorized actions. */
export interface RepositoryOnboardingProps {
  readonly repository: string;
  readonly branch: string;
  readonly analysis?: RepositoryOnboardingAnalysis | undefined;
  readonly onConfirm?: (() => void) | undefined;
  readonly confirming?: boolean | undefined;
  readonly message?: string | undefined;
  readonly sessionAction?: ReactNode;
  readonly readFiles: ReadRepositoryFiles;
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
}: RepositoryOnboardingProps) {
  const [away, setAway] = useState(false);
  const shouldFocus = useRef(false);
  const focusAfterConfirmation = useRef(false);
  const confirmationButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const accepted = analysis !== undefined;
  const filesReady = Boolean(analysis?.filesReady);
  const revision = analysis?.commit.slice(0, 7);
  const retrying = analysis?.status === 'failed';
  const progress = retrying
    ? filesReady
      ? 'TypeScript indexing will retry'
      : 'Repository indexing will retry'
    : filesReady
      ? analysis?.status === 'checked'
        ? 'Files ready'
        : 'Analyzing architecture'
      : 'Indexing repository';
  const title = away ? 'Workspaces' : analysis === undefined ? 'Confirm repository' : progress;
  const gaps = analysis?.coverage.filter(({ status }) => status !== 'checked').length ?? 0;
  let announcement = analysis === undefined ? '' : `${progress} at ${revision}.`;
  if (analysis?.status === 'checked') {
    const coverage = gaps === 1 ? '1 coverage gap.' : `${gaps} coverage gaps.`;
    announcement = `TypeScript indexing complete at ${revision}. ${coverage}`;
  } else if (filesReady && !retrying) {
    announcement = `Files are ready at ${revision}. TypeScript indexing is in progress.`;
  }

  useLayoutEffect(() => {
    if (shouldFocus.current) {
      shouldFocus.current = false;
      heading.current?.focus({ preventScroll: true });
    }
    if (!focusAfterConfirmation.current) return;
    if (accepted && document.activeElement === document.body) {
      heading.current?.focus({ preventScroll: true });
    }
    if (accepted || (!confirming && message)) focusAfterConfirmation.current = false;
  }, [accepted, away, confirming, message]);

  function goToWorkspaces(next: boolean): void {
    shouldFocus.current = true;
    setAway(next);
  }

  const projectBar = (
    <>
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
                <Button
                  variant="outline"
                  size="sm"
                  className="repository-pinned-source"
                  render={
                    <a
                      href={`${analysis.sourceUrl}/tree/${analysis.commit}`}
                      target="_blank"
                      rel="noreferrer"
                    />
                  }
                >
                  Source at {revision}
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
    </>
  );
  return (
    <main
      className="narys repository-onboarding"
      data-direction="light"
      data-look="carbon"
      data-schematic
      aria-labelledby="repository-onboarding-title"
    >
      {projectBar}
      <div className="repository-onboarding-layout" data-away={away || undefined}>
        {!away && <CodeMap analysis={analysis} readFiles={readFiles} />}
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
                            {filesReady ? 'Pending analysis' : 'Waiting for index'}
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
                        <span>{CoveragePresentation.label(status, reason)}</span>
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
      </div>
    </main>
  );
}

class CoveragePresentation {
  private constructor() {}

  public static label(status: string, reason: string | null): string {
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
}
