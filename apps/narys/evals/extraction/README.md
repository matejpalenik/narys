# Canonical extraction evaluation

The recorded configuration loads one sealed snapshot per trial from the specified local SQLite database. It opens the database read-only. The live configuration uses the regular workspace worker for one selected dataset and waits for its pinned revision to reach a terminal outcome. Both configurations give Promptfoo a small evaluation result with canonical record counts, transition counts, specialist facets, coverage, and the snapshot identity.

Run from the application package with the Promptfoo version pinned for this harness.

```sh
PROMPTFOO_DISABLE_TELEMETRY=1 npx --yes promptfoo@0.127.0 eval \
  --config evals/extraction/promptfooconfig.yaml --no-cache
```

Set `NARYS_EVAL_<DATASET>_DATABASE`, `NARYS_EVAL_<DATASET>_WORKSPACE`, and `NARYS_EVAL_<DATASET>_REVISION` for `BANK_ACCOUNT`, `NEXTJS`, and `NARYS`. These variables refer to real sealed results at exact Git commits. Authored golden fixtures stay separate from the evaluated extraction.

For a live trial, select the live configuration and filter to one dataset. Supply the existing worker settings for the same dedicated workspace and database. Set the workspace up at the evaluation revision before starting the trial. A previously completed job supplies its sealed result. A new job uses the normal managed session and its configured spend policy. Keep reports local.

The current assertions check selected computational facts and required specialist classifications. Full normalized golden comparison, semantic rubrics, and usage reporting remain separate acceptance work.
