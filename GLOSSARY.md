# Narys glossary

Terminology used in Narys and its codebase. The product owner chose **Architecture Workspace** for the overall experience and **Canvas** for its interactive surface. Use these terms in product discussions, interface copy and code when they refer to the same concept. [Workspace experience](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/EXPERIENCE.md#4-information-architecture) · [Domain architecture](ARCHITECTURE.md#5-domain-and-data-architecture)

## Workspace, map and canvas

| Term | Meaning |
|---|---|
| **Architecture Workspace** | A Narys workspace that tracks a branch of a connected GitHub repository and gives authorized readers access to the map, changes and evidence. **Workspace** is the short form. |
| **Analysis scope** | The projects and source paths eligible for analysis at a pinned revision. Configure project folders in `narys.toml` and path exclusions in `.narysignore`. |
| **Projection scope** | The inputs that identify a view of one snapshot. The anchor sets the starting point, the lens selects the kind of view, and the route records the steps taken to reach it. |
| **Source revision** | The exact version of a repository that a map, observation or excerpt describes. A Git repository uses a commit ID. A local fixture can use a digest of its files. |
| **Architecture map** | Narys's representation of a repository's elements and relationships at a source revision. The **starting map** is the first one Narys publishes. The **current map** is the latest map Narys has published as the workspace default. |
| **Architecture overview** | A page of supported systems, applications, components and resources in one snapshot and context. If the snapshot has no architectural roots, the overview starts with source modules. |
| **Architectural element** | A named part of the system, such as a container or component. Its identity can persist across a rename when source supports continuity. |
| **Relationship** | A connection from one element or implementation symbol to another, such as a call or dependency. Its meaning applies at a source revision. |
| **Implementation symbol** | A source-level declaration relevant to the question being inspected, such as a function, class or interface. |
| **Canvas** | The interactive surface that renders the architecture map. A **node** is the visual representation of an element or symbol on the canvas. |
| **Viewport** | The part of the canvas you can see at the current position and zoom level. Panning and zooming keep the projection, node positions and selection intact. |
| **Edge** | A directed line on the canvas that represents a relationship or control-flow transition. Its arrow points from the source node to the target node. |
| **Control flow** | The possible order of execution within an operation. A decision selects a branch. An early return ends the current call. A continue statement advances the loop. |
| **Inferred flow** | An illustration in the archived TaskBoard study. Its arrows have no canonical transitions and stay separate from the projected graph. |
| **Nullish guard** | An optional chain tests the result of its receiver once. The true branch of the normalized guard proceeds when that result is neither null nor undefined. Values such as zero, false and the empty string still proceed. |
| **Static control flow** | The possible paths that an analyser establishes from the program. A transition connects two execution points. A verified source excerpt establishes what was written. An observed outcome describes one run with specific inputs. Neither alone establishes the transitions. |
| **Control structure** | The decisions, loops and switches established in one callable or enclosing construct. A canvas summary counts each construct with its own node once. A called implementation has its own counts. |
| **Expression check** | A test inside a step that affects which part of an expression runs. For example, optional access can skip a property lookup. When the map groups the check into the step, the inspector shows the check and its source. The projection retains its paths. |
| **Control lineage** | The containing callable and enclosing constructs of a selected decision or switch. A lineage can start at an operation and cross a call when the projection has evidence for the implementation. It describes static context. It does not record an execution. |
| **Local value origin** | The declarations, possible updates and uses that explain a reference in one callable. Each update needs a control-flow path to the use. A trace can also show a path that leaves the initial value unchanged. It cannot establish a field’s last write or a runtime value. |
| **Branch outcome** | A result of a decision (Yes or No) or a switch dispatch (a case, default or no match). The canvas counts supported outcomes. Two outcomes can lead to the same step. |
| **Branch path** | A sequence of supported control transitions from a selected decision or switch to the next choice, loop, exit or gap. Different evaluations of a compound condition can lead to the same outcome. |
| **Semantic node label** | A short title that the projection derives for one execution step from its verified syntax and available control or value evidence. For example, `accepted++` can display as **Increment accepted count**. A title cannot establish a path, an effect or an observed result. |
| **Connection handle** | A read-only anchor for an edge on a node. A control-flow edge identifies its source and target by projection port ID. A relationship edge anchors directly to each node. |
| **Architecture group** | The boundary of an expanded primary node. Each direct member names that placement in `parentNodeId`. A member can expand into a nested group. Containment alone establishes no execution order or call relationship. |
| **Inline expansion** | A canvas action that reveals the next level of a group in the current scope. For example, expanding **Await application service** reveals the call site. Following the call opens the service in a separate scope. |
| **Expand in place** | A canvas interaction that reveals a node’s children while keeping its siblings on the map. A connection follows the most specific visible endpoints. Collapsing a branch combines its connections at the parent. The inspector opens at the application level. |
| **Evidence inspector** | The panel that shows the selected element, relationship or change and its evidence. **Contextual inspection** lets you open and close this panel while keeping the selection and canvas position. **Inspector** is the short form. |
| **Recent merges** | The workspace control and list for inspecting recent architecture changes from the tracked branch. An entry may show a supported branch comparison with unconfirmed PR attribution. |

[Configure analysis scope](README.md#configure-analysis-scope) · [Projection navigation](packages/projection/navigation/README.md) · [Canvas and overlays](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/EXPERIENCE.md#4-information-architecture)

## Semantic model and projection

| Term | Meaning |
| --- | --- |
| **SIR** | Source Intermediate Representation. Narys's typed model of software at a pinned source revision. It records structure, behavior and relationships together with evidence, provenance and coverage. |
| **Ontology** | The shared vocabulary and constraints for software concepts and relationships. A snapshot pins the ontology release used to interpret its records. |
| **SIR record** | A typed entry in the model, such as a callable, workflow step or source span. Its `kind` determines which fields and references it supports. |
| **Facet** | An additional classification of the same SIR record and identity. An application can carry an HTTP backend facet. |
| **Association** | A typed link between two SIR records, such as a component exposing an operation. |
| **Component participation** | A source element contributes to a component's responsibility. The same element can participate in several components. Participation alone does not establish ownership or a call. |
| **Operation entry** | The callable or exact call site where a capability starts. A helper that implements part of the capability can run after checks or reads at the entry. |
| **Direct caller** | A callable with a supported call site that names the selected callable as a declared target or a possible implementation in this snapshot and analysis context. One caller can have several call sites. The relationship does not establish that the call ran. |
| **Possible read or write** | A static SQL statement effect with an identified target in the selected snapshot and context. A read can retrieve rows. A write can insert, update or delete rows. The evidence alone does not establish execution, a changed row or a commit. |
| **Workflow data access** | Possible reads and writes traced from one selected entry. Each result identifies the calls, control transitions, SQL invocation, statement and affected relation. The workflow can have an inferred name or grouping. Each path needs independent source evidence. |
| **Snapshot** | An immutable SIR graph with its own `snapshotId`. An admitted correction can produce a new snapshot for the same Git commit. |
| **Admission** | The checks a candidate snapshot must pass before publication. They cover its schema, graph invariants, ontology constraints and pinned source evidence. |
| **Source binding policy** | The versioned rules that bind findings to pinned source. A snapshot records the version used when it was produced. |
| **Projection** | A view derived from a snapshot for a specific scope. The projection engine selects and organizes records and relationships for the canvas and inspector. |
| **Scope reference** | A node that points to a record without a primary representation in the current view. Its `canonicalId` identifies that record. For example, Frontend can appear as an application in one view and as a scope reference in another. |
| **Coverage** | The extent of analysis recorded for a subject. Coverage identifies complete, partial and unassessed analysis and links to applicable gaps. |

[SIR schemas and verification](packages/semantic-model/executable/README.md) · [Ontology federation](packages/ontology/README.md) · [Projection engine and wire contracts](packages/projection/README.md)

## Changes, claims and evidence

| Term | Meaning |
|---|---|
| **Architecture change** | A difference in architectural structure, responsibility or relationships across revisions. The **affected behavior** explains what that difference means for how the software works. |
| **Integration comparison** | The before and after revisions that bound a change on the tracked branch. Use **Before** and **After** for the revision controls. |
| **Revision comparison** | Results for an exact pair of snapshots. The **baseline** is the earlier side and the **target** is the side compared with it. The subject preview excludes unchanged results and includes undetermined results. Its count cannot establish how many subjects changed. |
| **Revision marker** | The result of comparing one architectural subject across an exact pair of revisions. **Undetermined** means the comparison could not establish the result. **Source only** means the observed source changed while the compared structure stayed the same. A node without a marker has no displayed result. |
| **PR attribution** | The association between an integration comparison and the pull request that produced it. A supported branch comparison can have unconfirmed PR attribution. |
| **Architecture observation** | A revision-specific account of an element, responsibility, relationship or flow. A **claim** is an individual statement in that account or about what changed. |
| **Source evidence** | Pinned source used to assess a claim. A **source excerpt** is the passage Narys checked at a specific repository, revision, file path and range. Verification confirms the source text. It cannot establish that the code ran. |
| **Supported by source** | The checked source establishes the stated claim within its scope. Use this label for that claim and its revision. |
| **Unconfirmed** | Available evidence leaves the stated claim or association unresolved. Apply the label to the specific item, such as a behavior, PR attribution or deployment. |
| **Possible divergence** | Checked source conflicts with a concrete claim from a PR, commit or related record. |
| **Recorded rationale** | A reason for a change found in an existing record. **Missing rationale** means the available records supply no reason. A stated performance goal is rationale for a change. A measured performance result requires its own evidence. |
| **Deployment evidence** | A record showing that a revision containing the change reached an identified environment. Merge status identifies integration into the tracked branch. |
| **Analysis gap** | An unresolved part of an analysis. A SIR gap can identify missing evidence for a specific record. A gap in merge analysis can leave the current map at an earlier supported revision while an independently supported comparison remains available. |

[Revision-bound evidence](docs/adr/adr-0019-revision-bound-evidence.md) · [Immutable revision comparisons](docs/adr/adr-0029-immutable-revision-comparison.md) · [Analysis gaps](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/EXPERIENCE.md#15-gaps-in-merge-analysis)

## Examples

> In the Flask architecture workspace, the canvas shows the JSON area. The #4692 integration comparison shows how responsibility for constructing JSON responses moved from `jsonify()` to the configurable JSON provider. The inspector shows the pinned source and the rationale from the PR. Deployment is unconfirmed.

[Flask reference case](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/research/2026-11-27-flask-merge-reference-case.md#4-findings-and-expected-canvas)

> The current map is at revision A. An analysis gap remains between A and B. Recent merges shows an independently supported comparison from B to C. Its inspector opens evidence from B and C.

[Publication continuity test](apps/narys/tests/integration/sir-worker-cutover.test.ts)

## Code entry points

| Term | Code |
|---|---|
| Workspace configuration | [`WorkspaceConfiguration`](apps/narys/src/feature/architecture/domain/workspace-configuration.ts) validates the configured repository and revision. |
| SIR snapshot | [`SirSnapshot`](packages/semantic-model/src/domain/sir-snapshot.ts) owns the admitted, immutable snapshot. |
| Projection | [`SirProjection`](packages/projection/src/sir-projection.ts) produces the view from semantic facts. |
| Workspace shell | [WorkspaceShell](packages/ui/src/components/workspace-shell.tsx) shows the session action and the current state of the workspace while the canvas is under development. |
| Architecture comparison | [`ArchitectureComparison`](packages/semantic-model/src/domain/architecture-comparison.ts) compares supported observations from two revisions. |

Use **publish a map** for making revisioned results available to authorized readers. Use **publish a workspace** for the opt-in setting that enables eligible public reads. [Automatic map publication](docs/adr/adr-0018-automated-map-publication.md) · [Workspace publication](docs/adr/adr-0017-workspace-publication.md)

“Living architecture” can describe the product experience. The domain, data and interface names identify the specific thing an engineer works with.
