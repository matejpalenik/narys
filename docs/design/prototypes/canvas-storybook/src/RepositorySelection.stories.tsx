import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, within } from "storybook/test";
import { RepositorySelection } from "../../../../../apps/narys/src/feature/architecture/ui/repository-selection";
import "../../../../../apps/narys/src/feature/architecture/ui/repository-onboarding.css";

const repositories = [
  { repositoryId: "matejpalenik/narys", fullName: "matejpalenik/narys", defaultBranch: "main" },
  { repositoryId: "pallets/flask", fullName: "pallets/flask", defaultBranch: "main" },
];
const branches = ["main", "feature/example"];

const meta = {
  title: "Narys/Architecture Canvas/Repository selection",
  component: RepositorySelection,
  parameters: { layout: "fullscreen" },
  tags: ["narys-catalog"],
  args: {
    repositories, repository: undefined, branches: undefined, branch: "",
    chooseRepository: () => undefined, chooseBranch: () => undefined, confirm: () => undefined,
  },
} satisfies Meta<typeof RepositorySelection>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ChooseRepositoryAndBranch: Story = {
  render: function Choose(args) {
    const [repository, setRepository] = useState<(typeof repositories)[number]>();
    const [branch, setBranch] = useState("");
    const [confirming, setConfirming] = useState(false);
    return <RepositorySelection {...args} repository={repository} branches={repository ? branches : undefined}
      branch={branch} confirming={confirming}
      chooseRepository={id => { setRepository(repositories.find(item => item.repositoryId === id)); setBranch(""); }}
      chooseBranch={setBranch} confirm={() => setConfirming(true)} />;
  },
};

export const StartMapping: Story = {
  ...ChooseRepositoryAndBranch,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const repository = canvas.getByRole("combobox", { name: "Repository" });
    const branch = canvas.getByRole("combobox", { name: "Tracked branch" });
    await expect(branch).toBeDisabled();
    await userEvent.selectOptions(repository, "matejpalenik/narys");
    await expect(branch).toBeEnabled();
    await userEvent.selectOptions(branch, "feature/example");
    await userEvent.click(canvas.getByRole("button", { name: "Build architecture map" }));
    await expect(canvas.getByRole("button", { name: /Starting mapping/ })).toBeDisabled();
  },
};
export const LoadingRepositories: Story = { args: { repositories: undefined } };
export const NoRepositories: Story = { args: { repositories: [] } };
