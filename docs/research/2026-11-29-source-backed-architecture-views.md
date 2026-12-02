---
title: "Source-backed architecture views for large codebases"
date: 2026-11-29
scope: feature
status: complete
---

# Source-backed architecture views for large codebases

## 1. Summary

Use **C4 to navigate structure, ISO/IEC/IEEE 42010 to decide what each view answers, and source analysis to substantiate what the view says**. The closest cross-industry example is NIST's manufacturing model. Opening an activity shows its child activities while retaining the parent-facing inputs, outputs and controls. NASA adds a complementary practice. Decompose what the system does, allocate those responsibilities to parts and trace the resulting design to implementation and verification. [S01](#s01) · [S02](#s02) · [S03](#s03) · [S04](#s04)

Apply those ideas in one Narys workflow. Start at a component and its responsibility, open a specific scenario, then inspect the exact conditions, effects and source at the selected revision. The 1.2-million-line Excel case shows that task-specific architecture views can be tied to source at that scale with an engineer-supplied mapping. The evidence for automatically recovering reliable boundaries across large repositories remains limited. [S08](#s08) · [S09](#s09)

## 2. Research question and scope

How should an engineer navigate from a large codebase's architecture to enough implementation detail to predict behavior and verify a merge? This report examines software architecture description and recovery, aerospace systems engineering and manufacturing functional models. It uses the Narys worker and the earlier Flask provider change as reference cases. It informs the choice of a first exploration. Standards adoption, product scope and implementation require their own decisions. [Earlier standards review](2026-11-27-human-control-plane.md#3-standards-and-authoritative-guidance) · [S13](#s13)

## 3. Standards and authoritative guidance

| Source | Version and status | Applicability | Verified scope or guidance | Evidence |
| --- | --- | --- | --- | --- |
| ISO/IEC/IEEE 42010 | 2022, edition 2, published | Voluntary reference for architecture description | Defines architecture description concepts and covers viewpoints, views, model kinds and correspondences. Its scope leaves the choice of notation and generation method open. | [S01](#s01) |
| C4 model | Simon Brown's public method, undated live guidance | Already informs the Narys prototype | Context, containers, components and code give levels of structural detail. Dynamic diagrams cover selected collaborations. Use the levels that serve the task. | [S02](#s02) · [S13](#s13) |
| NASA Systems Engineering Handbook and NPR 7150.2D | Handbook NASA/SP-2016-6105 Rev 2. Directive revision D, effective March 2022 through March 2027 | NASA guidance and agency requirements. Transferable as an engineering practice | The handbook decomposes functions and allocates them to lower-level product elements. NPR 7150.2D specifies bidirectional traceability by software class, including design components to code for Classes A, B and C. | [S03](#s03) |
| ISO/IEC/IEEE 31320-1 and NIST manufacturing model | IDEF0 standard, 2012, confirmed in 2024. NIST public demonstration | Voluntary functional modeling reference and concrete navigation example | The standard defines IDEF0 syntax and semantics. The model shows how to open child activities with labeled inputs, outputs, controls and mechanisms. | [S04](#s04) |
| ISO/IEC 19506 and OMG KDM | ISO 2012 edition confirmed in 2025, based on OMG 1.3. OMG 1.4 adopted December 2016 | Reference for representing recovered software and exchanging it with tools | The Knowledge Discovery Metamodel covers existing software assets and associations. OMG 1.4 defines source references, control flows and structural groups. | [S05](#s05) |
| OMG UML and SysML | UML 2.5.1, formal since 2017. SysML 2.0, formal since 2025 | Vocabulary and notation references | UML defines activity, state and interaction models. SysML defines allocations across model structures and views that expose selected elements. | [S06](#s06) |
| ISO 10303-242 (STEP AP242) | Published fourth edition, 2025. ISO records it as due for revision | Manufacturing data-exchange analogy | The public scope covers versioned interfaces, configuration and links between analyses and results. A NIST manufacturing experiment illustrates the practical difficulty of maintaining identity across tools. | [S07](#s07) |

## 4. Findings

| ID | Finding | Basis | Implication for Narys |
| --- | --- | --- | --- |
| F01 | **Depth and viewpoint solve different problems.** Depth changes how much of a component's implementation is visible. A viewpoint selects the question, such as who owns a responsibility or how an outcome is reached. | [S01](#s01) · [S02](#s02) · [S06](#s06) | Use structural drill-down for orientation. Let the engineer open a behavior view for the same component and follow a scenario across its neighbors. |
| F02 | **A child view can preserve the meaning of the parent.** NIST shows child activities inside a parent boundary and distinguishes inherited interfaces from details local to one level. NASA records inputs, outputs, failures and interfaces during functional analysis. | [S03](#s03) · [S04](#s04) | On opening a component, retain the selected responsibility and its boundary. Show the internal steps that explain it, with a direct return to the parent and context for relevant external connections. |
| F03 | **The relationship between levels needs evidence of its own.** KDM links model elements to source regions. NASA distinguishes a link to code from a link to verification. In a small manufacturing experiment, NIST and MTC could align datasets manually and recommended persistent identifiers to support automatic alignment. | [S03](#s03) · [S05](#s05) · [S07](#s07) | Track component identity separately from source location. Link responsibilities and relationships to the symbol, registration, configuration or other facts that establish them. Preserve the evidence at each revision. |
| F04 | **A question about behavior often depends on conditions and data from several places.** Program slicing selects relevant statements for a particular observation. A program dependence graph represents the data and control dependencies needed to do that. Semantic Diff is prior work on comparing procedure effects. | [S10](#s10) | Start with a meaningful call, write, emitted event or return. Trace the input, branch and binding that govern it. Compare the checked effect and its conditions across revisions. |
| F05 | **Large-scale recovery and usable presentation need separate tests.** A Microsoft engineer used reflexion models on 1.2 million lines of Excel C and manually supplied and refined the mapping. In that case, most detailed investigation used text. A later recovery benchmark found low agreement with its reference architectures despite improvements from better dependencies. A recent C4-style design probe found value in structural diffs, with some tasks needing different views. | [S08](#s08) · [S09](#s09) · [S12](#s12) | Show coarse structure grounded in explicit boundaries where available. Keep candidate groupings and coverage gaps inspectable. Evaluate the canvas against compact source-linked text on the same tasks. |

### First-principles implications

An explanation is adequate when it preserves the facts that determine the answer to a question. For example, removing a path-resolution helper from a scheduling diagram is valid if it cannot change the answer about the scheduling rule under inspection. Removing the early return destroys that answer. If the question is about where the database is opened, the relevance changes. Layout alone cannot decide which detail to retain. [S10](#s10) · [S13](#s13)

A repository contains explicit declarations and some higher-level boundaries, such as processes, registrations and configured implementations. A business responsibility can span several of those boundaries. The same component can participate in several scenarios. The source can establish a supported subset of assignments, and documentation or maintainers can supply intent. Allow a statement of intent and the observed implementation to disagree. Use component identity to connect views, exact commit and source ranges to support claims, and runtime evidence to establish a particular execution. [S01](#s01) · [S03](#s03) · [S05](#s05) · [S08](#s08) · [S09](#s09)

### Worked example for PR #5

This proposed route uses the manually checked first-parent comparison. It describes the dispatch decision after the starting-map worker returns normally. The last step can expose both the return contract and the runtime branch. [S13](#s13)

| Step | Question | What the engineer sees |
| --- | --- | --- |
| Worker overview | What is the worker responsible for? | Runs due architecture work. Its starting-map and merge-analysis responsibilities are visible alongside their main interfaces. |
| Job dispatch | How does it choose the next job? | Walk through one invocation while retaining the worker boundary. The starting-map worker reports a result that controls whether dispatch proceeds to merge analysis. |
| Compare revisions | What changed in this scenario? | Before, the invocation returned the starting-map worker's result directly. After, `processed` returns early and `idle` allows dispatch to proceed to merge analysis. |
| Inspect evidence | Which lines establish that, and what can I predict? | Open the old return, the new guard and call, and the result contract at their respective commits. The contract shows that `idle` means no job was leased. The failure handler can return `processed`, so a recorded starting-map failure can also take the early return. |

### What the current source pipeline supplies

The merge reader already gets both pinned versions of the selected source and a bounded set of imported files. That is enough input for the worker example. The checker records direct calls and has specific support for an explicit Python provider binding. The general comparison uses sorted call targets, so a guard can change while the call list stays identical. A branch, its consequence and the decisive symbol bindings must become checked facts before the mockup can be generated reliably. Fetch additional evidence only when a specific claim depends on a missing caller, registration, configuration or implementation. [S13](#s13)

At repository scale, a plausible design is to reuse file-local extraction for unchanged content and resolve cross-file references for the selected area or scenario. GitHub's published name-resolution work provides a precedent for file-incremental indexing. Narys would also need dependency-aware invalidation for summaries affected by changed imports or configuration, plus explicit bounds and coverage for each query. The current reader is scoped and capped. End-to-end extraction cost, correctness and coverage at a million lines remain open. [S11](#s11) · [S13](#s13)

## 5. Alternatives and trade-offs

| Approach | Evidence of suitability | Constraints and costs | Unknowns |
| --- | --- | --- | --- |
| C4 hierarchy backed by a call and import graph | Familiar orientation and simple source navigation | High-level grouping and direct calls capture structure. The worker decision requires additional analysis. | How many useful tasks can stay at the overview? [F01](#4-findings) · [F04](#4-findings) |
| **C4 navigation with a source-backed scenario at the selected component** | NIST demonstrates boundary-preserving navigation. Reflexion models demonstrate inspectable links to source at scale. | Requires checked behavior facts and explicit correspondence between components, flows and code. Fit the analysis to each supported scenario. | Can Narys produce sufficiently accurate views with low setup and maintenance effort? [F02](#4-findings) · [F03](#4-findings) · [F05](#4-findings) |
| Adopt a complete KDM or SysML representation | Rich vocabulary and potential exchange with compatible tools | Adds mapping and conformance work. Each format still requires reliable extraction and a task-specific view. | Which integration would use the exchange format? [S05](#s05) · [S06](#s06) |
| Source-linked text with a structural map for orientation | The Excel practitioner used text for most investigation. Text affords direct comparison of conditions and code. | A paragraph can be compact for one decision. Following a path across several components may require more navigation. | On which tasks does a behavior canvas improve time or correctness? [S08](#s08) · [S12](#s12) |

## 6. Conclusions and recommendations

Choose a bounded exploration of **component → scenario → source**, starting with explaining an architecture-changing merge. Use C4 names where the source supports those boundaries, an IDEF0-inspired view of the component boundary, and a small behavior model with typed interfaces, conditions and effects. Borrow KDM's link to source regions and NASA's distinction between implementation and verification evidence. A model can propose a responsibility or decide which checked facts to summarize. Support each claim at the selected revision before displaying it as established. [F01–F05](#4-findings) · [S13](#s13)

Evaluate PR #5, Flask's provider handoff, a guard-only variant with identical calls and a change whose binding cannot be resolved. Set the expected condition, responsible component, source pins and expected uncertainty from independent source reading before generating views. Compare the current call view with the proposed evidence and layout. Then compare the new canvas against text carrying the same evidence to isolate the visual contribution. Ask engineers to predict a new outcome and locate decisive source. Record accuracy, time, false certainty, omissions and any manual mapping effort. Use the findings to decide where to invest in extraction and where to keep a text view. [S08](#s08) · [S09](#s09) · [S12](#s12) · [S13](#s13)

## 7. Limitations and open questions

| Question or limitation | Effect on conclusion | How to resolve |
| --- | --- | --- |
| The full ISO texts for 42010, 31320-1 and AP242 were unavailable in this review. | Claims about those standards are limited to catalogue scope and accessible previews. The NIST model demonstrates the actual navigation pattern. | Review the full clauses if formal adoption or conformance becomes a product objective. |
| The industrial Excel case used a manual mapping. The recovery benchmark and design probe cover specific methods and tasks. | They establish feasibility and constraints under those conditions. Accuracy, usability and automation at Narys's target scale remain open. | Test a representative large repository after validating the smaller cases. Measure extraction coverage and cost independently from comprehension. |
| Dynamic dispatch, generated code, build variants and external services can change the actual path. | A source-backed view covers the known implementation and its stated conditions. The same claim needs different evidence to establish observed execution. | Check the applicable build or configuration. Add scoped test or runtime evidence when the task requires it. |
| This review manually checked the worker revisions and the published reference cases. | The examples establish the expected explanation. Automated generation and comparative user performance are untested. | Carry out the proposed replay and task comparison before making a general claim. |

## 8. Sources

Public sources were accessed on November 29, 2026. Local implementation was inspected at `f262cd016389982f9e8426c2d16a8650f1e5fce7`, with exact comparison revisions listed under S13. The report follows the repository's STE-inspired writing guidance. Formal controlled-language conformance was outside the review.

### S01

ISO, IEC and IEEE. *Software, systems and enterprise — Architecture description*, ISO/IEC/IEEE 42010:2022, edition 2, November 2022. See scope and the preview contents for §§5.2.3, 5.2.7, 5.2.11 and 8. The catalogue and preview establish subject and scope. [ISO catalogue](https://committee.iso.org/cms/live/live/en/sites/isoorg/contents/data/standard/07/43/74393.html) · [ANSI preview](https://webstore.ansi.org/preview-pages/iso/preview_iso%2Biec%2Bieee%2B42010-2022.pdf)

### S02

Simon Brown. *The C4 model for visualising software architecture*, live documentation. See static structure diagrams, component abstraction and dynamic diagram guidance. These establish navigation levels, interface-based component grouping and scenarios as supporting views. [Diagrams](https://c4model.com/diagrams) · [Component](https://c4model.com/abstractions/component) · [Dynamic diagram](https://c4model.com/diagrams/dynamic)

### S03

NASA. *NASA Systems Engineering Handbook*, NASA/SP-2016-6105 Rev 2, §4.3.1.2. See the functional analysis procedure, decomposition and interface descriptions. *NASA Software Engineering Requirements*, NPR 7150.2D, 2022, §3.12.1 and Table 1. See the required traceability pairs and their applicability by class. [Systems Engineering Handbook](https://www.nasa.gov/reference/4-0-system-design-processes/) · [NPR 7150.2D](https://nodis3.gsfc.nasa.gov/displayDir.cfm?Internal_ID=N_PR_7150_002D_&page_name=Chapter3)

### S04

ISO, IEC and IEEE. *Syntax and Semantics for IDEF0*, ISO/IEC/IEEE 31320-1:2012, catalogue scope and 2024 confirmation. NIST's public circular-economy manufacturing model illustrates parent and child navigation, boundary arrows and the four role types. NIST's historical FIPS 183 Appendix B §B.2 explains the decomposition convention. The U.S. federal publication was withdrawn in 2008. [ISO catalogue](https://committee.iso.org/cms/live/live/en/sites/isoorg/contents/data/standard/06/06/60615.html?browse=ics) · [NIST navigation guide](https://pages.nist.gov/circular-economy-manufacturing-models/instructions.html) · [Produce Product activity](https://pages.nist.gov/circular-economy-manufacturing-models/pce/pce/actuseProduce_Product5604.html) · [Historical FIPS](https://nvlpubs.nist.gov/nistpubs/Legacy/FIPS/fipspub183.pdf#page=51) · [Withdrawal notice](https://www.govinfo.gov/content/pkg/FR-2008-09-02/html/E8-20138.htm)

### S05

ISO and IEC. *Knowledge Discovery Meta-Model (KDM)*, ISO/IEC 19506:2012, edition 1, confirmed 2025. OMG. *Knowledge Discovery Meta-Model*, v1.4, formal/2016-09-01, adopted December 2016. See the Source package's `SourceRef`, §13.5 ActionFlow and §§19.1–19.3 Structure. The catalogue establishes exchange scope. The OMG clauses establish representation and traceability vocabulary. [ISO catalogue](https://www.iso.org/standard/32625.html?trk=article-ssr-frontend-pulse_little-text-block) · [OMG catalogue](https://www.omg.org/spec/KDM/1.4/About-KDM) · [OMG normative text](https://www.omg.org/spec/KDM/1.4/PDF)

### S06

Object Management Group. *Unified Modeling Language*, v2.5.1, December 2017, clauses 14, 15 and 17 for state machines, activities and interactions. *Systems Modeling Language*, v2.0, adopted in 2025, language document formal/26-03-02, §§7.14–7.18, 7.24 and 7.26 for interfaces, allocations, behavior, verification and views. These are model languages. Their existence leaves source recovery and view selection as design work. [UML](https://www.omg.org/spec/UML/2.5.1/PDF) · [SysML status](https://www.omg.org/spec/SysML/About-SysML/) · [SysML language](https://www.omg.org/spec/SysML/2.0/Language/PDF)

### S07

ISO. *Product data representation and exchange — Part 242: Application protocol: Managed model-based 3D engineering*, ISO 10303-242:2025, edition 4, catalogue scope, especially interfaces and analysis management. Hedberg and colleagues, *Defining requirements for integrating information between design, manufacturing, and inspection*, 2021, §§5–6. The study reports practical data alignment limits and recommends persistent identifiers. [AP242 catalogue](https://committee.iso.org/standard/84300.html) · [NIST and MTC experiment](https://tsapps.nist.gov/publication/get_pdf.cfm?pub_id=928791#page=25)

### S08

Gail C. Murphy, David Notkin and Kevin J. Sullivan. *Software Reflexion Models: Bridging the Gap between Source and High-Level Models*, FSE 1995, §§4–6 and Table 1. Murphy and Notkin. *Reengineering with Reflexion Models: A Case Study*, IEEE Computer, August 1997, Figure 2 and pp. 32–34. These report a source-to-model mapping, an inspectable relationship and practitioner use on Excel. [Method and performance](https://www.cs.ubc.ca/~murphy/papers/rm/reflexion_model_fse95.pdf) · [Excel case study](https://www.cs.ubc.ca/~murphy/papers/rm/rm-case-study.pdf)

### S09

Lutellier and colleagues. *Comparing Software Architecture Recovery Techniques Using Accurate Dependencies*, ICSE 2015, abstract and §IX. Includes Chromium at 9.7 million lines and compares recovery accuracy under two dependency representations. The findings apply to the studied methods and reference architectures. [Paper](https://jgarcia.ics.uci.edu/wp-content/uploads/archdeps_icse_seip_2015.pdf)

### S10

Mark Weiser. *Program Slicing*, IEEE Transactions on Software Engineering, July 1984, pp. 352–353 and Figure 1. Jeanne Ferrante, Karl J. Ottenstein and Joe D. Warren. *The Program Dependence Graph and Its Use in Optimization*, ACM TOPLAS, July 1987, §3. Daniel Jackson and David A. Ladd. *Semantic Diff: A Tool for Summarizing the Effects of Modifications*, ICSM 1994, author-hosted abstract. These establish a method of selecting facts relevant to an observation, a representation for the dependencies, and a precedent for comparing procedure effects. [Program Slicing](https://www.cs.kent.edu/~jmaletic/cs63901/readings/Weiser84.pdf) · [Program Dependence Graph](https://web.eecs.umich.edu/~mahlke/courses/583w24/reading/ferrante_toplas_87.pdf) · [Semantic Diff](https://www.cs.cmu.edu/~Compose/paper_abstracts/dnj/semantic_diff.html)

### S11

Douglas A. Creager and Hendrik van Antwerpen. *Stack Graphs: Name Resolution at Scale*, EVCS 2023, abstract and introduction. The authors describe file-incremental extraction and query-time resolution in GitHub's code navigation. The precedent applies to symbol binding. GitHub archived the public implementation in 2025. [Paper](https://drops.dagstuhl.de/entities/document/10.4230/OASIcs.EVCS.2023.8) · [Archived implementation](https://github.com/github/stack-graphs)

### S12

Sahni and colleagues. *Rasoi: Visual Diffs for Evaluating Structural Changes Made by Coding Agents*, arXiv v1, November 12, 2026, §§V–VII and Appendix A. A one-week deployment with twelve developers supports investigating multi-level visual comparison. The authors describe limitations of C4 for some tasks and of the study's comparisons. [Preprint](https://arxiv.org/html/2611.16293v1)

### S13

Narys. SPEC-001, SPEC-006–009, SPEC-020–021 and the current C4-inspired design. Implementation locators are `GitHubRepositoryReader.readIntegrationAt`, `SourceRevision.extract` and `IntegrationSourceChecker.changed`. PR #5's first parent is `03a86bc08f0f47f14d0761df2368fad945c8606b`, runtime lines 58–64. The merge is `f072516b7548543578fec7687c068dd9914e998c`, runtime lines 72–87 and `analysis-worker.ts` lines 55–56, 73–75 and 144–153. The local Flask report records the second reference comparison. [Specification](../../SPEC.md#3-observable-behavior) · [Design](../../DESIGN.md#3-local-storybook-preview) · [Reader](../../apps/narys/src/feature/architecture/infrastructure/github/github-api.ts) · [Extraction](../../apps/narys/src/feature/architecture/infrastructure/analysis/source-revision.ts) · [Comparison](../../apps/narys/src/feature/architecture/infrastructure/analysis/integration-source-checker.ts) · [Runtime](../../apps/narys/src/feature/architecture/infrastructure/runtime/analysis-worker-runtime.ts) · [Worker contract](../../apps/narys/src/feature/architecture/application/analysis-worker.ts) · [Flask reference](2026-11-27-flask-merge-reference-case.md)
