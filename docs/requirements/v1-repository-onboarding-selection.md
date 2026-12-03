---
title: Repository and branch selection
status: approved scope and experience
scope: feature
baseline: Local #12 candidate 5d43fd3
---

# Repository and branch selection

## Outcome

A signed-in maintainer can choose a GitHub repository and branch in Narys and start the first map from that screen. The maintainer supplies both selections in the browser. The workspace records the accepted target and its starting commit so that background work can continue after the browser closes. [Existing onboarding journey](../../EXPERIENCE.md#17-repository-onboarding) · [Approved setup behavior](../../SPEC.md#6-managed-extraction-amendment)

The current app takes the repository and branch from server settings. An unset branch opens the selected-area form. The setup route validates the submitted branch against configuration, and the worker creates its repository credential from its process environment. The selection needs to reach setup, source authorization, and the worker as one recorded target. [Page](../../apps/narys/src/app/page.tsx#L62) · [Setup route](../../apps/narys/src/app/api/workspaces/%5BworkspaceId%5D/setup/route.ts#L40) · [Worker](../../apps/narys/src/feature/architecture/infrastructure/runtime/analysis-worker-runtime.ts#L43)

## Setup screen

| State | What the maintainer can do |
| --- | --- |
| Choose a repository | Pick from repositories available through the configured Narys GitHub App that the signed-in user is eligible to onboard. Support search when the list is long. |
| Choose a branch | See branches for the selected repository. Preselect its default branch when available and let the maintainer pick another. Changing repositories clears the previous branch selection while the new list loads. |
| Confirm setup | Choose **Build architecture map**. Narys rechecks access, resolves the branch to its current commit, and starts the existing indexing and mapping flow after it accepts setup. |
| Access or source unavailable | Explain when there are no eligible repositories, GitHub is unavailable, or the branch was deleted or access changed. Let the maintainer refresh the choices. A rejected selection creates no analysis job. |

GitHub provides a repository list for an installation scoped to the signed-in user's access, plus a branch list for the selected repository. Narys also checks its own maintainer eligibility. The server verifies the chosen target again at submission because the lists can change between loading and confirmation. [GitHub installation repository list](https://docs.github.com/en/rest/apps/installations#list-repositories-accessible-to-the-user-access-token) · [GitHub branch list](https://docs.github.com/en/rest/branches/branches#list-branches) · [Workspace access decision](../adr/adr-0013-workspace-access.md)

## Scope and acceptance

- **REQ-004 amendment.** An eligible maintainer can start setup with a repository and branch selected in Narys. A test instance can onboard without a repository or branch in its environment. App credentials and service configuration stay on the server.
- Submit an eligible repository and a non-default branch in an empty workspace. The worker starts against the submitted repository and accepted commit. After closing and reopening the browser, **Files** and **Components** refer to that revision. Analysis uses the policy files at that commit.
- Try a repository outside the user's or App's authorization, a branch selected for a different repository, a removed branch, and revoked access after selection. Each invalid target is rejected before a job is queued. A duplicate confirmation of an accepted target returns the existing setup.
- Route worker access through the installation authorized for the chosen repository. Review the existing installation and repository checks before implementing the picker. The signed-in user's authorization governs setup. The worker uses the GitHub App's repository access for unattended analysis. [GitHub App decision](../adr/adr-0012-github-repository-access.md) · [Pinned policy](../../SPEC.md#7-configured-onboarding-scope-amendment)

## Approval

On December 3, 2026, the product owner approved one repository and one tracked branch per workspace and requested a Storybook preview before production implementation.

Keep one repository and tracked branch per workspace, as in the current architecture. The picker configures an empty workspace and becomes the workspace's saved target after confirmation. A different repo or branch needs its own workspace, preserving the original map and history. This slice covers the first setup screen and its handoff to indexing. Workspace creation and management beyond that screen need their own scope if required. [Workspace architecture](../../ARCHITECTURE.md#1-overview)

The earlier #12 evidence covers server-configured onboarding. The picker changes how setup, authorization, and the worker obtain the target. The product owner approved `c56ccefafc5e` for implementation on December 3, 2026. [Architecture decision](../adr/adr-0024-select-repository-and-tracked-branch.md) · [Approved implementation slice](../epics/repository-selection-program-design.md)

## Approved Storybook preview

The preview uses the existing onboarding card, Code map, and native shadcn select controls. It opens with an empty repository selection. Choosing a repository loads its branch choices and selects its default branch. The branch and start button stay disabled until a choice is ready. [Interactive picker](http://127.0.0.1:6006/?path=/story/narys-architecture-canvas-repository-selection--choose-repository-and-branch) · [Story source](../design/prototypes/canvas-storybook/src/RepositorySelection.stories.tsx)

The browser walkthrough switched from Flask's `3.1.x` to Narys and verified that the branch reset to `main`. Submitting a different Narys branch with Enter moved focus to **Indexing repository**. Files then opened on the same simulated commit. The branch retry restored its options, and the empty state disabled setup. All lists, commits, and indexing transitions are Storybook fixtures.

On December 3, 2026, the product owner approved the preview and requested the app implementation so they could select an approved GitHub repository and branch and start mapping without setting either in `.env.local`. The reviewed story source has SHA-256 `8072d24afda08f7b4de6a1b19367d46d858ae58aaf7997cb1286eadb2a56411f`.
