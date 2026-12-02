# Ontology modeling rules

## Distinctions

| Construct | Use | Example |
|---|---|---|
| Class | Set of individuals with a shared defining meaning | DatabaseTable |
| Individual | Particular referent | The `public.files` table of database X in schema snapshot Y |
| Subclass | Necessary membership in the superclass | Every relational table is a data structure (if defined that way) |
| Object property | Directed relation between individuals | hasColumn |
| Datatype property | Relation to a literal | columnName |
| Annotation | Documentation about an ontology term | label, definition, synonym |
| Concept scheme | Controlled vocabulary for navigation/classification | SKOS categories |
| Shape | Conditions on a graph for a specific data use | A published assertion requires one source revision |

Use examples and counterexamples before formal axioms. Define classes by genus and distinguishing feature where possible. Do not confuse `is-a` with `part-of`, containment, implementation inheritance, membership or UI nesting. Model identity conditions; role and state may change without creating a new individual. Multiple inheritance is permitted when all memberships are true, not because fields happen to overlap. Explicitly justify equivalence, disjointness, covering axioms and property chains. Inspect inferred superclass relations. Unintended hierarchy cycles imply equivalence, not simply a graph layout issue. Do not make a class for every concrete object or every attribute value; distinguish when the difference matters for the questions.

## Logic versus validation

OWL is open-world: a missing assertion may be unknown. OWL does not assume distinct IRIs refer to distinct individuals. State distinctness where the domain warrants it; never use `owl:sameAs` to express merely similar names. An OWL domain or range axiom can infer a subject/object's type; it does not reject a wrongly typed field by itself. Multiple global domain or range axioms mean intersection, not alternatives; use union or separate predicates where genuinely needed. A universal restriction does not imply existence. OWL maximum cardinality and functionality can imply equality rather than reject duplicate values. A minimum restriction can be satisfied by an unnamed individual; it does not guarantee a materialized value. Avoid careless transitivity, inverse functionality, property chains and cardinality restrictions on non-simple properties in OWL 2 DL.

Use SHACL when the application requires stated or inferred data to satisfy a shape. State graph selection and entailment regime. Use `sh:minCount`, `sh:maxCount`, datatype/class, node kind, logical and SPARQL constraints as needed. Validate raw asserted data where evidence presence matters; reasoned input may hide a missing explicit fact. A SHACL failure is a data-conformance result, not automatically a logical contradiction. A SHACL pass is not proof of truth or completeness in the real world.

| Question | Correct mechanism |
|---|---|
| Are classes and axioms logically coherent? | Profile-compatible reasoner on ontology/import closure |
| Must a record contain a named, typed field? | SHACL shape on agreed graph |
| Can the knowledge base answer a question? | SPARQL or explicit entailment test plus expected results |
| Does evidence really support the claim? | Source/expert review and extraction tests |
| Is the UI summary faithful? | Projection algorithm tests with concrete cases |

Keep constraints only where justified by the domain or a documented consumer contract. Model exception and unknown cases explicitly rather than weakening a universal definition for convenience. Avoid ontology classes for software-specific implementation constructs unless the use cases need those constructs.

## Reuse and evolution

Examine original definitions, axioms, imports and mappings. Use a canonical term directly when semantics match; define local specialization or mapping when narrower/different. `owl:equivalentClass`, `owl:equivalentProperty` and `owl:sameAs` assert strong equivalence; do not use them for approximate crosswalks. Use SKOS mappings for concept schemes as appropriate, not as an OWL equivalence substitute. Pin imported versions, inspect licensing and test the full import closure offline. Prefer minimal reuse with documented scope. Version breaking semantic changes, preserve previous releases, mark deprecated terms and provide explicit mappings. Do not change meaning to accommodate an incorrect fixture.
