# Extraction validation dataset

These registered cases use independently authored fixture families. Each has a frozen source, approved partial golden answers, and reviewed coordinate equivalents. [Dataset rules](../../../docs/DATASETS.md#validation-dataset)

- [Fixed listening port validation](software-port-validation-role/README.md)
- [Report read retry](software-report-read-retry-role/README.md)
- [Preview line preparation group](software-preview-line-group/README.md)

List the partition with `pnpm eval:list --classification validation --profile smoke`. Select a single case with `--case CASE_ID`. The smoke profile uses discovery mode for all three cases.
