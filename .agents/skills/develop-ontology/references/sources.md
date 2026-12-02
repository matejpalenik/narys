# Source register

The primary methodology is Stanford's Ontology Development 101. The other sources inform the formal representation, quality checks and workflow extensions. This is an adaptation, not a reproduction or a claim of endorsement.

| ID | Primary source | Application |
|---|---|---|
| S01 | Noy, N. F. and McGuinness, D. L. (2001), [Ontology Development 101: A Guide to Creating Your First Ontology](https://protege.stanford.edu/publications/ontology_development/ontology101-noy-mcguinness.html), §§3–6 | Seven steps, CQ-led scoping, reuse, class/subclass semantics, property modeling, iterative revision |
| S02 | Gruber, T. R. (1993), [A Translation Approach to Portable Ontology Specifications](https://tomgruber.org/writing/ontolingua-kaj-1993/), Knowledge Acquisition 5(2), 199–220 | Five design criteria and representation independence |
| S03 | W3C, [RDF 1.1 Concepts and Abstract Syntax](https://www.w3.org/TR/2014/REC-rdf11-concepts-20140225/) and [Turtle](https://www.w3.org/TR/turtle/) (2014) | RDF data model, IRIs and standard concrete syntax |
| S04 | W3C, [OWL 2 Primer](https://www.w3.org/TR/owl2-primer/), second edition (2012); [Direct Semantics](https://www.w3.org/TR/owl2-direct-semantics/); [Profiles](https://www.w3.org/TR/owl2-profiles/) | OWL semantics, reasoning and expressivity constraints |
| S05 | W3C, [SHACL](https://www.w3.org/TR/shacl/) (2017) | Graph-validation obligations and reports |
| S06 | W3C, [SKOS Reference](https://www.w3.org/TR/skos-reference/) (2009) | Controlled concept schemes and labels |
| S07 | W3C, [SPARQL 1.1 Query](https://www.w3.org/TR/sparql11-query/) (2013) | Executable competency-question assertions |
| S08 | W3C Working Group Note, Noy and Rector (eds.), [Defining N-ary Relations on the Semantic Web](https://www.w3.org/TR/swbp-n-aryRelations/) (2006) | Qualified relations and distinguishing relations from claims about relations |
| S09 | W3C, [PROV-O](https://www.w3.org/TR/prov-o/) (2013) | Reusable provenance vocabulary, where justified |
| S10 | [OBO Foundry principles](https://obofoundry.org/principles/fp-000-summary.html), especially [textual definitions](https://obofoundry.org/principles/fp-006-textual-definitions.html) | Optional inspiration for definitions, stable identifiers and versioning; no claim of OBO compliance or mandate for biomedical conventions |
| S11 | ROBOT [validate-profile](https://robot.obolibrary.org/validate-profile.html) and [reason](https://robot.obolibrary.org/reason.html) | Profile checks, inconsistency/unsatisfiable class detection |
| S12 | Apache Jena [command-line tools](https://jena.apache.org/documentation/tools/), [ARQ CLI](https://jena.apache.org/documentation/query/cmds.html), [SHACL](https://jena.apache.org/documentation/shacl/index.html) | RDF syntax checks, SHACL, SPARQL ASK tests |
| S13 | [01clauding/claude-ontology-skill](https://github.com/01clauding/claude-ontology-skill/blob/main/skills/ontology/SKILL.md), reviewed blob `714bb003959960deb3c856279ff584ea40e99821` | Inspiration for a guided skill and concrete checkpoints; TypeScript mappings are not formal ontology axioms |

The mandatory human gates, Markdown ledger, evidence contracts, artifact layout, validation runner and regression suite are project conventions introduced by this skill. They are not Stanford requirements. Stanford's slots are not equivalent in all respects to OWL properties or SHACL shapes. A formal vocabulary, application data model and validation policy have distinct semantics.
