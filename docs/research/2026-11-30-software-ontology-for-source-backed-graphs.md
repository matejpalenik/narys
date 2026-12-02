---
title: "A software ontology for source-backed graphs"
date: 2026-11-30
scope: technology
status: complete
---

# A software ontology for source-backed graphs

## 1. Summary

**Use the Knowledge Discovery Metamodel (KDM) as the reference for a small Narys graph vocabulary.** It is the closest standard found for representing existing software across languages and levels of detail. It covers code, control flow, data, platform behavior, higher-level groupings, and source regions. Its distinction between a detailed relationship and a component-level summary fits the expandable canvas. [S01](#s01)

KDM can represent more than Narys can recover automatically. Source code can establish a branch, a default provider, or a database operation under a guard. The active provider in a running application can depend on configuration, and a useful explanation of what a component does can depend on evidence across several files. Use the ontology to define what evidence each relationship requires. Preserve gaps when the available evidence cannot establish a target, condition, or effect. [S01](#s01) · [S07](#s07) · [S08](#s08)

## 2. Research question and scope

Can Narys reuse a software ontology to define its nodes, relationships, and extraction rules for source-backed architecture and expandable workflows? This report compares standards, published software graph models, and a populated graph against three questions. Can they express both architecture and local behavior? Can their relationships be tied to exact source and trusted under stated conditions? What would Narys still need to extract or verify?

The worked cases are Flask #4692 and Zipline's session lifecycle. The earlier Narys and Next.js replays test whether the approach addresses known evidence gaps. The review covers static claims at pinned revisions. It draws on existing replay results and inspects the current code and Storybook fixtures. It does not execute new extractors or assess legal obligations, runtime coverage, or repository-scale performance. [S07](#s07) · [S08](#s08)

## 3. Standards and authoritative guidance

| Source | Version and status | Applicability | Relevant guidance | Evidence |
|---|---|---|---|---|
| Knowledge Discovery Metamodel | ISO/IEC 19506:2012, based on KDM 1.3. OMG also publishes formal KDM 1.4 (2016). | Voluntary reference for the vocabulary. | Represents existing software through modular packages. Provides source regions, action and flow, code and data relationships, and structural groupings. A coarse relationship can summarize detailed links. | [S01](#s01) |
| Architecture description | ISO/IEC/IEEE 42010:2022, second edition. | Voluntary reference for creating views. | Defines architecture description concepts, including viewpoints and model kinds. The published scope leaves representation formats and architecture methods to the implementer. | [S02](#s02) |
| PROV-O and SHACL | W3C Recommendations, 2013 and 2017. | Voluntary references for provenance and validation. | PROV-O models how a claim derives from source and was produced by analysis. SHACL provides a pattern for checking endpoint types and required fields. Source correspondence requires a separate check. | [S05](#s05) |

## 4. Findings

| ID | Finding | Basis | Implication |
|---|---|---|---|
| F01 | KDM distinguishes control flow, invocation, data use, and grouping. It can record the source regions for each. | KDM packages and aggregation rules. [S01](#s01) | Start with those distinctions. A decision's outgoing branch, a call to another workflow, and a write to a table need different meanings. |
| F02 | Practical code graphs already model much of the input. Joern's CPG combines syntax, calls, control flow, and data flow. FAMIX NG provides a modular structural model with source anchors. | Joern's published schema and the FAMIX NG authors' paper. [S03](#s03) · [S04](#s04) | Borrow proven intermediate structures. Definition resolution, data flow, and framework behavior still depend on the extractor and its analysis scope. |
| F03 | Published software knowledge graphs demonstrate feasibility for defined inputs. CodeOntology ships an OWL vocabulary and a populated OpenJDK 8 graph. A 2023 study demonstrates FAMIX-inspired lower-level and higher-level graphs on JHotDraw. Its preliminary Strategy pattern example recovered 16 of 19 classes identified by experts. | The original studies and released dataset. [S06](#s06) | Reuse vocabulary and modeling ideas. The demonstrations concern Java and leave Narys's Python, TypeScript, and SQL cases untested. |
| F04 | Having source and knowing what it establishes are separate problems. The prior Narys #5 replay had the relevant branch and return in source without a checked behavior fact. The focused Next.js #81088 replay missed four of the five files needed for its handoff. Supplying those files still yielded no checked behavior fact for the handoff. | Earlier replays of pinned revisions. [S07](#s07) | Measure discovery coverage and claim correctness separately. The same graph shape can result from hand-authored fixtures, reliable extraction, or unsupported inference. |
| F05 | The Storybook graph already exercises source excerpts, typed edges, control-flow scope, and composition. Its validator checks graph structure and the prefix of evidence URLs. | Pattern graph and composition fixtures. [S08](#s08) | Keep testing the canvas with these patterns. Validate the meaning of generated edges against the pinned bytes before publishing them as source-supported. [S09](#s09) |

### What the ontology can represent

A graph can hold a complete syntax inventory of the files it has parsed. For Narys, useful completeness means answering a particular question with the right scope. An engineer asking which table a workflow writes needs the operation, the resolved table, any relevant guard, and the source behind all three. The same engineer asking whether a particular deployment wrote to that table needs runtime evidence. Count coverage against the questions and claims in scope as well as the files examined. [S01](#s01) · [S07](#s07) · [S09](#s09)

### What a relationship asks the extractor to prove

The following are candidate claim names for Narys. They express different assertions even when their labels are shortened on the canvas.

| Canvas claim | Required evidence and extraction | Meaning established |
|---|---|---|
| **Flask** · `jsonify` calls the configured provider | Extract `current_app.json.response` from the call site. Identify the `JSONProvider` contract from the application declaration and initializer. Follow the configured factory separately to establish `DefaultJSONProvider` as the built-in default. Narys already has a bounded Python rule for this binding. | The after revision delegates through `app.json`. The default is a distinct claim, conditional on use of the built-in configuration. A deployment's selected implementation remains open. [S08](#s08) |
| **Zipline** · the baseline migration creates `UserSession` | Parse the SQL DDL. Resolve the declared object to the logical table identity, including the database scope, schema, and quoted identifier. | Applying the migration includes an instruction to create that table. The source establishes the instruction. Successful execution depends on the target environment. [S08](#s08) |
| **Zipline** · session persistence can write `UserSession` | Identify Drizzle operations and resolve the `userSessions` import to its schema declaration. Extract the guards and the replacement transaction boundary. Join the schema declaration and the DDL target to the same table. | A new session can insert a row. Replacing all sessions deletes and inserts inside the transaction. The optional authentication update has its own guard. Collapsing the workflow can summarize all three as **Writes sessions to**. [S08](#s08) |
| **Next.js** · browser sends a prefetch mode that the server uses | Resolve the header name and value at both ends. Check the client write, server read, and guarded dispatch on the same revision. | An HTTP handoff can be represented with evidence from both ends. A syntax-level call edge cannot establish the protocol match by itself. [S07](#s07) |

The two Zipline edges can meet at one table because the SQL and ORM rules can emit compatible identities and attach different evidence to their respective claims. Check schema and migration lineage before joining them. A migration can rename a table or reuse a name for a new object. KDM's action `Creates` refers to constructing an instance of a type, so use an explicit schema-creation relationship for DDL. [S01](#s01) · [S08](#s08)

```mermaid
flowchart LR
    Migration["Baseline migration"] -->|"Creates table · SQL DDL"| Table["UserSession"]
    Workflow["Persist session and cookie"] -->|"Contains"| Step["Create or replace session record"]
    Step -->|"Can write rows · Drizzle binding and guard"| Table
```

## 5. Alternatives and trade-offs

| Approach | Evidence of suitability | Constraints and costs | Unknowns |
|---|---|---|---|
| Adopt full KDM as the application schema | Formal coverage of source, actions, data, platform, and architecture. [F01](#4-findings) | Requires mapping a broad exchange metamodel and defining Narys-specific semantics for relationships such as a guarded Drizzle write or an HTTP header handoff. | Whether any consumer needs KDM interchange. |
| Use CPG or FAMIX directly as the application graph | Reusable representations for lower-level structure and analysis. [F02](#4-findings) | Still requires framework rules, user-facing workflow grouping, and a source validation policy. | Extraction coverage and cost for Narys's target languages and frameworks. |
| Import an existing RDF software graph | CodeOntology provides concrete OWL terms and an example populated graph. [F03](#4-findings) | Its OpenJDK graph describes a particular repository. Narys would have to generate and ground new assertions for every target revision. | Whether comparable extraction transfers to the frameworks in scope. |
| Define a small KDM-informed Narys vocabulary | Fits the expandable canvas and the current source-checking boundary. [F01–F05](#4-findings) | Narys owns the exact meaning, extractor, tests, and ongoing upkeep for every supported claim. A tight scope keeps that cost measurable. | Whether the same core relationships and evidence rules transfer to a second framework without bespoke graph logic. |

## 6. Conclusions and recommendations

**Start with the concepts the current stories need.** Use components, workflows, steps, contracts and implementations, and data stores and schema objects. Treat decisions, outcomes, transactions, and migrations as distinct roles where they change what the engineer needs to understand. Keep grouping, control flow, invocation and bindings, and effects distinct. Compose views over shared entity identities so that a table can appear in a storage view and be reached from several workflows. A canvas can give each displayed occurrence one parent while the graph keeps links from every relevant workflow. [S01](#s01) · [S08](#s08)

**Define each publishable relationship before implementing its extractor.** Specify allowed endpoints, direction, the meaning of the edge, required source evidence, and when to abstain. Record each claim with its revision, endpoints, guard when it applies, evidence spans, and check result. Use separate records for repeated occurrences when they have different guards or evidence. For merge comparison, match logical identities across revisions while retaining the exact source and assertion for each side. Keep unexamined scope visible so an absent edge is not mistaken for a removed behavior. Typed records can test this model in the current architecture. Review RDF or OWL interchange when a concrete consumer needs it. [S01](#s01) · [S05](#s05) · [S09](#s09)

**Keep the expandable graph as a projection.** A collapsed edge summarizes supported relationships below it. Expanding shows the specific branch, delegation, transaction, or schema relationship and lets the engineer inspect its source. Control-flow arrows describe what can happen within a workflow. A named relationship across workflows or to a table describes the handoff or effect. The projection can aggregate those links without creating new behavioral claims. [S01](#s01) · [S02](#s02) · [S08](#s08)

### Smallest experiment supported by the evidence

1. **Flask #4692.** Map existing checked observations at both pinned revisions into the vocabulary. Test the after revision's configured dispatch and its default binding as separate claims. Include an unresolved binding case and the existing contradictory default-provider claim. This establishes whether the vocabulary adds clarity with the evidence Narys already knows how to collect. [S07](#s07) · [S08](#s08) · [S09](#s09)
2. **Zipline session lifecycle.** Add one bounded SQL-to-Drizzle example at the story's pinned revision. Recover the migration's create and the session's guarded writes from source and connect them to the same `UserSession` table. Include a schema mismatch or unresolved alias case to check that the extractor abstains from an ambiguous join. This tests whether the vocabulary can guide new extraction. [S08](#s08)
3. **Evaluate extraction and discovery separately.** Start with a reviewed list of expected claims and a fixed set of pinned files. Record supported claims found, incorrect definite claims, unresolved claims, and whether a reviewer can follow each displayed edge to the source that establishes it. Then repeat from normal repository discovery and record missing files and the effort to maintain the rule. Hold back the Next.js handoff for a transfer check after the first two cases. [S07](#s07)

The next decision is whether to run this two-case experiment. Its result should determine whether Narys can reuse the same relationship vocabulary across frameworks and where an additional extractor is worth building.

## 7. Limitations and open questions

| Question or limitation | Effect on conclusion | How to resolve |
|---|---|---|
| How much of the graph can be recovered automatically? | Model expressiveness and authored stories provide no coverage estimate. | Score the two fixed evidence sets and report retrieval separately. |
| Can rules generalize across frameworks and revisions? | Dynamic overrides, generated code, and schema changes may break source joins. | Add negative cases and evaluate a held-back merge with untouched call sites or different framework conventions. |
| Which higher-level groupings make sense to engineers? | Structure and roll-ups support a view. They do not choose the most useful component boundaries for a question. | Ask reviewers to trace a workflow from its overview to a code-backed effect and compare how they find it with and without the grouping. |
| External research is bounded. | No claim of an exhaustive ontology survey or validated production-scale extraction. The 42010 review uses the publisher's public scope summary. | Inspect full normative text before claiming 42010 conformance. Benchmark a larger repository after the bounded experiment. |

## 8. Sources

All external sources were accessed on 2026-11-30. Local sources refer to the inspected Narys workspace unless a public revision is specified.

### S01

- ISO/IEC 19506:2012, *Information technology — Object Management Group Architecture-Driven Modernization (ADM) — Knowledge Discovery Meta-Model (KDM)*. OMG provides the catalogue entry for the adopted edition and hosts the normative text. [OMG ISO adoption record](https://www.omg.org/spec/KDM/1.3/) · [ISO normative text](https://www.omg.org/spec/KDM/ISO/19506/PDF)
- OMG *Knowledge Discovery Metamodel*, formal version 1.4, 2016. See §8 for the scope of knowledge discovery, §§9.4–9.6 for grouping and aggregation, §§11.6–11.7 for source references and regions, §§13.5–13.7 for flow and actions, and §§18–19 for data and structure. [OMG version record](https://www.omg.org/spec/KDM/1.4/About-KDM) · [Normative text](https://www.omg.org/spec/KDM/1.4/PDF) · [Machine-readable files](https://www.omg.org/spec/KDM/machine-readable)

### S02

- ISO/IEC/IEEE 42010:2022, *Software, systems and enterprise — Architecture description*, second edition, November 2022. Publisher's Scope describes architecture descriptions, viewpoints, and model kinds. [ISO catalogue and scope](https://www.iso.org/standard/74393.html)

### S03

- Joern, *Code Property Graph Specification*, version 1.1. See the AST call-site, call graph, control-flow graph, and program dependence graph layers. Joern's frontend documentation describes language-specific support. [CPG specification](https://cpg.joern.io/) · [Official frontends](https://docs.joern.io/frontends/)

### S04

- Anquetil et al., *FAMIX NG: A New Generation of FAMIX Meta-Models*, ICSR 2020, §§3.1–3.2. The original paper describes the modular metamodel and language-specific extensions. [Paper](https://rmod-files.lille.inria.fr/Team/Texts/Papers/Anqu20a-ICSR-Moose.pdf#page=6) · [Upstream implementation](https://github.com/moosetechnology/Famix)

### S05

- W3C *PROV-O: The PROV Ontology*, Recommendation, 30 April 2013. See §3 for entities, activities, and qualified derivation. [PROV-O](https://www.w3.org/TR/2013/REC-prov-o-20130430/#qualifiedDerivation)
- W3C *Shapes Constraint Language (SHACL)*, Recommendation, 20 July 2017. See §§3–4 for validation and class and cardinality constraints. [SHACL](https://www.w3.org/TR/2017/REC-shacl-20170720/)
- W3C *Defining N-ary Relations on the Semantic Web*, Working Group Note, 12 April 2006. Pattern 1 explains representing a relation instance with more attributes than its endpoints. [W3C note](https://www.w3.org/TR/2006/NOTE-swbp-n-aryRelations-20060412/)

### S06

- Atzeni and Atzori, *CodeOntology: RDF-ization of Source Code*, ISWC 2017. The paper describes a Java extraction pipeline, and the authors publish the ontology and populated OpenJDK 8 dataset. [Paper](https://files.ifi.uzh.ch/ddis/iswc_archive/iswc/ab/2017/iswc2017.semanticweb.org/wp-content/uploads/papers/MainProceedings/271.pdf) · [OWL vocabulary](https://zenodo.org/records/577939) · [OpenJDK 8 dataset](https://zenodo.org/records/818116)
- Rukmono and Chaudron, *Enabling Analysis and Reasoning on Software Systems through Knowledge Graph Representation*, MSR 2023. See §§III–V for the metamodel, extractor, and JHotDraw case study. The upstream repository links sample output. [Publication record](https://research.tue.nl/en/publications/enabling-analysis-and-reasoning-on-software-systems-through-knowl/) · [Paper](https://pure.tue.nl/ws/files/352021494/Enabling_Analysis_and_Reasoning_on_Software_Systems_through_Knowledge_Graph_Representation.pdf) · [Javapers extractor and examples](https://github.com/rsatrioadi/javapers#showcase)

### S07

- Narys research, 29 November 2026. The pinned-merge replay records source discovery and correspondence for Narys #5, Flask #4692, and Next.js #81088. The semantic maps report discusses scaling evidence collection, and the CAD study records the distinction between opening a component and following a handoff. [Feasibility findings](2026-11-29-pinned-merge-view-feasibility.md#4-findings) · [Generating source-backed semantic maps](2026-11-29-generating-source-backed-semantic-maps.md) · [CAD-inspired navigation](2026-11-29-cad-inspired-software-navigation.md)

### S08

- Narys Storybook and source checker. See `PatternRelationship`, `composePattern`, and `patternCanvas` for graph structure and projection. See `resolve` for the bounded Flask binding. The Zipline pattern fixture composes authored source excerpts and relationships. [Pattern graph](../design/prototypes/canvas-storybook/src/pattern-graph.ts) · [Flask graph fixture](../design/prototypes/canvas-storybook/src/delegation-patterns.ts) · [Python provider binding](../../apps/narys/src/feature/architecture/infrastructure/analysis/python-provider-binding.ts) · [Zipline composition](../design/prototypes/canvas-storybook/src/zipline-patterns.ts)
- Flask #4692, after revision `67310ab49613be97a121053dfbbced14657b96eb`. [Delegation](https://github.com/pallets/flask/blob/67310ab49613be97a121053dfbbced14657b96eb/src/flask/json/__init__.py#L341) · [Default](https://github.com/pallets/flask/blob/67310ab49613be97a121053dfbbced14657b96eb/src/flask/app.py#L338) · [Application binding](https://github.com/pallets/flask/blob/67310ab49613be97a121053dfbbced14657b96eb/src/flask/app.py#L474) · [Implementation](https://github.com/pallets/flask/blob/67310ab49613be97a121053dfbbced14657b96eb/src/flask/json/provider.py#L125)
- Zipline, story revision `7f2b2d0c355810a5159ee53c6fd4facbf6043988`. The local Storybook fixtures retain the excerpts. [Migration and schema excerpts](../design/prototypes/canvas-storybook/src/zipline-schema-fixture.json) · [Session workflow excerpts](../design/prototypes/canvas-storybook/src/zipline-semantic-workflows.json) · [Baseline DDL](https://github.com/diced/zipline/blob/7f2b2d0c355810a5159ee53c6fd4facbf6043988/drizzle/20260819042236_baseline/migration.sql#L144-L151) · [Drizzle table declaration](https://github.com/diced/zipline/blob/7f2b2d0c355810a5159ee53c6fd4facbf6043988/src/lib/db/schema.ts#L308-L330) · [Conditional session writes](https://github.com/diced/zipline/blob/7f2b2d0c355810a5159ee53c6fd4facbf6043988/src/server/session.ts#L92-L121)

### S09

- Narys approved decisions for revision-bound excerpts and source correspondence. See the Decision and Implementation Notes in each ADR. [ADR-0019](../adr/adr-0019-revision-bound-evidence.md#decision) · [ADR-0020](../adr/adr-0020-first-slice-source-checks.md#decision)
