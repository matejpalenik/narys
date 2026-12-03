import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReadRepositoryFiles } from "../../../../../apps/narys/src/feature/architecture/ui/code-map";
import { RepositoryOnboarding } from "../../../../../apps/narys/src/feature/architecture/ui/repository-onboarding";
import { RepositorySelection } from "../../../../../apps/narys/src/feature/architecture/ui/repository-selection";
import "../../../../../apps/narys/src/feature/architecture/ui/repository-onboarding.css";

interface BranchFixture {
  readonly name: string;
  readonly commit: string;
}

interface RepositoryFixture {
  readonly name: string;
  readonly defaultBranch: string;
  readonly branches: readonly BranchFixture[];
  readonly files: readonly string[];
}

const repositories: readonly RepositoryFixture[] = [
  {
    name: "matejpalenik/narys",
    defaultBranch: "main",
    branches: [
      { name: "main", commit: "f262cd016389982f9e8426c2d16a8650f1e5fce7" },
      {
        name: "feat/managed-extraction-first-map",
        commit: "7fe6ce8507756c51f1b15113a30e86de2575aa6a",
      },
    ],
    files: ["README.md", "package.json"],
  },
  {
    name: "pallets/flask",
    defaultBranch: "main",
    branches: [
      { name: "main", commit: "67310ab49613be97a121053dfbbced14657b96eb" },
      { name: "3.1.x", commit: "c356c6da5f25ba70bd53448ff1d1bf6ad6967fd5" },
    ],
    files: ["README.md", "pyproject.toml"],
  },
];

type BranchState = "idle" | "loading" | "ready" | "failed";
type Selection = { readonly repository: RepositoryFixture; readonly branch: BranchFixture };
type Scenario = "choose-repository" | "repository-selected" | "branch-error" | "no-repositories";

function repositoryChoice({ name, defaultBranch }: RepositoryFixture) {
  return { repositoryId: name, fullName: name, defaultBranch };
}

/** Continues the simulated setup through the shared indexing and Files views. */
function IndexingPreview({ repository, branch }: Selection) {
  const [filesReady, setFilesReady] = useState(false);
  const screen = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    screen.current?.querySelector("h1")?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setFilesReady(true), 1700);
    return () => window.clearTimeout(timer);
  }, []);

  const readFiles: ReadRepositoryFiles = async ({ commit, parent, search }) => ({
    entries:
      commit === branch.commit && parent === undefined
        ? repository.files
            .filter((name) => name.toLowerCase().includes(search?.toLowerCase() ?? ""))
            .map((name) => ({ id: name, path: name, mode: "100644", sourcePath: name }))
        : [],
    nextCursor: null,
  });

  return (
    <div ref={screen}>
      <RepositoryOnboarding
        repository={repository.name}
        branch={branch.name}
        analysis={{
          branch: branch.name,
          commit: branch.commit,
          sourceUrl: `https://github.com/${repository.name}`,
          filesReady,
          status: filesReady ? "checked" : "running",
          coverage: [],
        }}
        readFiles={readFiles}
      />
    </div>
  );
}

/** Lets reviewers try both dropdowns using a local GitHub access fixture. */
function RepositorySelectionPreview({ scenario }: { readonly scenario: Scenario }) {
  const choices = scenario === "no-repositories" ? [] : repositories;
  const initialRepository =
    scenario === "repository-selected" || scenario === "branch-error" ? choices[0] : undefined;
  const [repository, setRepository] = useState(initialRepository);
  const [branchName, setBranchName] = useState(initialRepository?.defaultBranch ?? "");
  const [branchState, setBranchState] = useState<BranchState>(
    scenario === "branch-error" ? "failed" : initialRepository ? "ready" : "idle",
  );
  const [accepted, setAccepted] = useState<Selection>();
  const branch = repository?.branches.find(({ name }) => name === branchName);
  const canStart = repository !== undefined && branch !== undefined && branchState === "ready";

  useEffect(() => {
    if (!repository || branchState !== "loading") return;
    const timer = window.setTimeout(() => {
      setBranchName(repository.defaultBranch);
      setBranchState("ready");
    }, 450);
    return () => window.clearTimeout(timer);
  }, [repository, branchState]);

  function chooseRepository(name: string) {
    const choice = choices.find((item) => item.name === name);
    setRepository(choice);
    setBranchName("");
    setBranchState(choice ? "loading" : "idle");
  }

  if (accepted) return <IndexingPreview {...accepted} />;

  return (
    <RepositorySelection
      repositories={choices.map(repositoryChoice)}
      repository={repository ? repositoryChoice(repository) : undefined}
      branches={branchState === "ready" ? repository?.branches.map(({ name }) => name) : undefined}
      branch={branchName}
      chooseRepository={chooseRepository}
      chooseBranch={setBranchName}
      confirm={() => {
        if (canStart) setAccepted({ repository, branch });
      }}
      retryBranches={branchState === "failed" ? () => chooseRepository(repository?.name ?? "") : undefined}
    />
  );
}

const meta = {
  title: "Narys/Architecture canvas/Repository selection",
  component: RepositorySelectionPreview,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof RepositorySelectionPreview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ChooseRepositoryAndBranch: Story = { args: { scenario: "choose-repository" } };
export const RepositorySelected: Story = { args: { scenario: "repository-selected" } };
export const BranchLoadingFailed: Story = { args: { scenario: "branch-error" } };
export const NoRepositories: Story = { args: { scenario: "no-repositories" } };
