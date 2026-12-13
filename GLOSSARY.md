# Narys glossary

Terminology used in Narys and its codebase. The product owner chose **Architecture Workspace** for the overall experience and **Canvas** for its interactive surface. Use these terms in product discussions, interface copy and code when they refer to the same concept. [Workspace experience](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/EXPERIENCE.md#4-information-architecture) · [Domain architecture](ARCHITECTURE.md#5-domain-and-data-architecture)

## Workspace, map and canvas

| Term | Meaning |
|---|---|
| **Architecture Workspace** | A Narys workspace that tracks a branch of a connected GitHub repository and gives authorized readers access to the map, changes and evidence. **Workspace** is the short form. |
| **Analysis scope** | The projects and source paths eligible for analysis at a pinned revision. Configure project folders in `narys.toml` and path exclusions in `.narysignore`. |
| **Projection scope** | The inputs that identify a view of one snapshot. The anchor sets the starting point, the lens selects the kind of view, and the route records the steps taken to reach it. |
| **Source revision** | The exact repository commit that a map, observation or excerpt describes. |
| **Architecture map** | Narys's representation of a repository's elements and relationships at a source revision. The **starting map** is the first one Narys publishes. The **current map** is the latest map Narys has published as the workspace default. |
| **Architectural element** | A named part of the system, such as a container or component. Its identity can persist across a rename when source supports continuity. |
| **Relationship** | A connection from one element or implementation symbol to another, such as a call or dependency. Its meaning applies at a source revision. |
| **Implementation symbol** | A source-level declaration relevant to the question being inspected, such as a function, class or interface. |
| **Canvas** | The interactive surface that renders the architecture map. A **node** is the visual representation of an element or symbol on the canvas. |
| **Evidence inspector** | The panel that shows the selected element, relationship or change and the evidence associated with it. **Inspector** is the short form. |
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
| **Snapshot** | An immutable SIR graph with its own `snapshotId`. An admitted correction can produce a new snapshot for the same Git commit. |
| **Admission** | The checks a candidate snapshot must pass before publication. They cover its schema, graph invariants, ontology constraints and pinned source evidence. |
| **Source binding policy** | The versioned rules that bind findings to pinned source. A snapshot records the version used when it was produced. |
| **Projection** | A view derived from a snapshot for a specific scope. The projection engine selects and organizes records and relationships for the canvas and inspector. |
| **Coverage** | The extent of analysis recorded for a subject. Coverage identifies complete, partial and unassessed analysis and links to applicable gaps. |

[SIR schemas and verification](packages/semantic-model/executable/README.md) · [Ontology federation](packages/ontology/README.md) · [Projection engine and wire contracts](packages/projection/README.md)

## Changes, claims and evidence

| Term | Meaning |
|---|---|
| **Architecture change** | A difference in architectural structure, responsibility or relationships across revisions. The **affected behavior** explains what that difference means for how the software works. |
| **Integration comparison** | The before and after revisions that bound a change on the tracked branch. Use **Before** and **After** for the revision controls. |
| **PR attribution** | The association between an integration comparison and the pull request that produced it. A supported branch comparison can have unconfirmed PR attribution. |
| **Architecture observation** | A revision-specific account of an element, responsibility, relationship or flow. A **claim** is an individual statement in that account or about what changed. |
| **Source evidence** | Pinned source used to assess a claim. A **source excerpt** is the short passage Narys checked, identified by repository, commit, file path and line range. |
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
