# Methodology and quality criteria

## Methodological basis

Use Noy and McGuinness (2001), [Ontology Development 101](https://protege.stanford.edu/publications/ontology_development/ontology101-noy-mcguinness.html), section 3, as the sequence; sections 4–6 supply hierarchy, property and naming guidance. It describes a modeling approach, not a universal conformance standard. Their original examples use frame-based slots; translate the intent into RDF/OWL and SHACL without treating frame semantics as identical to OWL semantics.

| Stage | Key decision | Questions to ask when unresolved |
|---|---|---|
| 1. Scope | Required answers and granularity | Who needs the answer? What action follows from it? What is out of scope? What does an unknown answer mean? |
| 2. Reuse | Reuse or define | Does an existing term mean exactly the same thing? Is importing its axioms acceptable? Can a mapping suffice? |
| 3. Terms | Vocabulary | Which terms occur in real cases? Which are synonyms? Which are overloaded? What is missing to answer a CQ? |
| 4. Classes | Taxonomy and identity | Is every child necessarily a parent? Is this a role, state, part or individual? What would be a counterexample? |
| 5. Properties | Relation semantics | What exactly does this edge assert? What does it not assert? Can the inverse or composition hold universally? |
| 6. Facets | Logical versus validation constraints | Is this a fact of the domain, a data-entry obligation or a convention? How should missing information be treated? |
| 7. Instances | Use and verification | What is the expected answer? Can another independent case use the same concepts? Which invalid fixture must fail? |

Use mixed top-down and bottom-up modeling when helpful. Do not impose numeric class or subclass counts, mandatory disjointness, fixed numbers of CQs, or a particular upper ontology. Stanford discusses class count as a modeling heuristic, not a universal rule. Later work can expose earlier mistakes. Explicitly reopen affected steps rather than forcing the model to fit an initial classification.

## Gruber criteria

From [Gruber, 1993](https://tomgruber.org/writing/ontolingua-kaj-1993/). Review each at every material checkpoint, concentrating on the relevant ones.

| Criterion | Practical review question |
|---|---|
| Clarity | Does a definition identify its referent precisely, with examples and exclusions? |
| Coherence | Do the axioms and expected inferences agree with the intended meaning? |
| Extendibility | Can a justified new concept be introduced without changing existing meanings? |
| Minimal encoding bias | Is the conceptual model independent of arbitrary storage, language and serialization choices? |
| Minimal ontological commitment | Is each claim or constraint necessary for the use case, without needlessly restricting future interpretations? |

## Competency questions

A CQ is a question the ontology and representative knowledge base are expected to answer. Specify a consumer, answer shape, relevant scope, assumptions and expected result. Distinguish a CQ from an extraction requirement, application requirement or inference requirement. Questions may require queryable instance data, OWL entailments, application projection or external evidence. Select the appropriate verification mechanism. An ontology without individuals cannot answer instance-specific questions. No required CQ is approved for release without a test or a recorded, objective acceptance procedure and actual result.

Do not make model size a quality goal. Trace concepts and properties to questions or necessary logical support. For each new concept, ask what becomes unanswerable or ambiguous without it.
