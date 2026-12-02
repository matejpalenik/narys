---
title: "Federating the backend and SQL ontologies"
date: 2026-11-30
scope: technology
status: complete
---

# Federating the backend and SQL ontologies

## 1. Summary

Use a **small, independently versioned bridge with one-way dependencies on the approved backend and SQL releases**. The bridge should own one source-supported claim type that connects a selected backend data-access handoff to a specific SQL statement effect. The SQL module owns the written target and its resolution. Narys can show the same claim from the endpoint or the table and let the engineer inspect why it holds. [S01](#s01) · [S02](#s02) · [S11](#s11)

Build the first composition locally from exact release versions and file digests. Both approved schemas can load together and pass OWL profile and coherence checks. The existing fixtures describe different database scopes. A meaningful combined example needs backend and SQL instances grounded in the same pinned fixture. [S10](#s10) · [S12](#s12) · [S13](#s13)

## 2. Research question and scope

What should Narys standardize so two independently useful ontologies can answer an endpoint-to-table question together? The decision concerns module ownership, release dependencies, identity, source evidence, validation, and navigation in either direction. The initial use case is one source-described SQL write path at a pinned repository revision. CQ-001 through CQ-003 cover the write, reverse lookup with schema detail, and an unresolved target. This report extends the earlier source-backed ontology research with evidence from the two approved modules. [Deferred integration questions](../ontology/sql_database/development.md#competency-questions) · [Prior research](2026-11-30-software-ontology-for-source-backed-graphs.md#6-conclusions-and-recommendations)

Here **federation** means composing modules with independent owners and releases. An RDF dataset can keep their assertions in separate graphs. Querying separately hosted stores is a distinct deployment choice. The comparison uses W3C Recommendations, W3C design guidance, published ontology practice, and local checks. The report proposes an integration design for review. [S01](#s01) · [S03](#s03) · [S04](#s04)

## 3. Standards and authoritative guidance

| Source | Version and status | What applies to Narys |
|---|---|---|
| OWL 2 Structural Specification and Direct Semantics | W3C Recommendations, second editions, 2012 | Ontology IRI, version IRI, and physical document have distinct roles. Imports are transitive and contribute axioms to the whole closure. A version IRI can be mapped to a local document. Profile and coherence checks apply to the composition. [S01](#s01) |
| W3C guidance on n-ary relations and PROV-O | Working Group Note, 2006. W3C Recommendation, 2013. | Give a qualified relation its own resource when it needs participant roles, conditions, and evidence. PROV-O provides provenance terms for derivation. Narys still needs claim-specific source checks. [S02](#s02) · [S05](#s05) |
| RDF 1.1 and SPARQL 1.1 | W3C Recommendations, 2013–2014 | Exact IRIs identify resources. Named graphs organize one dataset and can be joined with `GRAPH`. The graph name itself carries no required provenance semantics. `SERVICE` addresses remote queries and introduces separate failure behavior. [S03](#s03) · [S04](#s04) |
| SHACL | W3C Recommendation, 2017 | Validate the selected data graph against shapes. Use SHACL Core for type and completeness checks and explicit SPARQL for joins that depend on several connected assertions. Reasoning and validation answer different questions. [S06](#s06) |
| OBO Foundry and Industrial Ontologies Foundry | OBO governance principles. IOF Release 202603. | OBO provides precedents for immutable released versions and stable term meanings. IOF demonstrates released and development entry points and local import catalogs. These are transferable practices from other domains. [S07](#s07) |

## 4. Findings

| ID | Finding | Implication for Narys |
|---|---|---|
| F01 | The approved backend models route, path, call, and selected implementation in context. The approved SQL ontology models the statement definition, effect, written target reference, and its resolution. [S11](#s11) | Attach the bridge to the selected handoff and a specific effect. Reuse SQL's route from effect to table. |
| F02 | Mapping a term and joining two findings require different evidence. OWL `sameAs` asserts identity. SKOS mappings concern concepts. The two local vocabularies even use `Guard condition` for two separately scoped classes. [S01](#s01) · [S09](#s09) · [S11](#s11) | Keep the local IRIs and roles. A backend branch guard and a SQL row filter can both explain one write. Each retains its own meaning and source. |
| F03 | Table resolution depends on binding context. SQLite creates a separate database for each ordinary `:memory:` connection. PostgreSQL resolves unqualified names through `search_path`. [S10](#s10) | Resolve the connection or allocation, database, schema, and object in the checked scenario. Repeated names or SQL text provide search hints only. |
| F04 | The current fixtures represent separate systems. Backend Flask and Fastify each use their own in-memory `files` table. The SQL fixtures describe PostgreSQL `public.files` and a separate SQLite `cache_entries`. Neither backend storage fixture declares a primary key. [S12](#s12) | Build a new joint fixture with both semantic views of the same source. Include an explicit primary key in the new fixture for CQ-002. |
| F05 | The existing partial backend fixtures withhold the storage implementation. CQ-003 asks for a later uncertainty boundary where a write is supported and table resolution is missing. [S11](#s11) · [S12](#s12) | Exercise both gaps. Preserve the supported SQL effect and written reference when only the database or schema binding is withheld. |
| F06 | A coherent composition can still introduce consequences over existing vocabulary. A conservative extension preserves the old consequences over the chosen signature. [S01](#s01) · [S08](#s08) | Check existing answers and relevant inferred types before and after composition. Treat passing tests as evidence for those queries and entailments. |
| F07 | Both approved schemas and both standalone constraint sets can coexist in the current local toolchain. The existing validator expects an import-free working ontology. [S13](#s13) | Use a digest-pinned offline composition for validation. A semantic bridge and its instance checks remain separate deliverables. |

### The bridge should express the reason for the connection

An engineer can enter through `POST /api/files` and follow this chain. The bridge resource belongs to the new module. The other resources belong to their existing modules. [S02](#s02) · [S11](#s11)

```text
Backend   HTTP operation → selected behavior path → data-access handoff
Bridge    Qualified claim with handoff and SQL effect participants
SQL       Statement effect → written target reference → resolved table
```

The claim means that the checked source supports the selected handoff reaching this SQL effect under the recorded conditions. It describes possible behavior in that scope. A `201` response and the existence of an SQL statement each provide different evidence. The claim needs the call and implementation binding, the link from that implementation to the SQL action, and the applicable guard or transaction scope. Store one stable claim identity for that occurrence and its scope. Several claims can reuse a handoff, effect, or table when the source supports several paths. [S02](#s02) · [S05](#s05) · [S11](#s11)

| Source supports | What the graph can show |
|---|---|
| A written call and incomplete implementation resolution | Show the call and the supported portion of the path. Leave the effect link absent. |
| A backend handoff with incomplete SQL evidence | Show the handoff and cite the source that establishes it. Leave its SQL effect unresolved. |
| That the handoff reaches a specific insert, with a written target and incomplete database or schema binding | Show the bridge claim, SQL effect, written target, and unresolved state. Leave the table link absent. |
| The path, insert, and resolved table identity | Project “can write to” from endpoint to table. Reverse lookup returns the same claim and table IRIs, including the guard and evidence. |

Keep evidence roles explicit. The backend fixtures put source revisions and spans in RDF. The SQL fixtures keep source correspondence in an evidence index. A joint fixture can reconcile those representations through a common source revision and evidence record at the bridge boundary. A graph name, matching symbol name, or matching line number alone supplies insufficient correspondence. Preserve the exact pinned file spans and what they establish. Show the same supporting claim as the user expands either side of the canvas. [S03](#s03) · [S05](#s05) · [S11](#s11) · [S12](#s12)

### Releases and verification

1. **Keep the dependency direction one-way.** Let the bridge depend on Backend and SQL. Keep the existing modules independently releasable. For each dependency record the ontology IRI, exact version IRI, approved file digest, and local artifact mapping. Apply the same rule to the shape and integrity-query artifacts that participate in the composition. A version change can be reviewed and tested without recutting both standalone releases. [S01](#s01) · [S07](#s07) · [S11](#s11)
2. **Keep the first bridge logically small.** Use fresh bridge terms for the qualified claim and its participant roles. Put application completeness and exposure checks in SHACL Core and SPARQL. For a schema containing only fresh terms and domain and range typing on fresh properties, the new terms can be empty in any model of the base union. That is a scoped argument for preserving base consequences. Assertions using those properties can still imply participant types. An existential axiom requiring every handoff to have a table would impose a new obligation even when source resolution is incomplete. [S01](#s01) · [S06](#s06) · [S08](#s08)
3. **Separate source artifacts from the validation closure.** For the first spike, assemble from an explicit local dependency list. If an OWL authoring or exchange consumer needs `owl:imports`, use the pinned version IRIs and a local XML catalog. Validate the produced import-free closure and record its input digests. Check that the input files, catalog entries, and expected declarations are present. ROBOT documents fallback when a catalog file is missing, so preflight the lock and files before loading. Use a parser and OWL tooling to combine graphs so anonymous node scopes are handled correctly. [S01](#s01) · [S03](#s03) · [S13](#s13)
4. **Check the layers separately.** Run each standalone suite against its own artifacts. Run profile and coherence checks on the joint ontology. Use SHACL Core on an explicit asserted graph with the required class hierarchy, and SPARQL to check revision and identity joins, participant counts, and target resolution. Check the source to establish the behavior and compare exact forward and reverse answer sets. Validate canvas projection against those same claim IDs. [S01](#s01) · [S04](#s04) · [S06](#s06) · [S11](#s11)

### What ran locally

The checks used the exact approved OWL and shape bytes, ROBOT `1.9.11`, HermiT, and Jena `6.3.0`. All files created for the probes were temporary. [S11](#s11) · [S13](#s13)

| Probe | Observed result | Limit |
|---|---|---|
| Scratch bridge declaring a claim class and two typed participant properties. Compared `robot merge` with explicit local inputs against a catalog-backed closure using the two approved version IRIs. | Both retained all 63 backend and 113 SQL named class and property declarations. The catalog result retained the scratch bridge header, dropped the import triples, and passed Turtle validation, OWL 2 DL profile, and HermiT coherence with no unexpected named equivalence. Removing the SQL catalog entry caused that load to fail. | This checks schema assembly and the declared signature. It supplies no evaluated correspondence between real instance graphs. |
| Co-validation of the existing Flask graph and the existing SQLite graph under the two combined shape files. | No shared named shape IRIs were found. The two graphs passed SHACL in a single local working graph with zero added bridge assertions. | Coexistence alone supplies no endpoint-to-table link. The SQLite graph describes a different database scope. |

## 5. Alternatives and trade-offs

| Approach | Fit | Trade-off |
|---|---|---|
| Separate bridge and pinned local composition | Preferred. Gives the cross-module claim an owner and lets the modules evolve independently. | Requires a small bridge contract, a dependency lock, and joint regression tests. |
| Query-only join across standalone modules | Useful for a quick feasibility check if both graphs already carry verified shared identity and evidence. | A name-based join produces the wrong answer here. A cross-module claim and its evidence still need a canonical representation if the canvas must retain and reverse it. |
| Peer imports or one merged authoring module | Fits a system where both vocabularies have one owner and one release cadence. | A peer import couples independent releases. A merged authoring module makes it harder to locate ownership and test reuse separately. A generated closure still provides a convenient combined tool input. |
| Ontology alignment with SKOS or SSSOM | Useful if a future module needs genuine vocabulary correspondence with an external scheme. | The endpoint and SQL effect have different roles. Mapping vocabulary alone supplies no evidence that one reaches the other. [S09](#s09) |
| Distributed SPARQL `SERVICE` | Useful when independent stores and live distributed querying are actual requirements. | Adds endpoint availability and snapshot-consistency concerns. `SERVICE SILENT` can turn a failed request into an empty solution mapping. The first bridge can operate on pinned local inputs. [S04](#s04) |

## 6. Conclusions and recommendations

The next decision is whether to open a bounded bridge design for CQ-001 through CQ-003. If approved, use one Flask-derived joint fixture with an explicit primary key and a single source-scoped SQLite binding. Keep its two mounts distinct. Add one layered Fastify comparator with the logging-only implementation as a negative. Derive SQL facts from the same revision as the backend graph in each case. The independently approved fixtures remain the standalone regression inputs. [S11](#s11) · [S12](#s12)

| Acceptance check | Expected result |
|---|---|
| CQ-001 forward lookup | Each accepted write path resolves to its exact scoped table. Return the mounted operation, write claim, guard, and decisive evidence. The rejected and logging paths produce no write edge. |
| CQ-002 reverse lookup | Query the same table IRI from the SQL side. Return its declared columns and primary key and the same incoming claim IDs found by forward lookup. At each of the four independent endpoint and target expansion states, preserve those claim IDs. |
| CQ-003 unresolved table | Withhold only the database or schema binding while retaining the write operation and target text. The assertion can still point to the SQL effect. The graph supplies zero resolved table edges for that write. Separately withhold the implementation and check the earlier unresolved-call behavior. |
| Identity and compatibility mutations | Use a same-named table in a different connection, the wrong target binding, and a mismatched revision. None can produce the resolved edge. Compare all standalone answers and selected named entailments before and after composition. |

A Flask-only probe would establish the seam, while the Fastify comparison tests whether the join survives a different call structure. Advance toward extraction only if the graph can distinguish these cases with exact answers and inspectable source. Treat a wrong target or lost guard as a reason to revise the bridge contract. Later, shared core terms can earn their own module when two independently owned modules demonstrate the same meaning and need a common owner and release contract. [S07](#s07) · [S08](#s08) · [S11](#s11) · [S12](#s12)

## 7. Limitations and open questions

| Limitation | Effect | How to resolve it |
|---|---|---|
| No completed shared instance fixture | The current results establish schema and shape compatibility for sampled inputs. The bridge's CQ answers remain unverified. | Run the proposed joint fixtures with exact results and withheld-binding mutations. |
| Source-to-effect recognition remains manual in the standalone fixtures | The report supplies no coverage or accuracy estimate for production codebases, ORMs, or dynamic queries. | Test extraction and verification on held-out revisions and report missed paths separately from unsupported claims. |
| Canonical database identity across configuration or revisions is still a design question | Source may expose a connection or schema selector with incomplete deployment context. Identical SQL text can refer to different resources. | Start with one revision and an explicit binding. Widen scope only with additional evidence and compatible identity rules. |
| No scale or distributed-query test | The local composition gives no storage, latency, or large-graph estimate. | Measure dataset size and the queries used by navigation before choosing storage or remote federation. |
| Writing standard | This report uses STE-inspired guidance. | Full ASD-STE100 conformance was not checked. |

## 8. Sources

### S01

- W3C, *OWL 2 Web Ontology Language Structural Specification and Functional-Style Syntax* and *Direct Semantics*, second-edition Recommendations, 11 December 2012. Structural §§3.1–3.4 and 11.2 cover ontology and version identity, local redirection, imports, and closure restrictions. Direct Semantics §§2.3.2 and 2.3.7 and the assertions table cover property typing, equality, and ontology satisfaction. [Structural specification](https://www.w3.org/TR/2012/REC-owl2-syntax-20121211/#Ontologies) · [Direct semantics](https://www.w3.org/TR/2012/REC-owl2-direct-semantics-20121211/#Object_Property_Axioms)

### S02

- W3C, *Defining N-ary Relations on the Semantic Web*, Working Group Note, 12 April 2006. §3 Pattern 1 illustrates a relation resource with binary links to participants and attributes. It provides design guidance for the claim shape. [Pattern 1](https://www.w3.org/TR/2006/NOTE-swbp-n-aryRelations-20060412/#pattern1)

### S03

- W3C, *RDF 1.1 Concepts and Abstract Syntax* and *RDF 1.1 Semantics*, Recommendations, 25 February 2014. Concepts §§3.2 and 4 cover IRI equality and datasets. Semantics §4.1 covers blank-node scope in unions and merges. [Dataset and IRI semantics](https://www.w3.org/TR/2014/REC-rdf11-concepts-20140225/#section-dataset) · [Graph merges](https://www.w3.org/TR/2014/REC-rdf11-mt-20140225/#shared-blank-nodes-unions-and-merges)

### S04

- W3C, *SPARQL 1.1 Query Language* and *SPARQL 1.1 Federated Query*, Recommendations, 21 March 2013. Query §13 covers datasets and named-graph queries. Federated Query §§2 and 2.3 cover remote `SERVICE` evaluation and failure behavior. [Datasets](https://www.w3.org/TR/2013/REC-sparql11-query-20130321/#rdfDataset) · [Service failure](https://www.w3.org/TR/2013/REC-sparql11-federated-query-20130321/#service_execution_failure)

### S05

- W3C, *PROV-O: The PROV Ontology*, Recommendation, 30 April 2013. §§3.1 and 3.3 cover derivation and qualified influence. They support provenance interchange for a claim and its inputs. [PROV-O](https://www.w3.org/TR/2013/REC-prov-o-20130430/#description-qualified-terms)

### S06

- W3C, *Shapes Constraint Language (SHACL)*, Recommendation, 20 July 2017. §§1.3, 3 and 4 describe conformance, validation inputs and Core constraints. The separate SPARQL Recommendation supplies the join language used locally. [SHACL validation and Core](https://www.w3.org/TR/2017/REC-shacl-20170720/#validation) · [SPARQL](#s04)

### S07

- OBO Foundry, *Versioning* and *Stability of Term Meaning*, governance principles 4 and 19. They give a practical precedent for immutable release artifacts and changing an IRI when its referent changes. [Versioning](https://obofoundry.org/principles/fp-004-versioning.html) · [Term stability](https://obofoundry.org/principles/fp-019-term-stability.html)
- Industrial Ontologies Foundry, *Release 202603*, release notes and catalog. The release distinguishes production and development loading entry points and provides local catalogs. [Release notes](https://github.com/iofoundry/ontology/releases/tag/Release_202603) · [Catalog](https://github.com/iofoundry/ontology/blob/Release_202603/catalog-v001.xml)

### S08

- Bernardo Cuenca Grau, Ian Horrocks, Yevgeny Kazakov, and Ulrike Sattler, *Modular Reuse of Ontologies: Theory and Practice*, JAIR 31, 2008. §§3.1–3.2, Definitions 1 and 3 separate deductive and model conservative extension. They explain why checking coherence alone gives a weaker guarantee. [Paper](https://www.cs.ox.ac.uk/isg/people/yevgeny.kazakov/publications/journ/CueHorKazSat08Modularity_JAIR.pdf)

### S09

- W3C, *SKOS Simple Knowledge Organization System Reference*, Recommendation, 18 August 2009, §10. Mapping properties link concepts. [SKOS mapping properties](https://www.w3.org/TR/2009/REC-skos-reference-20090818/#mapping)
- Mapping Commons, *SSSOM 1.0 ontology mapping model*. Defines a mapping record with subject, predicate, object, and justification for vocabulary correspondence. [Mapping specification](https://mapping-commons.github.io/sssom/1.0/spec-model/)

### S10

- SQLite, *In-Memory Databases*, ordinary `:memory:` and named shared-cache cases. Ordinary in-memory connections create distinct databases. [SQLite engine documentation](https://www.sqlite.org/inmemorydb.html)
- PostgreSQL Global Development Group, *PostgreSQL 18 Documentation*, §5.10.3, schema search path resolution for an unqualified name. [PostgreSQL 18](https://www.postgresql.org/docs/18/ddl-schemas.html#DDL-SCHEMAS-PATH)

### S11

- Narys approved backend DEC-016 and SQL DEC-020, 30 November 2026. Both release records identify the exact approved version IRIs, byte digests, and tests. The relationship contracts locate the handoff and effect participants. CQ-001 to CQ-003 remain deferred integration questions. [Backend release](../ontology/backend/development.md#final-release-checkpoint) · [SQL release](../ontology/sql_database/development.md#final-release-checkpoint) · [Backend relationships](../ontology/backend/relationships.md#reusable-behavior) · [SQL relationships](../ontology/sql_database/relationships.md)

### S12

- Narys authored representative fixtures, pinned in their source evidence indexes and reports. The Flask connection, declaration, and insert are in `storage.py`. Fastify's distinct in-memory connection and prepared insert are in `repository.mjs`. The SQL cases cover different database instances and schemas. [Backend cases](../ontology/backend/instances.md) · [Flask storage source](../ontology/backend/fixtures/representative/source/flask/storage.py) · [Fastify storage source](../ontology/backend/fixtures/representative/source/fastify/repository.mjs) · [SQL cases](../ontology/sql_database/instances.md)

### S13

- OntoDev, *ROBOT Merge* and *Global Options*, official documentation. The import-closure and XML catalog sections describe flattening, catalog resolution, and how the first input supplies the main ontology annotations by default. Local probe used ROBOT `1.9.11` and Jena `6.3.0`. [Merge documentation](https://robot.obolibrary.org/merge#import-closure) · [XML catalogs](https://robot.obolibrary.org/global.html#xml-catalogs)
- Narys Develop Ontology verification protocol and runner. `checkRdf` uses an ASK query to reject `owl:imports` in inputs to the local validator. It expects a verified offline closure for an ontology that uses imports. [Verification protocol](../../.agents/skills/develop-ontology/references/verification.md) · [Validator](../../.agents/skills/develop-ontology/scripts/validate-ontology.mts)

External sources accessed 30 November 2026.
