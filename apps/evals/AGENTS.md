# Evaluation workspace instructions

## Frozen release tests

- Use development cases to improve the system and validation cases to compare candidates. During ordinary development, skill tuning, and verification, exclude `datasets/holdout/` case contents and detailed holdout results from reads, searches, edits, and evaluation inputs.
- Obtain separate human authorization to author, review, refresh, or run holdout cases. Pin approved fixtures, golden answers, and scoring metadata to an exact revision. Preserve those inputs during ordinary development.
- Assess a frozen release candidate in a separate evaluation checkout. Give the extractor the permitted source and its extraction resources. Keep golden answers, raw logs, and per-case diagnostics in the evaluation environment. Share aggregate results with the tuning team. Retire a fixture family if its details inform tuning. Store blind holdout assets where the tuning environment has no read access. [Dataset governance](docs/DATASETS.md#protected-holdout-dataset)
- Keep holdout updates in a dedicated pull request in restricted storage. The CI guard rejects changes under `datasets/holdout/` unless the maintainer approves the exact pull request head. [Holdout path guard](../../.github/workflows/holdout-guard.yml)
