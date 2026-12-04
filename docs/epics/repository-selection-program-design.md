# Program design: Select a repository and branch

**Approved on December 3, 2026.** The product owner approved `c56ccefafc5e` and authorized local implementation. Based on local candidate `5d43fd3ca191`, the existing #12 baseline `0ce4779a7d9c`, and the approved picker. The existing pinned-inventory, extraction, recovery, and live acceptance cases continue to apply. [Approved scope and experience](../requirements/v1-repository-onboarding-selection.md) · [ADR-0024](../adr/adr-0024-select-repository-and-tracked-branch.md) · [Existing onboarding contract](../../SPEC.md#6-managed-extraction-amendment)

## Specification amendment

[SPEC-001 at cutover](../../SPEC.md#6-managed-extraction-amendment) defines selection and setup. CONF-001 and CONF-002 use the selection, negative, and unattended controls below. Apply SPEC-004 and SPEC-024 to both choice lists and their errors. Keep the existing revision pinning, scope policy, and partial-publication rules.

## Files

Paths under `apps/narys/src/` are relative to that directory.

| Path | Proposed change |
|---|---|
| `app/page.tsx`, `feature/architecture/ui/repository-onboarding-workspace.tsx` | Compose a picker for the empty workspace from the approved shadcn selects and existing application shell. Reuse the current onboarding view after acceptance. Use the same picker in the review story. |
| `app/api/workspaces/[workspaceId]/setup/route.ts`, new `app/api/workspaces/[workspaceId]/setup/choices/route.ts`, `feature/architecture/ui/workspace-view-client.ts` | Add private choice reads and the validated repository-plus-branch setup request. Retain the current origin and request-size check for setup. |
| `feature/architecture/application/workspace-access.ts`, `workspace-commands.ts`, `repository-reader.ts` in the same directory | Reuse the local maintainer and bootstrap guard for choice reads, apply fresh selection validation, and reuse transactional setup. |
| `feature/architecture/infrastructure/github/github-api.ts`, `infrastructure/runtime/workspace-runtime.ts` | Use the signed-in GitHub App user token for installation-scoped repository listing and protected branch reads. Verify the selected repo against the installation and resolve the exact branch head. Return the saved target for configured workspace requests. |
| `config/worker-environment.ts`, `feature/architecture/infrastructure/runtime/analysis-worker-runtime.ts`, `app/api/github/webhook/route.ts`, `feature/architecture/api/github-webhook.ts` | Read the saved repository and tracked branch for managed work in the configured workspace. Validate runtime settings independently of target selection. Match signed intake to that target. |
| Existing managed browser and application integration suites, README setup instructions | Verify the actual app entry path, authorization, idempotency, and the worker handoff. Document the settings that are still required. |

## Types and signatures

```typescript
/** A repository returned by GitHub for the installation and signed-in user. */
interface RepositoryChoice {
  /** Existing canonical owner/name repository identifier. */
  readonly repositoryId: string;
  /** GitHub display name as shown in the picker. */
  readonly fullName: string;
  /** Default branch to preselect when present in the returned branch choices. */
  readonly defaultBranch: string;
}

/** The selection submitted to the existing setup route. */
interface RepositorySetupSelection {
  /** Repository chosen from the workspace's authorized list. */
  readonly repositoryId: string;
  /** Exact branch name within the selected repository. */
  readonly branch: string;
}
```

The choices GET returns repository choices with no repository query parameter and branch names with a validated `repositoryId` query parameter. It traverses GitHub pages and returns a retryable failure if a list cannot be completed. Denied access returns no candidate metadata. The managed POST accepts `RepositorySetupSelection` and uses the existing setup result with the accepted revision. The legacy setup shapes remain in the explicitly configured compatibility path. The current SQLite workspace and analysis run records already carry the saved repository, tracked branch, and initial commit.

## Call stack

1. **Open setup.** The app resolves the configured workspace. For an empty workspace using the picker, authorize the active request's local maintainer or bootstrap eligibility before any discovery call. The private GET uses the existing server-side user token to list repositories for the configured installation. When a repository is chosen, clear the branch and load only that repository's branches after checking membership. Ignore late responses for a previous selection.
2. **Confirm setup.** Validate the workspace, origin, and request. Recheck the selected repository through the configured installation with the current user token and resolve the selected repository's exact heads ref. Confirm the installation can provide Contents read access for that repository using the existing restricted token adapter. Recheck local authorization before the existing atomic writer runs. Repeated and concurrent submissions consult the committed winner. A stale selection or deleted ref stays in setup and queues nothing.
3. **Run unattended.** Reopen on the saved target and accepted SHA. The worker selects the managed path from the workspace's saved tracked branch and uses its run's pinned commit. Its short-lived installation token is limited to the saved repository. A mismatched run cannot read, stage, or submit source. Start with an idle worker when the workspace has no target yet. Signed webhook intake uses the saved repository and branch for a managed workspace and keeps its existing signature, installation, and duplicate-delivery checks.
4. **Read and inspect.** Continue through the existing indexing, Files, Components, source inspector, and coverage states. Authorize reads against the saved target. The configured target is available for compatibility at setup or for existing selected-area workspaces. For a saved managed workspace the stored values take precedence, including when a stale environment value is present.

## Test plan

| Case | Expected evidence |
|---|---|
| Approved choices | With both target settings absent, show two eligible repositories including a private one. Exclude a user-only repo and an installation-only repo. Confirm an anonymous user, viewer, or non-bootstrap user cannot list choices for the empty workspace. Exercise a list larger than one provider page. |
| Picker and acceptance | Match the reviewed Storybook layout and keyboard flow. Switch repositories during a pending branch response. Submit a non-default branch and verify acceptance pins the branch in that repository. A deleted branch, revoked grant, wrong workspace or ineligible repository produces no queued work. |
| Idempotency and background execution | Run competing valid submissions and observe one saved target and inventory job. Resubmit the winning selection after the branch advances and obtain the original commit. Close the browser, run the worker with no repo or branch setting, and reopen to inspect Files at that SHA. Confirm authorized reads and source tokens still use the saved repository when old settings disagree. Verify signed delivery filtering for the selected non-default branch and rejection of a mismatched repo or installation. |
| Existing guarantees | Reuse the current isolated SQLite recorder for indexing, extraction and publication. Recheck PROP-001 for authorized pinned reads, PROP-002 for the setup and publication transactions, and PROP-003 for continuity from setup to the first graph. Preserve the existing CONF-026 live case and deferred manual App revocation check. |

**Proposed ticket acceptance.** Start a map from the approved picker in the running app with both target environment settings absent. Verify the exact saved target and SHA, one job, the pinned Files view on return, and the negative controls above. Compare the app with the approved Storybook and return the candidate for independent review. The draft keeps #13 and #14 outside the change and requests no live access or deployment changes.

## Least confident decisions

| Decision or preflight | Proposed resolution |
|---|---|
| Which GitHub App installations should the picker search? | Use the installation already configured for this deployment. This supports several granted repositories without introducing installation selection or credential routing across accounts. [ADR-0024](../adr/adr-0024-select-repository-and-tracked-branch.md) |
| Does the local sign-in provider return a GitHub App user access token for that installation? | Check using the existing sign-in flow and confirm the eligible repository list without logging credentials. An incompatible credential type or missing grant must produce a clear unavailable state. |

The product owner will exercise onboarding manually. This does not change the acceptance criteria.
