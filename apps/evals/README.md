# Narys evaluations

Use this private workspace to develop and compare evaluations of agentic features. The initial feature measures source-first extraction. New semantic benchmark cases and golden answers are intentionally absent. The offline checks verify the harness and production integration with deterministic inputs.

## Run locally

From the repository root, install the pinned workspace dependencies with `pnpm install --frozen-lockfile`. Use the Node and pnpm versions specified by the repository.

| Command                                                  | Behavior                                                                                                                                                                            |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm eval --help`                                       | Show filters, execution controls, and exit codes.                                                                                                                                   |
| `pnpm eval:list`                                         | List registered cases. Filters include profile, classification, tier, capability, and case ID.                                                                                      |
| `pnpm eval:validate`                                     | Validate the registry without starting the provider. An empty registry is explicit and valid.                                                                                       |
| `pnpm eval`, `pnpm eval:regression`                      | Select the regression profile with three repetitions per case and variant.                                                                                                          |
| `pnpm eval:smoke`                                        | Select fast targeted cases with one repetition.                                                                                                                                     |
| `pnpm eval:full`                                         | Select cases registered for comprehensive development with five repetitions.                                                                                                        |
| `pnpm eval:benchmark`                                    | Select cases registered for expensive repository-scale evaluation with five repetitions.                                                                                            |
| `pnpm eval:replay --run RUN_ID`                          | Score saved compatible outputs through Promptfoo without a hosted session.                                                                                                          |
| `pnpm eval:compare --baseline RUN_ID --candidate RUN_ID` | Compare complete runs with compatible cases, effective scopes, scorer, mode, and repetitions. Use `--baseline-variant` and `--candidate-variant` to choose among multiple variants. |
| `pnpm eval:self-test`                                    | Run offline unit and integration checks.                                                                                                                                            |
| `pnpm eval:view`                                         | Open Promptfoo's local viewer using this project's results database. Use `--no-open` to keep browser launch manual.                                                                 |

Pass options directly after the pnpm script name. For example, use `pnpm eval:regression --tier 3 --dry-run`. A dry run reports the validated plan and limits before provider construction. A run or dry run with an empty selection exits with code 2. Choose holdout cases with `--classification holdout`.

| Exit code | Meaning                                                     |
| --------- | ----------------------------------------------------------- |
| 0         | Requested operation succeeded                               |
| 1         | Run finished with an assertion or quality-policy failure    |
| 2         | Invalid configuration, incomplete run, or execution failure |
| 130       | Cancelled                                                   |

## Configure a future live run

Set `NARYS_MODEL_NAME` and `NARYS_MANAGED_EXTRACTION_LIMIT_CENTS` with the worker's intended model and per-session model spend control. Supply `OPENAI_API_KEY` through the local environment when deliberately running live. Production mode also uses the absolute `NARYS_JENA_BIN` path to the worker's pinned Apache Jena tools. Set `NARYS_EVAL_GITHUB_TOKEN` only when the source acquisition requires it. Follow the [worker setup guide](../worker/README.md) for Jena.

Live execution requires `--live` or an explicit local `NARYS_EVAL_ALLOW_LIVE=1` setting. An API key alone leaves live execution disabled. A run uses one isolated session per logical execution. The worker may make multiple API requests to upload, start, observe, retrieve, and clean it up. It uses no implicit SDK retries for billable operations. Discovery mode retrieves the source-only finding artifact. Production mode also runs structural analysis, binding, reconciliation, and canonical admission without publishing a workspace.

The built-in `baseline` variant uses worker defaults and the checked-out extraction skill. Use `--variants FILE` for a version 1 JSON object with a `variants` array. Each entry has an `id` and optional `mode`, `model`, `reasoningEffort`, `spendLimitCents`, `skill`, and `federationSha256`. Candidate skill resources go in `apps/evals/skills/ID/` with the worker's three production resource paths. A variant may pin the checked-out federation digest. A different ontology release requires a compatible production checkout. Repeat `--variant ID` to plan several variants against the same cases. Configuration paths resolve under `apps/evals`.

Use `--profiles FILE` for a version 1 JSON object with a `profiles` object keyed by profile name. Each entry can set `limits` and `policy`. The built-in profile supplies defaults, file limits override the defaults, and CLI limits override the file. A case policy takes precedence for that case. Policy options are `maxCriticalViolations`, `requireConclusive`, and `minimumMetrics`. The defaults require critical checks and failing asserted conditions to be resolved, with zero permitted critical violations.

| Limit                                   | Setting                              |
| --------------------------------------- | ------------------------------------ |
| Repetitions and concurrency             | `--repetitions`, `--concurrency`     |
| Per-execution and run deadlines         | `--execution-ms`, `--run-ms`         |
| Planned logical executions and sessions | `--max-executions`, `--max-sessions` |
| Planned model spend reservation         | `--max-model-cents`                  |

The reservation accounts for all planned sessions at their configured model spend limits, including concurrent sessions. This reservation excludes hosted-environment charges. The client requests cancellation and deletion for interrupted sessions on a short independent deadline. Uploaded input parts expire after one hour. A lost provider acknowledgement can leave session cleanup unconfirmed. Saved session and submission identifiers help reconcile this outcome. Node deadlines apply across cooperative operations. A synchronous compiler or scoring call can finish after a deadline, and cleanup can add time after cancellation.

## Inspect and replay results

Promptfoo schedules rows, invokes the deterministic assertion adapter, records named scores, and persists the viewer's local database. The Narys evaluator holds case annotations and matches semantic findings. The worker exposes source preparation, hosted lifecycle, and canonical admission through `@narys/worker/extraction`. The scoring code consumes production contracts from `@narys/worker/findings`. The evaluation application has no dependency on the web runtime or a production database. [Promptfoo Node API](https://www.promptfoo.dev/docs/usage/node-api-reference/) · [Local viewer](https://www.promptfoo.dev/docs/usage/web-ui/)

Artifacts live in `apps/evals/.artifacts/`. The `runs/RUN_ID/` directory contains the versioned manifest, summary, Promptfoo export, and one result and provider artifact per completed execution when available. Provenance includes the repository revision, effective code and skill digests, pinned contracts, dataset and fixture identities, model and reasoning settings, and execution limits. A crash can leave a running manifest with individual completed results. Treat its status as open until a terminal manifest exists.

The viewer uses the pinned Promptfoo CLI on loopback. Its database and reports stay in the local artifact directory. Telemetry, external result sharing, version checks, and remote grading are disabled. The hosted sandbox receives the scoped production input package. It has no evaluator files, annotations, credentials, repository history or network access. The managed provider artifacts and the local reports can contain source-derived information. The artifact writer redacts recognized credentials and does not retain opaque malformed UTF-8 bytes.

The persisted result includes assertion outcomes, numerators and denominators, and observed diagnostics. Required recall measures matched required findings. Assessed precision excludes unreviewed findings. F1 requires exhaustive annotations and a common true-positive set for precision and recall. Reference validity checks exact pinned bytes. Evidence support depends on explicitly reviewed citations. Admission records the canonical result and which findings bound or were withheld. Run summaries micro-aggregate ratios and report the mean and range for measured scalar values. Unavailable results remain explicit.

Configuration, provider, timeout, cancellation, contract, evidence, missing, forbidden, incorrect, unreviewed, admission, and evaluator failures have separate diagnostic categories. No semantic accuracy threshold is set by default. Hosted usage and consumed model cents are reported only when supplied. Provider request count and total hosted charges are currently unavailable.

Replay uses the original verified source-reference observations, raw output, and admission outcome. It reapplies the current assertions. The replay verifies artifact digests and case, fixture, ground-truth, and contract compatibility before scoring. It records both scorer identities when the scorer changes and attributes the original extraction cost separately. Compare runs scored with the same definitions. Use replay to align scorer versions.

## Extend the harness

Add a feature implementation and register it in the composition root. The feature supplies case validation, a provider, its output contract, and deterministic assertions. Case-specific interpretation stays in the feature. Execution planning, persistence, replay, and the Promptfoo adapter stay reusable. Add the first real extraction case using the [dataset authoring reference](datasets/extraction/README.md).

The worker currently derives ontology applicability from the hosted artifact and checks it during binding. The harness can assert required and forbidden selections. A predetermined selection is unavailable under the current production interface.

The [historical grader](legacy/extraction/README.md) retains the source-first configurations, evidence reader, and regression tests. Those datasets require a separate compatibility review before they can enter the current registry. Offline CI runs the normal workspace lint, type, boundary, unit, integration, and dataset validation commands without credentials.
