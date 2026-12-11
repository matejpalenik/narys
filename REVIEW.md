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

Map observed checks to applicable SPEC/CONF IDs and issue acceptance. Verification establishes conformance to required behavior. Integrated validation establishes that the complete intended operational scenario works in the representative environment. Select test, analysis, inspection or demonstration based on the obligation and risk. Record environment, revision, result and limits. Required conformance, integrated validation and authorization are distinct. These profiles are not a standardized hierarchy. V4 does not imply V3. Use the strongest appropriate method for the actual risk. Formal verification supplements tests. If a necessary formal check is unavailable, block or obtain a separately approved policy exception. Do not call property-based tests a proof.

Applicable adopted standards checks are required at the project-defined boundaries. Record actual lint, type, dependency/architecture and other configured checks; distinguish semantic review from mechanical evidence. An unapproved material deviation blocks. Do not weaken standards enforcement in a candidate.

## 2. Candidate review and integration

For a pull request, record the repository, exact candidate commit, tested base or merge candidate, applicable requirements and design decisions, and required check results. Reassess the evidence after a material change to the candidate or base. Review the actual diff and applicable controls. Use the relevant specialist methods for [application verification](.agents/skills/application-verification/SKILL.md), [formal verification](.agents/skills/formal-verification/SKILL.md), and [generated-input verification](.agents/skills/property-based-verification/SKILL.md).

Keep independent review for changes to critical guarantees and when project or branch policy requires it. Seek human review and authorization for integration. Respect branch protection and required checks. Keep credentials and trusted controls separate from candidate code and untrusted input. Verify the integration result before relying on it.

The [factory policy template](.factory/policy.yaml) records earlier automation settings. A separate automation requires an approved policy and trusted enforcement.

## Repository tooling readiness

Use the canonical commands in [AGENTS.md](AGENTS.md#repository-specific-configuration). The [Narys verification workflow](.github/workflows/verify.yml) runs checks with a frozen lockfile. Its browser command builds the application and starts it with a migrated PostgreSQL database. Record the observed results for the reviewed revision. Verify actual CI and branch protection before relying on remote enforcement. Preserve verification commands, required checks, and the independence of trusted controls.

## UI verification (when applicable)

Exercise the changed state in Storybook first. After integration, compare the same state and interaction in the running app with the story. Record the scenario, expected result, observed result, and applicable Storybook build, interaction, accessibility, visual, and browser checks. Inspect real rendered results and applicable keyboard and pointer alternatives, including failure states. Link the Storybook and app evidence in the PR and review intentional baseline changes. Required checks with missing evidence block integration.
