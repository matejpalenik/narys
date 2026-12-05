# Apply the extraction skill replacement

This archive replaces the legacy extraction skill with the repository-wide SIR enrichment skill. It also records the approved extraction and Promptfoo evaluation designs.

1. Ensure the consolidated SIR `0.1.0-draft.3` is installed at `docs/sir/executable/`, with matching federation and registry files. Run its input-pin verification and test suite.
2. Remove the old `.agents/skills/extract-semantic-model/` directory, including old fragment schemas, skill-local ontology catalogue and legacy select/extract references. Extract this archive into the repository root. Do not remove `develop-ontology` or change the approved ontology/SIR/projection artifacts.
3. Use `docs/extraction/README.md` and `evaluation.md` for the upcoming implementation. The legacy runtime adapter is not compatible with this skill until it has been rewritten for trusted SIR tasks, source access, artifact verification and admission. Do not point the old hosted job at the new skill as if it were a drop-in transport replacement.

The schema files inside the skill are solely for the outer selection and advisory coverage artifacts. All fact-proposal schemas must be generated from the actual trusted tasks using the approved executable SIR. They are intentionally not duplicated here.

The `validation-results.json` file records checks of this delivered package only. No live managed Codex or Promptfoo runs were initiated. No application or ontology files were edited.
