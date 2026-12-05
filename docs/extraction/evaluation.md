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

## Recommended repository layout

```text
evals/extraction/
  promptfooconfig.yaml
  providers/
    NarysExtractionProvider.ts
    RecordedExtractionProvider.ts
  assertions/
    StructuralAssertions.ts
    SemanticAssertions.ts
    EvidenceAssertions.ts
  datasets/
    bank-account.yaml
    nextjs.yaml
    narys.yaml
  rubrics/
    architectural-understanding.md
    semantic-naming.md
    behavioral-abstraction.md
```

This is an implementation specification, not an installed Promptfoo configuration. Pin a compatible Promptfoo version and verify its current provider and assertion APIs at implementation. Prefer one provider adapter and shared domain assertions over extra abstractions; add files only as needed. Reuse existing ontology, SIR and projection golden artifacts rather than duplicate reference data. Preserve representative original pipeline outputs for comparable baseline measurements if available; do not retain the old pipeline solely for comparisons.

Use recorded outputs for repeated assertion development. Explicitly initiate potentially billable extraction/judge evaluations. Keep results local and disable unnecessary telemetry/sharing. Treat extracted source and evidence as proprietary; send judges only authorized, relevant excerpts. Use recorded evaluation in normal CI and run live extraction explicitly at milestones.
