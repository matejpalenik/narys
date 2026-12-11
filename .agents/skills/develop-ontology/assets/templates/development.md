# Ontology development record: <name>

Record format: 1

Ontology slug: <slug>
Owner: <owner, if known>
Working directory: `packages/ontology/<module>/`
Current stage: 1
Next action: Establish intent and intended use.
Release: draft

## Current checkpoints

| Step | State | Reviewed revision / digest | Approval reference | Verification |
|---|---|---|---|---|
| 1 — Domain and scope | pending | — | — | Not run |
| 2 — Reuse | pending | — | — | Not run |
| 3 — Terms | pending | — | — | Not run |
| 4 — Classes | pending | — | — | Not run |
| 5 — Properties | pending | — | — | Not run |
| 6 — Facets | pending | — | — | Not run |
| 7 — Instances | pending | — | — | Not run |

## Step 1 — Determine domain and scope

### Purpose and boundaries

| Field | Approved value / open question |
|---|---|
| Domain | TBD |
| Purpose and intended use | TBD |
| Users and maintainers | TBD |
| Level of abstraction | TBD |
| In scope | TBD |
| Out of scope | TBD |
| Known limitations | TBD |

### Competency questions

| ID | Question and consumer | Scope / assumptions | Expected answer and case | Verification reference | Required? |
|---|---|---|---|---|---|
| CQ-001 | TBD | TBD | TBD | TBD | Yes |

### Interview and decisions

Use the question/decision entry format below. Remove the example placeholders as actual entries are recorded.

## Step 2 — Consider reuse

| Candidate and version | Relevant terms / axioms | CQ coverage | Compatibility, license, risks | Decision and reason | Source |
|---|---|---|---|---|---|
| TBD | | | | | |

Record namespace, ontology/version IRI, representation, profile, toolchain, import policy, versioning and applicable licensing decisions here. Do not silently import or select a license.

### Interview and decisions

## Step 3 — Enumerate important terms

| Term ID | Candidate label / aliases | Meaning in examples | Ambiguity or overlap | CQ refs | Disposition / canonical IRI |
|---|---|---|---|---|---|
| TERM-001 | TBD | | | | proposed |

### Interview and decisions

## Step 4 — Define classes and hierarchy

Record accepted modeling choices, not a duplicate full hierarchy. Link the ontology and taxonomy projection. Document identity, key distinctions, examples, counterexamples and any intentional equivalence or overlap requiring explanation.

### Interview and decisions

## Step 5 — Define properties (slots)

Link canonical properties and, when applicable, the operational relationship contract. Record consequential choices about participant roles, semantics, direction, inverse, inference, context and evidence.

### Interview and decisions

## Step 6 — Define facets (constraints)

Link OWL restrictions, SHACL shapes and constraint probes. Explain which obligations are logical, graph-validation, extraction or consumer rules. Record the agreed treatment of missing and unknown data.

### Interview and decisions

## Step 7 — Create instances and verify

| CQ ID | Fixture / source revision | Expected result | Check / method | Observed result and report | Status |
|---|---|---|---|---|---|
| CQ-001 | TBD | TBD | TBD | Not run | pending |

Record representative positive, negative, incomplete-but-legal and independent implementation cases, and the final quality review. Link all immutable artifacts for the release candidate.

### Interview and decisions

### Final release checkpoint

| Item | Value |
|---|---|
| Ontology / version IRI | TBD |
| Release version | TBD |
| Formal artifact digests / revision | TBD |
| Required verification report | TBD |
| Unresolved limitations | TBD |
| Approval | Not approved |

## Validation history

| ID | Stage | Tool and version / command | Input digest or exact revision | Result and limitations | Report |
|---|---|---|---|---|---|
| — | — | — | — | Not run | — |

## Source register

| ID | Author / owner, title | URL or path | Version / revision and section | Evidence and limitations |
|---|---|---|---|---|
| — | — | — | — | — |

## Change history

| Change | Prior decision / approval | Reason | Impact and invalidated steps | Replacement / reapproval |
|---|---|---|---|---|
| — | — | — | — | — |

## Entry format

Copy into the relevant step. Entries are not approvals of a whole stage.

### Q-<number> — <short decision title>

- Question: <actual question>
- Alternatives and example: <material options and trade-offs>
- Answer: <verbatim or explicitly marked faithful summary; pending if unanswered>
- Evidence: <source IDs and relevant scope>
- Decision: DEC-<number> — <accepted/proposed/rejected/superseded; rationale>
- Impact: <CQ/term/IRI refs, affected steps or unresolved dependency>
- Record origin: <human answer, research, proposed agent modeling or observed check>
