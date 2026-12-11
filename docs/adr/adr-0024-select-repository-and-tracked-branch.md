---
title: "ADR-0024: Select the repository and tracked branch during setup"
status: "Accepted"
date: "2026-12-03"
tags: ["architecture", "decision"]
---

# ADR-0024: Select the repository and tracked branch during setup

## Context

The approved picker lets a maintainer start one map for one repository and tracked branch per workspace. The current web app and worker derive the target from process settings. ADR-0012 also limits the App installation to one pilot repository. Setup already saves the repository, tracked branch, and initial commit in the same transaction that queues inventory. [Approved scope and experience](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/requirements/v1-repository-onboarding-selection.md) · [Existing GitHub access](adr-0012-github-repository-access.md) · [Current role policy](adr-0013-workspace-access.md)

## Decision

The product owner approved proposal `c56ccefafc5e` on December 3, 2026 and authorized implementation using the existing installation and saved workspace target.

Use the configured, private Narys GitHub App installation for this slice. Let its owner grant access to more than one repository in that installation. Build the picker from the intersection of the installation's repositories and the signed-in user's access. Apply the existing local maintainer or bootstrap policy before exposing either list. Fetch branches in the context of the selected repository. GitHub lists installation repositories for a GitHub App user access token and requires Contents read access for private branch listing. [Installation repositories](https://docs.github.com/en/rest/apps/installations#list-repositories-accessible-to-the-user-access-token) · [Branch listing](https://docs.github.com/en/rest/branches/branches#list-branches)

When setup is submitted, recheck both user and installation access for the selected repository. Resolve the exact branch head and atomically save the target, initial commit, maintainer grant, and first inventory job. After setup, the saved workspace supplies the repository and branch for workspace reads, worker credentials, and signed webhook filtering. Keep the installation and credentials in server configuration. The worker mints tokens limited to the exact saved repository. Existing pinned source and submission checks continue to apply. [Token scoping](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app) · [Repository analysis and admission](adr-0023-repository-index-and-semantic-extraction.md)

This decision replaces the single-pilot-repository restriction and configured repository routing in ADR-0012 for managed workspace onboarding. Branch acceptance uses the workspace's tracked branch. Selected-area workspaces retain their existing compatibility path. The current configured workspace ID continues to select the workspace for this deployment. Changing a workspace target or choosing among GitHub App installations involves separate lifecycle and access decisions.

## Alternatives and consequences

The current environment-selected target is easy for an operator to audit and requires a server configuration change for each new target. Allowing a selection from the existing installation gives the maintainer a choice and reuses the saved workspace identity. Enumerating all user-accessible installations would also support repositories in several GitHub accounts or organizations from one deployment. That would require binding installations to workspaces and routing their credentials and deliveries separately.

This slice needs no new service or storage table. Its new trust decision is accepting a repository chosen through the approved installation, which must be checked at setup and again at the existing source access boundaries. An installation or repository access failure follows the current blocked or unavailable behavior. [Proposed conformance and implementation](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/epics/repository-selection-program-design.md)
