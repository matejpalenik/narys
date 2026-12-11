# Narys evaluations

Narys follows evaluation-driven development (EDD) to establish, measure and improve the reliability of its agentic capabilities. Evaluations form an executable specification of the capabilities that Narys is expected to provide.

The initial evaluation target is source-first semantic extraction performed by the managed Codex harness. Promptfoo executes evaluations and presents results. The production worker remains the authoritative extraction implementation. The evaluation feature owns execution policies and provenance; the extraction evaluation feature owns semantic assertions and scoring.

The evaluation infrastructure is not the product. Prefer simple, reliable tooling and invest primarily in the quality of evaluation datasets, ground truth and experimental methodology.

## Documentation

| Document                                                                | Purpose                                                                                                      |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| [Quickstart](#quickstart)                                               | Install, configure, run and inspect evaluations.                                                             |
| [Methodology](docs/METHODOLOGY.md)                                      | Evaluation principles, objectives, dimensions, complexity tiers and capability coverage.                     |
| [Datasets](docs/DATASETS.md)                                            | Dataset partitions, fixture design, ground truth, review, governance and security.                           |
| [Measurement](docs/MEASUREMENT.md)                                      | Graders, metrics, statistical methodology and reproducibility.                                               |
| [Workflow](docs/WORKFLOW.md)                                            | Evaluation-driven development, failure analysis, release acceptance and the initial implementation strategy. |
| [Extraction dataset authoring reference](datasets/extraction/README.md) | Executable case and ground-truth configuration contracts.                                                    |

## Quickstart

All commands run from the repository root. Use the Node.js and pnpm versions specified by the repository.

### 1. Install and verify

```bash
pnpm install --frozen-lockfile
pnpm eval:self-test
```

The self-test executes deterministic offline unit and integration tests. It does not require OpenAI credentials or incur model execution costs. It verifies the evaluation infrastructure, not semantic extraction accuracy.

### 2. Configure live evaluation

Configure the following environment variables before executing live semantic evaluations.

| Variable                               | Purpose                                                                                      |
| -------------------------------------- | -------------------------------------------------------------------------------------------- |
| `OPENAI_API_KEY`                       | Authentication with the OpenAI Agents API.                                                   |
| `NARYS_MODEL_NAME`                     | Model used by the managed Codex extraction harness.                                          |
| `NARYS_MANAGED_EXTRACTION_LIMIT_CENTS` | Model spending limit per managed session as a positive decimal integer in cents.             |
| `NARYS_JENA_BIN`                       | Absolute path to the configured Apache Jena tools. Required for production-mode evaluations. |
| `NARYS_EVAL_GITHUB_TOKEN`              | Optional credential for repository acquisition when required.                                |

Supply credentials through the approved local environment configuration. Never commit credentials to version control.

Live evaluation requires explicit authorization through `--live` or the local `NARYS_EVAL_ALLOW_LIVE=1` environment variable. An API key alone does not enable live execution.

### 3. Discover and validate cases

```bash
pnpm eval:list
pnpm eval:validate
pnpm eval:smoke --dry-run
```

A dry run previews the execution plan without initiating managed Codex sessions. An empty dataset registry is valid. However, an evaluation or dry run with no selected cases returns exit code `2`.

Use `pnpm eval:list --classification validation --profile smoke` to list the validation batch. Select a validation batch with `--classification validation` or a single case with `--case CASE_ID`. Unfiltered smoke plans select from development and regression.

### 4. Execute evaluations

Start with the smoke profile.

```bash
pnpm eval:smoke --live
```

Execute the standard regression suite:

```bash
pnpm eval --live
```

| Command                       | Purpose                              | Default repetitions |
| ----------------------------- | ------------------------------------ | ------------------: |
| `pnpm eval --live`            | Default regression evaluation        |                   3 |
| `pnpm eval:smoke --live`      | Fast, targeted evaluation            |                   1 |
| `pnpm eval:regression --live` | Standard regression evaluation       |                   3 |
| `pnpm eval:full --live`       | Comprehensive development evaluation |                   5 |
| `pnpm eval:benchmark --live`  | Repository-scale evaluation          |                   5 |

Each repetition uses an independent managed session. These repetition counts are operational defaults, not statistical guarantees. See [Measurement](docs/MEASUREMENT.md#statistical-methodology).

Always inspect the execution plan and applicable cost limits before running expensive evaluation profiles. Do not execute protected holdout cases as part of ordinary development.

### 5. Execute targeted evaluations

```bash
# Evaluate an individual case
pnpm eval:smoke --case CASE_ID --live

# Evaluate a semantic complexity tier
pnpm eval:regression --tier 3 --live

# Override repetitions and concurrency
pnpm eval:smoke --case CASE_ID --repetitions 3 --concurrency 1 --live

# Limit executions, sessions and planned model spending
pnpm eval:smoke --max-executions 3 --max-sessions 3 --max-model-cents 100 --live

# Inspect all supported options
pnpm eval --help
```

The monetary limit in this example is an illustrative model spend reservation of 100 cents. Set limits appropriate to the selected model, cases and experimental budget. Model spending reservations do not include all hosted-environment charges.

### 6. Inspect results

Open the local Promptfoo evaluation viewer:

```bash
pnpm eval:view
```

Evaluation artifacts are stored under:

```text
apps/evals/.artifacts/
  runs/
    RUN_ID/
```

Use the recorded run manifests, individual execution results and assertion diagnostics to investigate failures.

### 7. Replay recorded evaluations

```bash
pnpm eval:replay --run RUN_ID
```

Replay re-evaluates previously recorded extraction outputs using the current compatible scoring implementation. It does not initiate managed Codex sessions or incur additional model inference costs.

Use replay when developing assertions, correcting scoring behaviour or aligning scorer versions before comparing historical results. Replay does not constitute a new independent model execution.

### 8. Compare baseline and candidate variants

Evaluate the current baseline configuration:

```bash
pnpm eval:regression --variant baseline --live
```

After defining a candidate in a variants configuration file, evaluate both variants against equivalent inputs:

```bash
pnpm eval:regression \
  --variants variants.json \
  --variant baseline \
  --variant candidate \
  --live
```

Configuration paths resolve relative to `apps/evals/`.

Compare compatible recorded runs:

```bash
pnpm eval:compare \
  --baseline BASELINE_RUN_ID \
  --candidate CANDIDATE_RUN_ID
```

When both variants were evaluated within the same run, select their identities explicitly:

```bash
pnpm eval:compare \
  --baseline RUN_ID \
  --baseline-variant baseline \
  --candidate RUN_ID \
  --candidate-variant candidate
```

See [Controlled experiments](docs/MEASUREMENT.md#controlled-experiments) before interpreting differences between variants.

### 9. Exit codes

| Exit code | Meaning                                                           |
| --------: | ----------------------------------------------------------------- |
|         0 | Requested operation succeeded.                                    |
|         1 | Evaluation completed with an assertion or quality-policy failure. |
|         2 | Invalid configuration, incomplete execution or execution failure. |
|       130 | Execution cancelled.                                              |

## Recommended development workflow

```bash
# Verify the infrastructure when changing the harness
pnpm eval:self-test

# Validate the dataset and inspect the execution plan
pnpm eval:validate
pnpm eval:smoke --dry-run

# Execute targeted evaluations and inspect results
pnpm eval:smoke --live
pnpm eval:view

# After implementing an improvement
pnpm eval:regression --live

# Compare compatible baseline and candidate results
pnpm eval:compare --baseline BASELINE_RUN_ID --candidate CANDIDATE_RUN_ID
```

Keep ordinary CI verification deterministic and offline. Run live evaluations deliberately, with explicit execution budgets. Use offline replay when developing assertions and inspecting recorded outputs.

The [evaluation-driven development workflow](docs/WORKFLOW.md) defines how to select datasets, investigate failures, conduct experiments and accept changes.

## Implementation status

The extraction registry includes development and validation cases. Case documentation records fixture families. Protected holdout cases require a separate restricted repository or controlled local storage and an explicit execution procedure. [Dataset governance](docs/DATASETS.md#protected-holdout-dataset)

Do not introduce additional orchestration services, reporting platforms or evaluation engines unless an observed requirement cannot be satisfied by the existing harness.

**The objective is not to maximize benchmark scores. The objective is to build a system that accurately understands previously unseen software, grounds its conclusions in evidence and communicates uncertainty when that understanding is incomplete.**
