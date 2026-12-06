# Extraction evaluation

Use Promptfoo for extraction evaluation and experiment reporting. Keep ordinary deterministic unit/integration tests, SHACL/OWL release tests, Storybook and Playwright in their existing roles. Do not build a custom evaluation runner, dashboard, results database or judge orchestration.

## Evaluation unit

One pinned repository and extraction configuration per trial. A custom TypeScript provider invokes the real pipeline once, with one managed Codex session, or loads a recorded artifact. All assertions inspect the same result. Record the repository/revision, scope, ontology/SIR/skill/extractor/model versions, raw and admitted artifact digests, duration and actual usage/cost if reported. The provider should return a small evaluation envelope with relevant facts and artifact references; avoid passing entire repositories or unrelated evidence to judges.

## Datasets and assertions

| Dataset | Purpose |
|---|---|
| Bank account golden fixture | Exact supported structure and CFG, semantic roles, names, abstractions, unresolved target and forbidden SQL effect |
| Small integrated Next.js fixture | Specialist module selection, HTTP, auth, database, frontend and bridge claims; reuse available fixtures |
| Pinned Narys revision | Real repository architectural understanding and canvas usefulness |

| Check | Mechanism |
|---|---|
| Output schema, admission and graph integrity | Built-in JSON Schema assertion where applicable; thin custom assertion calling existing validators |
| Structural precision/recall, exact supported occurrences and CFG | Deterministic comparison against independently authored golden expectations |
| Evidence integrity and required/prohibited facts | Existing source and assertion checks |
| Semantic names, architectural responsibilities and behavioural abstractions | Explicit rubric plus LLM judge and human review |
| Duration and usage | Provider metadata and Promptfoo reporting |
| Golden canvas experience | Existing projection, Storybook and browser acceptance tests against extracted snapshot |

A deterministic failure cannot be overridden by a favorable LLM judge. Measure precision and recall only in the reference scope with complete expectations. Preserve separate metrics; do not collapse into one confidence score. No unsupported established claim in evaluated cases. Require all supported golden structural facts and critical navigation expectations. Initially record cost and latency; avoid arbitrary semantic percentage thresholds.

## Developer workflow

The evaluation application lives in `apps/evals`. Use its commands to validate cases, inspect a dry run, replay retained outputs or compare compatible variants. Ordinary CI verifies the harness offline. [Developer guide](../../apps/evals/README.md) · [Case authoring](../../apps/evals/datasets/extraction/README.md)

The historical source-first evaluation used four pinned cases and read sealed SQLite snapshots. Its archived assets and results remain available. The current registry starts empty. [Historical grader](../../apps/evals/legacy/extraction/README.md) · [Evaluation record](https://github.com/matejpalenik/narys/blob/57d69f7b881cd81b4bb93add5c90f47ecee50ed2/docs/implementation/source-first-semantic-extraction/EVALUATION.md)
