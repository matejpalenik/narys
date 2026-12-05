# Semantic extraction — approved MVP design

## Objective

Replace agent-generated architecture graphs with one evidence-backed canonical SIR per admitted snapshot. Prioritize semantic coherence and a working vertical slice over unmeasured scaling needs.

```mermaid
flowchart TD
  A[Acquire pinned revision and inventory] --> B[TypeScript structural extraction]
  B --> C[Trusted handles, evidence and task schemas]
  C --> D[One repository-wide managed Codex session]
  D --> E[Ontology selection and bounded fact proposals]
  E --> F[Deterministic SIR assembly]
  F --> G[Mandatory admission gates and coverage]
  G --> H[Immutable snapshot and atomic publication]
  H --> I[Deterministic projection and inspector]
```

The single session can inspect the complete in-scope repository. Output batches are schema and transport boundaries, not isolated semantic analyses. Avoid new queues, per-callable agents, dynamic task graphs, vector indexes and incremental semantic extraction until the end-to-end baseline is reliable.

## Implementation responsibilities

| Stage | Contract |
|---|---|
| Inventory | Reuse pinned Git acquisition, file digests, project inventory, `.narysignore`, compiler context and analysis policy. |
| Structural extraction | TypeScript compiler AST/type checker; SCIP optional supporting symbol intelligence. Map supported declarations, modules, regions, actions, references and CFG to existing SIR kinds. |
| Control flow | Recursive builder for sequence, conditions, loops, switch, abrupt completion, short-circuit evaluation, await and token-qualified finally. Preserve unsupported constructs as explicit gaps. Do not use private compiler CFG APIs. |
| Semantic extraction | Use `.agents/skills/extract-semantic-model` in one managed session. Read the full authorized repository and structural SIR. Output selection, authorized SIR facts and advisory coverage. |
| Assembly | Resolve trusted identities, enforce producer authority, normalize/deduplicate, withhold conflicts, preserve independent provenance, reject dangling dependent facts. |
| Admission | Generated schema, canonical identity, graph integrity, ontology/SHACL, source-aware verification and independent coverage. Fail closed if a required validator is unavailable. |
| Publication | Use approved immutable SQLite snapshot design and publication fence. Preserve the last valid snapshot on failure; allow valid partial models only under coverage policy. |
| Evaluation | Use Promptfoo with thin adapters and existing deterministic tests; see `evaluation.md`. |

Canonical SIR and ontology identifiers remain unchanged. No canvas classification or layout is produced by extraction. No generic `EffectClaim` proposals are admitted until the vocabulary is approved. Semantic producer authorization and trusted identity anchors must be tested before publishing any specialist knowledge.

## Initial implementation order

1. Wire the executable draft.3 SIR and mandatory validators; retain source acquisition and artifact infrastructure.
2. Implement the structural extractor for the bank-account fixture; compare supported facts and CFG against the golden model.
3. Prepare one repository-wide semantic session using the new skill and real trusted task artifacts. Verify identity-slot allocation and evidence handles. Make bank-account semantic expectations achievable within those authorized slots.
4. Assemble and admit the snapshot; connect the approved persistence and projection contracts.
5. Run recorded and explicit live Promptfoo evaluations against the bank-account fixture. Add a small integrated Next.js reference using existing specialist evidence where suitable.
6. Re-onboard Narys and run the golden canvas acceptance journeys on extracted snapshots.

The ordering is a vertical-slice recommendation, not a change to the approved broader project roadmap. Do not implement compatibility graphs or retain the legacy selected-path pipeline as a permanent alternate authority.

## Release gates still outstanding

Provider-specific artifact delivery and session setup; production schema validation with Ajv; pinned ontology/SHACL integration and federation OWL release checks; actual TypeScript extraction and identity-slot allocation; semantic authorization and source-aware checks; admission and persistence integration; real Promptfoo evaluations; browser/Storybook acceptance. The reference packages and this skill specification are not a production pipeline.
