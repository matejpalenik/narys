'use client';

import { useEffect, useState, useRef } from 'react';
import { ArrowRight, GitBranch, BookMarked } from 'lucide-react';
import { Button } from '#components/button';
import {
  Combobox,
  ComboboxInput,
  ComboboxContent,
  ComboboxList,
  ComboboxItem,
  ComboboxEmpty,
} from '#components/combobox';
import { Field, FieldLabel, FieldGroup } from '#components/field';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from '#components/select';
import { Spinner } from '#components/spinner';

type Repository = {
  readonly repositoryId: string;
  readonly fullName: string;
  readonly defaultBranch: string;
};
export type SetupTarget =
  | { readonly kind: 'picker' }
  | { readonly kind: 'configured'; readonly repositoryId: string; readonly branch?: string };
export type SetupSelection =
  | { readonly repositoryId: string; readonly branch: string }
  | { readonly branch: string }
  | { readonly path: '.' };
export interface SetupSource {
  repositories(signal: AbortSignal): Promise<readonly Repository[]>;
  branches(repositoryId: string, signal: AbortSignal): Promise<readonly string[]>;
  submit(selection: SetupSelection): Promise<string | undefined>;
}

type SetupProps = {
  source: SetupSource;
  target: SetupTarget;
  onAccepted: (revision: string | undefined) => void;
};
export function RepositorySetup({ source, target, onAccepted }: SetupProps) {
  const [attempt, setAttempt] = useState(0);
  return (
    <SetupForm
      key={attempt}
      source={source}
      onAccepted={onAccepted}
      target={target}
      refresh={() => setAttempt((a) => a + 1)}
    />
  );
}

function SetupForm({ source, target, refresh, onAccepted }: SetupProps & { refresh: () => void }) {
  const [repositories, setRepositories] = useState<readonly Repository[]>();
  const [selected, setSelected] = useState<Repository>();
  const [branches, setBranches] = useState<readonly string[]>();
  const [branch, setBranch] = useState<string | null>(null);
  const [problem, setProblem] = useState<string>();
  const [saving, setSaving] = useState(false);
  const submitted = useRef(false);
  const picker = target.kind === 'picker';
  useEffect(() => {
    if (!picker) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        if (selected) {
          const names = await source.branches(selected.repositoryId, signal);
          if (signal.aborted) return;
          setBranches(names);
          if (names.includes(selected.defaultBranch)) setBranch(selected.defaultBranch);
        } else {
          const choices = await source.repositories(signal);
          if (!signal.aborted) setRepositories(choices);
        }
      } catch {
        if (!signal.aborted)
          setProblem('Could not load choices from GitHub. Check your access or try again.');
      }
    }
    void load();
    return () => controller.abort();
  }, [picker, source, selected]);
  const issue =
    problem ??
    (repositories?.length === 0
      ? 'No repositories are available. Check which repositories the GitHub App can access.'
      : branches?.length === 0
        ? 'No branches are available for this repository.'
        : undefined);
  const selection: SetupSelection | undefined =
    target.kind === 'configured'
      ? target.branch
        ? { branch: target.branch }
        : { path: '.' }
      : selected && branch && branches?.includes(branch)
        ? { repositoryId: selected.repositoryId, branch }
        : undefined;
  async function submit() {
    if (!selection || issue || submitted.current) return;
    submitted.current = true;
    setSaving(true);
    try {
      onAccepted(await source.submit(selection));
    } catch {
      setProblem(
        'Setup could not be confirmed. Reload the page to check for an existing analysis or refresh your choices.',
      );
      setSaving(false);
      submitted.current = false;
    }
  }
  return (
    <div className="flex w-full min-w-0 flex-col gap-6">
      <div className="grid gap-2">
        <h2 className="text-xl font-semibold">Connect a GitHub repository</h2>
        <p className="text-sm text-muted-foreground">
          This workspace tracks one repository and branch. You’ll need a new workspace to change
          them later.
        </p>
      </div>
      {picker ? (
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="repository">
              <BookMarked aria-hidden="true" />
              Repository
            </FieldLabel>
            <Combobox
              value={selected?.repositoryId ?? null}
              disabled={saving || !repositories?.length}
              onValueChange={(id) => {
                if (id === selected?.repositoryId) return;
                setBranch(null);
                setBranches(undefined);
                setProblem(undefined);
                setSelected(repositories?.find((repo) => repo.repositoryId === id));
              }}
            >
              <ComboboxInput
                id="repository"
                className="w-full"
                aria-label="Repository"
                placeholder={
                  repositories || issue ? 'Search repositories' : 'Loading repositories…'
                }
              />
              <ComboboxContent>
                <ComboboxEmpty>No matching repositories</ComboboxEmpty>
                <ComboboxList>
                  {repositories?.map((repo) => (
                    <ComboboxItem
                      key={repo.repositoryId}
                      value={repo.repositoryId}
                      label={repo.fullName}
                    >
                      <span className="truncate">{repo.fullName}</span>
                    </ComboboxItem>
                  ))}
                </ComboboxList>
              </ComboboxContent>
            </Combobox>
          </Field>
          <Field>
            <FieldLabel htmlFor="branch">
              <GitBranch aria-hidden="true" />
              Branch
            </FieldLabel>
            <Select disabled={saving || !branches?.length} value={branch} onValueChange={setBranch}>
              <SelectTrigger id="branch" className="w-full" aria-label="Branch">
                <SelectValue
                  placeholder={
                    selected && !branches && !issue ? 'Loading branches…' : 'Choose a branch'
                  }
                />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {branches?.map((name) => (
                    <SelectItem key={name} value={name}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        </FieldGroup>
      ) : (
        <p className="break-all font-mono text-sm">
          {target.repositoryId} · {target.branch ?? 'Default branch'}
        </p>
      )}
      <div className="grid gap-3">
        <p className="text-xs text-muted-foreground">
          Analysis sends eligible source to the configured AI provider. The map stays private to
          this workspace.
        </p>
        {issue && (
          <div role="alert" className="text-sm">
            {issue}
          </div>
        )}
        {issue && (
          <Button variant="outline" onClick={refresh}>
            Refresh choices
          </Button>
        )}
        <Button
          disabled={!selection || !!issue || saving}
          aria-busy={saving}
          onClick={() => void submit()}
        >
          {saving ? (
            <>
              <Spinner />
              Starting analysis…
            </>
          ) : (
            <>
              Build architecture map <ArrowRight />
            </>
          )}
        </Button>
      </div>
    </div>
  );
}

export function AnalysisStatus({
  state,
  retry,
  revision,
}: {
  state: 'loading' | 'pending' | 'failed' | 'unavailable';
  retry: () => void;
  revision?: string;
}) {
  const busy = state === 'pending' || state === 'loading';
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (state !== 'loading' && document.activeElement === document.body)
      heading.current?.focus({ preventScroll: true });
  }, [state]);
  return (
    <div className="grid gap-3">
      <div role={busy ? 'status' : 'alert'} className="grid gap-2">
        <h2
          tabIndex={-1}
          ref={heading}
          className="flex items-center gap-2 text-lg font-semibold outline-none"
        >
          {busy && <Spinner aria-hidden="true" />}
          {state === 'loading'
            ? 'Opening architecture map…'
            : state === 'pending'
              ? 'Analysis pending'
              : state === 'failed'
                ? 'Analysis did not produce a map'
                : 'Workspace unavailable'}
        </h2>
        {revision && <p className="font-mono text-xs">Commit {revision.slice(0, 8)}</p>}
        <p className="text-sm text-muted-foreground">
          {state === 'pending'
            ? 'This page updates automatically. You can close it and return while the worker builds the map.'
            : state === 'failed'
              ? 'The worker could not publish this analysis. Check the worker result before trying again.'
              : state === 'unavailable'
                ? 'Check your access and the workspace configuration.'
                : null}
        </p>
      </div>
      {state !== 'loading' && (
        <Button className="justify-self-start" variant="outline" onClick={retry}>
          {busy ? 'Check now' : 'Refresh workspace'}
        </Button>
      )}
    </div>
  );
}
