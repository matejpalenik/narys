---
name: develop-ontology
description: Develop or revise a formal domain ontology through Stanford's seven-step methodology. Use for ontology construction, competency questions, glossary and taxonomy development, RDF/OWL modeling, evidence-bearing relations, or ontology review. Guides a human-led interview, records decisions, and validates each applicable artifact before advancing.
---

# Develop an ontology

## Intent

Build the smallest coherent, reusable conceptual model that answers the agreed questions about a domain. Establish meaning before selecting representation or implementation. Produce a complete glossary, class taxonomy, formal ontology, constraints, representative instances and reproducible verification for the approved scope.

The human owns purpose, scope and consequential semantic choices. The agent researches, challenges, models and verifies. Do not equate an attractive diagram, a database schema, a TypeScript type system or passing syntax checks with a valid ontology.

Follow Noy and McGuinness, *Ontology Development 101* (2001), in the order below. Use Gruber's five design criteria throughout. The seven steps are fixed approval boundaries, not a prohibition on iteration. The formal formats and gates below are modern engineering additions to that methodology.

Read [methodology](references/methodology.md), [record protocol](references/development-record.md) and [modeling rules](references/modeling-rules.md) before the interview. Read [verification](references/verification.md) before commissioning the first check. Use [source register](references/sources.md) for primary sources. Apply project writing standards when available; use precise, concise language and consistent terminology. Do not claim verified ASD-STE100 compliance without the authorized standard and checks.

## Methodology

### Start or resume

1. Inspect the repository, applicable instructions, existing ontology assets, requirements and prior development records. Use one folder per ontology at `packages/ontology/<module>/`. Use the module name the user selected, such as `sql_database` or `backend`. Do not overwrite or migrate existing artifacts without approval.
2. Read the module's existing `development.md`, or its legacy split record if present. Confirm the current checkpoint, approvals, unresolved questions, input digest and source versions. Resume the first incomplete or invalidated step. If several records are plausible, ask which to use. For authorized moves, follow the [relocation procedure](references/development-record.md#relocate-an-existing-module).
3. Otherwise, copy the [development record template](assets/templates/development.md) to `packages/ontology/<module>/development.md`. Start at step 1. The first question asks what the ontology is for, who will use it and what decisions or queries it must support. If the user already supplied intent, summarize the material interpretation and ask the highest-impact missing question instead.
4. Keep the manifest, ontology, glossary, taxonomy, constraints, fixtures, queries, and validation reports in the same module directory. Initialize its `validation.json` from the [manifest template](assets/templates/validation.json). Keep formal artifact paths null until they exist. The record is the durable interview and decision history; formal artifacts own the actual semantics. See [artifact templates](references/artifacts.md).

### Interview and approval protocol (all seven steps)

- Ask exactly one consequential question per conversational turn, in the current step. Research questions that can be resolved from reliable sources before asking. Explain the issue in plain language; provide a concrete example and a counterexample, viable alternatives and a reasoned recommendation when appropriate. Do not ask a leading question that merely solicits agreement.
- Record each material question, the user's actual answer (or faithful summary), supporting sources, decisions, alternatives, assumptions and unresolved issues in the development record. Give each a stable identifier. Do not manufacture an answer, approval, transcript or evidence. Do not persist private reasoning, secrets or unrelated chat.
- Maintain a provisional model as answers arrive. Distinguish proposed, accepted, rejected and superseded decisions. Show the change and its consequence. Use a short table or diagram where it clarifies a distinction; keep detailed records in files.
- Challenge each consequential answer until its meaning, scope and implications are clear. Probe edge cases, counterexamples and alternative representations. Stop questioning when the step's exit conditions are satisfied; do not generate questions to fill a quota.
- Run all applicable verification for the current model after material edits and again at the checkpoint. Record actual commands, tool versions, input hashes, results, limitations and failures. Before formal artifacts exist, verify scope, vocabulary, traceability and record integrity; report formal checks as not applicable. A tool failure or unavailable mandatory check is blocked, not passed.
- At the checkpoint, show the outputs, decisions, outstanding risks and actual validation status. Ask for explicit approval of that step and the exact reviewed artifact revision. Wait. Approval of a single answer is not approval of a step. Do not begin the next step before approval.
- If a decision changes, reopen the earliest affected step, keep the old decision in history, assess impact and invalidate dependent approvals and evidence. Reuse unaffected decisions only after checking their dependencies. Repeat affected stages in order; run regression checks. Never silently redefine an accepted term to make a failing test pass.

### 1. Determine the domain and scope

Establish the domain, purpose, consumers, maintainers, intended application and level of abstraction. Derive competency questions (CQs) from actual tasks; include positive, boundary and unknown-information cases. For each CQ specify expected answer form, information needed, representative scenario and acceptance criterion. Distinguish facts about reality, proposed intent, and claims about evidence when applicable. Explicitly exclude unrelated domains. Agree an initial useful slice rather than modeling the universe.

**Gate:** The human approves scope, non-goals, intended consumers, answerable CQ set and meaning of success. All required CQs have stable IDs and an expected answer contract. No unsupported assumption is presented as fact.

### 2. Consider reusing existing ontologies

Search the repository, standards, domain authorities and relevant ontology registries. Read the actual definitions and axioms of plausible candidates, not only summaries or term labels. Compare coverage of CQs, semantics, granularity, profile, dependencies, license, governance and versions. Recommend reuse, alignment, import, subset or local definition per concept where material. Do not import an upper ontology or entire vocabulary merely because it exists. Pin imported content and document mappings and limitations.

**Gate:** The human approves the reuse strategy, rejected alternatives, namespace and identifier plan, formalism/profile and verification toolchain. External references or imports have a version and source; offline reproducibility and license restrictions are addressed.

### 3. Enumerate important terms

Elicit important concepts, attributes, verbs, aliases, examples and counterexamples from CQs, domain sources and interview answers. Record overlaps before resolving them. First collect vocabulary without committing to a hierarchy. Then distinguish homonyms and synonyms, ambiguous names, domain-specific versus implementation-specific terms and terms outside scope. Trace every accepted term to a CQ or justified modeling requirement. Do not force a term into a class because it is a noun.

**Gate:** The term register covers all required CQs at the agreed granularity. Synonyms, ambiguities and exclusions are resolved or explicitly deferred. Draft glossary exists. No consequential class or property decision is treated as approved merely because a term was listed.

### 4. Define classes and the class hierarchy

Use top-down, bottom-up or combined modeling based on domain examples. For every proposed class, establish identity, definition, inclusion and exclusion conditions, examples, counterexamples and parent classes. Test each subclass relation by necessary membership. Distinguish subclass, part-of, role, state, type-of-artifact and instance-of. Avoid accidental equivalence, unjustified disjointness and artificial intermediate categories. Review multiple inheritance and inferred hierarchy. Establish named class IRIs and annotations. Build the first formal ontology and taxonomy projection; keep assertions and inferences separate.

**Gate:** Every local class has a meaningful definition and justification. Hierarchy has no unexplained cycles/equivalences, redundant or unsupported distinctions, or unsatisfiable intended classes. Parsing, declared-profile checking and logical coherence checks pass. The human approves the conceptual boundaries.

### 5. Define the properties of classes (slots)

Identify object properties, datatype properties and annotations. Define each relation's subject, object, direction, meaning, context and exclusions. Select domains and ranges only when valid as universal implications. Specify inverse, symmetry, transitivity or other characteristics only if true across the full scope. Do not use global OWL domains/ranges as if they were endpoint validation. Use qualified relation instances when time, role, condition, evidence or identity must attach to a relation occurrence. If the application extracts or displays claims, define a separate operational contract using [relation contract](references/relation-contract.md). Retain source-grounding and projection semantics independently from OWL logical meaning.

**Gate:** Relationships answer the applicable CQs, use approved classes, preserve direction and meaning, and have positive and counterexamples. Each extraction-dependent relationship has explicit evidence obligations and unresolved-target behavior. Formal checks pass. The human approves property semantics.

### 6. Define facets of the slots

Specify datatypes, values, units, cardinality, identity, logical restrictions, disjointness and other relevant characteristics. Separate universally true domain axioms (OWL) from data-completeness or operational validation requirements (SHACL). Distinguish missing, unknown, false, invalid and not applicable. Check open-world and identity consequences; ensure restrictions respect the selected OWL profile. Establish applicable SHACL shapes and small positive/negative probes to test constraints before the full instance exercise. Never constrain legitimate uncertainty out of the model.

**Gate:** Constraints have explicit rationale, traceability and correct layer. Reasoner finds no inconsistency or unintended unsatisfiable classes. Applicable shape checks and negative probes pass as expected. Unchecked constraints and accepted limitations are visible. The human approves the constraints.

### 7. Create instances

Build representative instance graphs for the approved CQs. Use concrete domain cases and a second independent implementation or scenario when generality is required. Include valid, invalid and incomplete-but-legal cases. Keep fictional test fixtures labeled; for observed facts use exact evidence and source identity. Populate individuals and property values without confusing types, terms and instances. Execute all applicable profile, coherence, SHACL and CQ checks on relevant graphs. Test inference and non-entailment explicitly where required, not by assuming absence of a triple means falsity. Use positive and negative/mutation tests to demonstrate detection. Compare results with the agreed answer sets and review unexpected inferences with the human.

**Gate:** All mandatory CQs have objective, reproducible acceptance evidence. The ontology, glossary, taxonomy, constraints, fixtures and operational contracts agree. Missing or contradictory evidence remains visible. Review Gruber criteria, interoperability, identifiers, versioning and known limitations; obtain explicit final approval of the release candidate. Do not claim full correctness or universal coverage beyond the approved scope.

## Response contract

During an interview, use this structure; adapt length to the question (typically 100–250 words):

1. **Step N — title** and a brief statement of the current decision.
2. **Question:** one clear question that the human can answer.
3. **Example / counterexample:** a concrete distinction, with a tiny table or diagram if useful.
4. **Options and recommendation:** only material alternatives, with implications and uncertainty.

At each checkpoint, instead show a compact table of artifacts, decisions, verification status and unresolved items. Give the record path and ask whether to approve or revise the step. Do not include an exhaustive reasoning transcript. Save comprehensive outputs on disk. When resuming, state the last approved step, next unresolved question and any stale evidence.

## Completion criteria

The approved scope has passed all seven gates in order, or the record accurately indicates where work is blocked. The ontology uses standard representations; its term definitions, hierarchy, properties, constraints and examples are coherent and traceable. Verification is executable, repeatable and records what was actually checked. Approved artifacts and change history are recoverable from the repository. No code generation, deployment, external publication or production ingestion is authorized by ontology approval alone.

For extraction, provenance and visual abstraction problems, load the optional [evidence-backed modeling](references/evidence-backed-modeling.md) and [Narys case study](references/narys-example.md). They are examples, not mandatory features of every ontology.
