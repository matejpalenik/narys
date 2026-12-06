# Artifact contract

Start with the record and add artifacts when their stage needs them. Use one folder per independently versioned ontology. Put its development record, approval snapshots, verification and working artifacts together. This layout is a project convention.

```text
packages/ontology/
  <module>/
    development.md           # canonical interview and decision history
    ontology.ttl             # authoritative OWL axioms and annotations
    glossary.md              # human-readable vocabulary and term definitions
    taxonomy.md              # projection of the asserted class hierarchy
    shapes.ttl               # data validation contract
    relationships.md         # optional extraction/qualification/projection policy
    validation.json          # local validation manifest
    fixtures/                # valid and invalid RDF instance graphs
    queries/                 # CQ assertions and rule probes (.rq)
    imports/                 # only if pinned local imports are needed
    validation-reports/      # validation reports and approval snapshots
```

Optional: a separate `taxonomy.ttl` using SKOS for genuine concept schemes (not a duplicate class hierarchy), named graph datasets for observations, additional module files when required. For large ontologies, use a root entry point and explicit module/import strategy; document a local import closure build for reproducibility. Do not generate all formats by default.

| Concern | Canonical artifact |
|---|---|
| Intent, CQs, decisions and approval | Development record |
| Class/property definitions and annotations | OWL ontology |
| Class hierarchy | OWL `rdfs:subClassOf` axioms; human taxonomy is a projection |
| Concept scheme broader/narrower, if required | SKOS graph |
| Data-conformance obligations | SHACL shapes |
| Evidence acquisition and presentation semantics | Optional relationship operational contract |
| Representative individuals | RDF fixtures or versioned knowledge-base data |
| Expected answers | Approved CQ entries in record and referenced executable tests |
| Run results | Reports for exact checked inputs |

Use [glossary](../assets/templates/glossary.md), [taxonomy](../assets/templates/taxonomy.md) and [relationships](../assets/templates/relationships.md) templates as needed. Define classes and properties in clear prose using `rdfs:label` and `rdfs:comment` or the project's adopted definition annotation (e.g. `skos:definition` explicitly declared as an annotation property where needed). Provide synonyms as annotations. Project canonical labels/definitions and hierarchy into Markdown; do not maintain a second independent definition. Generate or compare projections during final review. Any deliberate extra glossary terms must be marked non-ontological or pending; no invented axioms.

## Defaults

RDF/Turtle and OWL 2 DL (choose a narrower profile if justified); SHACL Core, with SHACL-SPARQL only when needed; SPARQL 1.1 query tests. Use an owned, stable IRI namespace. Preserve term IRIs across compatible releases, use ontology/version IRIs, record version, license selected by the owner, maintainers and source provenance. Separate model schema from instance data, asserted graphs from inferred graphs. Do not invent ontology publication URLs. A temporary example namespace is not a production identifier plan.

For SKOS schemes, keep concept IRIs distinct from OWL class IRIs unless metamodeling is explicitly designed. `skos:broader` means a conceptual hierarchy, not necessarily logical subsumption; do not auto-convert it to `rdfs:subClassOf`. Check scheme membership, preferred labels by language, mappings and hierarchical consistency according to the agreed scheme. Do not invent equivalence from similar labels.

Use concise Mermaid diagrams where they clarify an approved hierarchy or relation pattern. Diagrams are projections, not formal definitions. Human documentation should state whether a graph is asserted or inferred and the model version it describes.
