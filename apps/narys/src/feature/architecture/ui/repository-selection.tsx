'use client';

import { ArrowRight, FolderGit2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../../../ui/primitives/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '../../../ui/primitives/card';
import { NativeSelect, NativeSelectOption } from '../../../ui/primitives/native-select';
import type { RepositoryChoice } from '../repository-selection-contract';
import { CodeMap, type ReadRepositoryFiles } from './code-map';
import { WorkspaceProjectBar } from './workspace-project-bar';

const emptyFiles: ReadRepositoryFiles = () => Promise.resolve({ entries: [], nextCursor: null });
const fieldClass = 'grid gap-1.5 [&_[data-slot=native-select-wrapper]]:w-full';

/** The current choices and actions supplied by the workspace or a Storybook fixture. */
interface RepositorySelectionProps {
  readonly repositories: readonly RepositoryChoice[] | undefined;
  readonly repository: RepositoryChoice | undefined;
  readonly branches: readonly string[] | undefined;
  readonly branch: string;
  readonly chooseRepository: (id: string) => void;
  readonly chooseBranch: (branch: string) => void;
  readonly confirm: () => void;
  readonly confirming?: boolean;
  readonly retryRepositories?: (() => void) | undefined;
  readonly retryBranches?: (() => void) | undefined;
  readonly message?: string | undefined;
  readonly sessionAction?: ReactNode;
}

/** Lets a maintainer select one GitHub repository and tracked branch. */
export function RepositorySelection({
  repositories,
  repository,
  branches,
  branch,
  chooseRepository,
  chooseBranch,
  confirm,
  confirming,
  retryRepositories,
  retryBranches,
  message,
  sessionAction,
}: RepositorySelectionProps) {
  const loadingRepositories = repositories === undefined && retryRepositories === undefined;
  const loadingBranches =
    repository !== undefined && branches === undefined && retryBranches === undefined;
  const canStart = repository !== undefined && branches?.includes(branch) && !confirming;
  return (
    <main
      className="narys repository-onboarding"
      data-direction="light"
      data-look="carbon"
      data-schematic
      aria-labelledby="repository-selection-title"
    >
      <WorkspaceProjectBar actions={sessionAction} />
      <div className="repository-onboarding-layout">
        <CodeMap readFiles={emptyFiles} />
        <div className="repository-onboarding-stage">
          <Card className="repository-onboarding-card">
            <CardHeader>
              <div className="repository-onboarding-symbol" aria-hidden="true">
                <FolderGit2 size={21} />
              </div>
              <CardTitle>
                <h1 id="repository-selection-title">Connect a repository</h1>
              </CardTitle>
              <CardDescription>
                {repositories?.length === 0
                  ? 'No repositories are available through the Narys GitHub App.'
                  : 'Choose the GitHub repository and branch to map.'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                id="repository-selection-form"
                className="grid gap-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (canStart) confirm();
                }}
              >
                <div className={fieldClass}>
                  <label htmlFor="repository-choice" className="text-sm font-medium">
                    Repository
                  </label>
                  <NativeSelect
                    id="repository-choice"
                    value={repository?.repositoryId ?? ''}
                    disabled={!repositories?.length || confirming}
                    onChange={(event) => chooseRepository(event.currentTarget.value)}
                  >
                    <NativeSelectOption value="" disabled>
                      {loadingRepositories ? 'Loading repositories…' : 'Choose a repository'}
                    </NativeSelectOption>
                    {repositories?.map(({ repositoryId, fullName }) => (
                      <NativeSelectOption key={repositoryId} value={repositoryId}>
                        {fullName}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                  {retryRepositories && (
                    <div className="flex flex-wrap items-center gap-2">
                      {!message && repositories === undefined && (
                        <span role="alert">Couldn’t load repositories.</span>
                      )}
                      <Button type="button" variant="outline" size="sm" onClick={retryRepositories}>
                        Refresh repositories
                      </Button>
                    </div>
                  )}
                  {repositories?.length === 0 && !retryRepositories && (
                    <p role="status" className="sr-only">
                      No repositories are available.
                    </p>
                  )}
                  {loadingRepositories && (
                    <p role="status" className="sr-only">
                      Loading repositories.
                    </p>
                  )}
                </div>
                <div className={fieldClass}>
                  <label htmlFor="branch-choice" className="text-sm font-medium">
                    Tracked branch
                  </label>
                  <NativeSelect
                    id="branch-choice"
                    value={branches?.includes(branch) ? branch : ''}
                    disabled={!branches?.length || confirming}
                    aria-describedby={repository === undefined ? 'branch-instruction' : undefined}
                    onChange={(event) => chooseBranch(event.currentTarget.value)}
                  >
                    <NativeSelectOption value="" disabled>
                      {loadingBranches ? 'Loading branches…' : 'Choose a branch'}
                    </NativeSelectOption>
                    {branches?.map((name) => (
                      <NativeSelectOption key={name} value={name}>
                        {name === repository?.defaultBranch ? `${name} (default)` : name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                  {repository === undefined && (
                    <span id="branch-instruction" className="sr-only">
                      Choose a repository to load its branches.
                    </span>
                  )}
                  {loadingBranches && (
                    <span className="sr-only" role="status">
                      Loading branches.
                    </span>
                  )}
                  {branches?.length === 0 && (
                    <span role="status">This repository has no branches to map.</span>
                  )}
                  {retryBranches && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span role="alert">Couldn’t load branches.</span>
                      <Button type="button" variant="outline" size="sm" onClick={retryBranches}>
                        Retry branches
                      </Button>
                    </div>
                  )}
                </div>
                {message && <p role="alert">{message}</p>}
              </form>
            </CardContent>
            <CardFooter>
              <Button type="submit" form="repository-selection-form" disabled={!canStart}>
                {confirming ? 'Starting mapping…' : 'Build architecture map'}
                <ArrowRight data-icon="inline-end" aria-hidden="true" />
              </Button>
            </CardFooter>
          </Card>
        </div>
      </div>
    </main>
  );
}
