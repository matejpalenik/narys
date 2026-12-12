# Review policy and verification profiles

Use these profiles to verify the exact Narys candidate and record evidence for human review and integration.

## 1. Required checks

Select profiles by behaviour and impact, not diff length. Profiles accumulate where applicable. Required failures, missing evidence and inconclusive results block integration. A check not applicable must have a reason. Never describe an unrun check as passed.

| Profile | Trigger | Required evidence |
|---|---|---|
| V0 — baseline | Every change | Scoped baseline/reference integrity, applicable semantic consistency, diff scope, applicable architecture/standards, formatting/lint/type/build, secret and dependency checks, repository-required CI |
| V1 — behaviour | Product or code behaviour | Falsifiable acceptance tests at public boundaries, negative cases and relevant regressions |
| V2 — integration | Persistence, APIs, external effects, UI or cross-module flows | Real relevant dependencies in a safe environment, end-to-end scenario, state/effect evidence, compatibility and recovery checks |
| V3 — critical property | High-cost failures involving concurrency, retries, state transitions, parsers, authorization or integrity | Named property, justified verification tool and scope, code correspondence, reproducible run and failing witness/mutation; human review for new or changed critical guarantees |
| V4 — empirical quality | AI, search, ranking, performance or other measured behaviour | Versioned evaluation dataset/workload, baseline, metric, approved criterion, observed result and relevant variability |

Map observed checks to applicable requirement IDs and issue acceptance criteria. Use the approved SPEC/CONF IDs when verifying work that uses those identifiers. Verification establishes conformance to required behavior. Integrated validation establishes that the complete intended operational scenario works in the representative environment. Select test, analysis, inspection or demonstration based on the obligation and risk. Record environment, revision, result and limits. Required conformance, integrated validation and authorization are distinct. These profiles are not a standardized hierarchy. V4 does not imply V3. Use the strongest appropriate method for the actual risk. Formal verification supplements tests. If a necessary formal check is unavailable, block or obtain a separately approved policy exception. Do not call property-based tests a proof.

Applicable adopted standards checks are required at the project-defined boundaries. Record actual lint, type, dependency/architecture and other configured checks; distinguish semantic review from mechanical evidence. An unapproved material deviation blocks. Do not weaken standards enforcement in a candidate.

## 2. Candidate review and integration

For a pull request, record the repository, exact candidate commit, tested base or merge candidate, applicable requirements and design decisions, and required check results. Reassess the evidence after a material change to the candidate or base. Review the actual diff and applicable controls. Use the relevant specialist methods for [application verification](.agents/skills/application-verification/SKILL.md), [formal verification](.agents/skills/formal-verification/SKILL.md), and [generated-input verification](.agents/skills/property-based-verification/SKILL.md).

Keep independent review for changes to critical guarantees and when project or branch policy requires it. Seek human review and authorization for integration. Respect branch protection and required checks. Keep credentials and trusted controls separate from candidate code and untrusted input. Verify the integration result before relying on it.

A separate automation requires an approved policy and trusted enforcement.

## Repository tooling readiness

Use the canonical commands in [AGENTS.md](AGENTS.md#repository-specific-configuration). The [Narys verification workflow](.github/workflows/verify.yml) runs checks with a frozen lockfile. Its browser command builds the application and starts it with a migrated PostgreSQL database. Record the observed results for the reviewed revision. Verify actual CI and branch protection before relying on remote enforcement. Preserve verification commands, required checks, and the independence of trusted controls.

## Delivery evidence

Record the required `Narys verification` job from [Verify Narys](.github/workflows/verify.yml) for integration review. The observed producer is GitHub Actions App `15368`. The [active main ruleset](https://github.com/matejpalenik/narys/rules/28309306) has an empty required-check list. Use the job result for project qualification and obtain the maintainer’s approval through the existing process. GitHub enforces a status context only after it is configured as a required check.

Use the [PR authoring guide](.github/PULL_REQUEST_AUTHORING.md) to report acceptance, verification, demonstration and review evidence. The qualification command reads one plan with approved scope and one directory with producer receipts. Supply these from the trusted verification context.

| Plan field | Value |
| --- | --- |
| `schemaVersion` | `1` |
| `revision` | Exact Git object IDs in `candidate`, `testedBase` and `testedRevision`. Use the checked-out merge commit as `testedRevision` when verification ran on it. |
| `checks` | A nonempty array. Each check has a unique `id` and `required` boolean. A `command` check has `kind: "command"` and the exact `argv` array. A `github` check has `kind: "github"`, `name` and `appId`. At least one check must be mandatory. |
| `acceptance` | The applicable issue criteria. Each entry has an `id` such as `AC-01` and a `checks` array naming the observations that establish it. |
| `demonstration` | `kind: "required"` with the expected Playwright `project` and `scenario` title, `kind: "not-applicable"` with a `reason`, or `kind: "exception"` with a `reason` and `authorization` reference. |
| `independentReviewRequired` | Whether this assessment also requires an external independent review decision. The project checker reports that decision as pending. The Factory and authorized humans use their own review records. |

Place command receipts at `<id>.json`. For GitHub checks, use `github-checks.json` containing the authenticated Checks API response for the tested commit, including the latest run of each expected producer. For a required video, include `demonstration.json` and the referenced recordings from `pnpm delivery:demo`. The checker verifies actual recording bytes against the revision-bound manifest. Use an externally verified plan and receipt provenance. The checker reads no approvals from PR text or local evidence files.

The command reports `projectEvidenceComplete` and `qualified`, the exact revisions, and results for each check and criterion. Exit `0` means the supplied assessment is complete. Exit `1` means evidence is incomplete, failed or pending an independent decision. Exit `2` means an input could not be read or validated. A successful assessment records evidence completeness. Integration still requires the independent decisions and authority applicable to that candidate.

## UI verification (when applicable)

Exercise the changed state in Storybook first. After integration, compare the same state and interaction in the running app with the story. Record the scenario, expected result, observed result, and applicable Storybook build, interaction, accessibility, visual, and browser checks. Inspect real rendered results and applicable keyboard and pointer alternatives, including failure states. Link the Storybook and app evidence in the PR and review intentional baseline changes. Required checks with missing evidence block integration.
