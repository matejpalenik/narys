# Historical extraction evaluation

The pinned source-first evaluation used four recorded cases and a disposable SQLite workspace. The recorded checkout contains the dataset, provider, configuration, and instructions for that run. Use the evaluation record to interpret its results. [Recorded checkout](https://github.com/matejpalenik/narys/tree/f3d9f34d5fd19379c7978f4c8a8857849a4cc5e9/apps/evals/legacy/extraction) · [Source-first evaluation](https://github.com/matejpalenik/narys/blob/57d69f7b881cd81b4bb93add5c90f47ecee50ed2/docs/implementation/source-first-semantic-extraction/EVALUATION.md)

The offline grader tests exercise the historical assertion and evidence code with the original expectations stored here. The current case registry excludes these assets because their sealed-workspace format and reviewed expectations require a separate migration. [Historical expectations](evaluation-expectations.json) · [Current harness](../../README.md)

The standalone binding probes keep their original expectations. Run them with
`pnpm --filter @narys/evals run test:legacy-binding`. Three probes fail on the
pre-migration revision and the migrated copy. They cover an unrelated capability
implementation and two aspects of cross-project target resolution. The harness
CI runs the passing historical grader tests with its unit tests. The standalone
probes retain their separate command.
