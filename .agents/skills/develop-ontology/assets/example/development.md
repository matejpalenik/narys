# Ontology development record: illustrative software effect slice

Record format: 1

Ontology slug: software-slice
Current stage: 7 (illustrative candidate; not human-approved)
Release: draft 0.1.0

The file models how a record can be used, not a fictitious interview. All cases and source identifiers are synthetic; no source files or actual extraction results are claimed. No human approvals are asserted.

## Current checkpoints

| Step | State | Reviewed revision | Approval | Verification |
|---|---|---|---|---|
| 1–7 | illustrative proposals | None | None | See package validation report |

## Step 1 — Determine domain and scope

Domain: source-described database effects. Purpose: inspect which operations write to a table and whether a migration refers to the same table. Non-goals: actual runtime commits, production table identity resolution, comprehensive software ontology, extraction and UI implementation.

| ID | Question | Expected answer |
|---|---|---|
| CQ-001 | Which source-supported insert claims refer to this table, and what qualifiers are known? | Exactly A and B in the complete synthetic graph, with their differing mechanisms and A's guard |
| CQ-002 | Does creation refer to the same target as insertion? | One create claim and matching table identity, independent evidence |
| CQ-003 | Can an unresolved operation remain visible without publishing a target claim? | Partial observation exists; no target claim in the incomplete graph |

## Step 2 — Consider reuse

Proposed: OWL 2 DL, SHACL Core, SPARQL, local Turtle, example.org demonstration namespace. No imports for the tiny example. Evaluate PROV-O alignment in a real project; not adopted here. No actual reuse decision or license is approved.

## Step 3 — Enumerate important terms

Operation, table, effect observation, supported claim, incomplete observation, insert claim, create-table claim, source span, revision, mechanism, condition, evidence role. See ontology annotations for candidate definitions.

## Step 4 — Define classes and hierarchy

The supported claim and incomplete observation are modeled as disjoint observation classes. Insert and create-table claims specialize the supported claim. Neither asserts actual execution. See `ontology.ttl` and `taxonomy.md`.

## Step 5 — Define properties (slots)

Operation and target roles are separate from the claim. A supported observation has independently identified evidence spans; an incomplete observation may have partial evidence without a target. See `relationships.md`. No binary shortcut is asserted.

## Step 6 — Define facets (constraints)

OWL domain/range gives meaning; SHACL requires explicit fields and evidence roles on data. The example uses separate spans for operation and binding. A claim missing a target should fail the specific minimum-count constraint. An incomplete observation with no target should remain valid. The example does not validate real source provenance, revision identity across entities, or the truth of evidence roles. These are additional checks for Narys.

## Step 7 — Create instances and verify

See `validation.json` for synthetic complete, incomplete, invalid fixtures and expected ASK assertions. Inspect actual validation reports before claiming checks passed.

## Change history

None. This is a draft teaching fixture.
