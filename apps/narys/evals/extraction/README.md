# Canonical extraction evaluation

The recorded configuration loads one sealed snapshot per trial from a read-only local SQLite connection. The live configuration runs the regular workspace worker for one selected dataset and waits for its pinned revision to reach a terminal outcome. Both configurations evaluate canonical evidence against expectations pinned to the source revision.

Run from the application package with the Promptfoo version pinned for this harness.

```sh
PROMPTFOO_DISABLE_TELEMETRY=1 npx --yes promptfoo@0.127.0 eval \
  --config evals/extraction/promptfooconfig.yaml --no-cache --no-share
```

Set `NARYS_EVAL_<DATASET>_DATABASE`, `NARYS_EVAL_<DATASET>_WORKSPACE`, and `NARYS_EVAL_<DATASET>_REVISION` for `BANK_ACCOUNT`, `NEXTJS`, `NARYS`, and `TINYBENCH`. Each dataset refers to the sealed result for its exact source revision. The source of each case and the provenance of its findings are recorded with the evaluation. [Evaluation record](../../../../docs/implementation/source-first-semantic-extraction/EVALUATION.md)

For a live trial, select the live configuration and filter to one dataset. Supply the existing worker settings for the same dedicated workspace and database. Set the workspace up at the evaluation revision before starting the trial. A previously completed job supplies its sealed result. A new job uses the normal managed session and its configured spend policy. Keep reports local.

The assertions report discovery, binding, admission, architecture, workflow where applicable, and computation individually. Architecture checks source-backed capability exposure and implementation. Workflow checks connected transitions and the required correlation keys for durable handoffs. The pinned Narys case also grades progression through evidence verification and onward to the publication decision. It checks the behaviour group and the semantic interpretation separately, using exact computational occurrences and admitted support from the hosted submission associated with the sealed job. The evaluation record documents hosted usage, timings, and the limits of the verified workflow.

The evaluation reports the retained source scope digest and inclusion and exclusion counts when the sealed job has them. Its coverage output counts `complete`, `partial`, and `not-assessed` records for each analysis kind present in the snapshot. Earlier recorded jobs remain readable and may omit the source scope summary.

## Evaluate a change to the Codex skill

For the pinned Narys case, set `NARYS_EVAL_NARYS_ARTIFACTS` to the job's `repository-artifacts` directory and run the recorded configuration with `--filter-pattern '^Narys repository$'`. Promptfoo verifies the contents and run identity of the findings saved by the job. The two discovery scores check that Codex cited the runnable and due-selection calls as a group and interpreted the due-selection call. The existing `behaviorGroup` and `interpretation` scores check what reached the sealed SIR. A failed discovery score points to the findings. A passing discovery score with a failed SIR score calls for inspecting binding and admission.

Replay the saved findings first. To measure a skill change, compare fresh runs with the prior and revised skill. Use dedicated workspaces at the same commit, source scope, model, and spend limit. Use the same grader for both runs. The source investigation package keeps the evaluator and its expected answers out of the model's input.

## Check deterministic binding

```sh
pnpm --filter @narys/app exec vitest run --config evals/extraction/vitest.config.ts
```

These local cases exercise the compiler and binder with fixed sources and findings. One keeps the function an entry actually calls and rejects an unrelated function. The other preserves different resolutions of a shared call across TypeScript projects and requires project context when the target is ambiguous. Run this suite separately while developing those fixes.

The recorded Narys case already checks the workflow from evidence verification to publication. It requires the path to include the expected checkpoint write, a later claim that carries the same work identity, and progression to the publication decision.
