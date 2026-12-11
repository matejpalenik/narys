# Historical extraction evaluation

The pinned source-first evaluation used four recorded cases and a disposable SQLite workspace. The dataset, provider, configuration, and original instructions are preserved as text. Their paths and live workspace assumptions describe that run. Use the evaluation record to interpret the historical results. [Source-first evaluation](https://github.com/matejpalenik/narys/blob/57d69f7b881cd81b4bb93add5c90f47ecee50ed2/docs/implementation/source-first-semantic-extraction/EVALUATION.md)

The offline grader tests exercise the historical assertion and evidence code with the original expectations stored here. The current case registry excludes these assets because their sealed-workspace format and reviewed expectations require a separate migration. [Historical expectations](evaluation-expectations.json) · [Current harness](../../README.md)

The standalone binding probes keep their original expectations. Run them with
`pnpm --filter @narys/evals run test:legacy-binding`. Three probes fail on the
pre-migration revision and the migrated copy. They cover an unrelated capability
implementation and two aspects of cross-project target resolution. The harness
CI runs the passing historical grader tests with its unit tests. The standalone
probes retain their separate command.
