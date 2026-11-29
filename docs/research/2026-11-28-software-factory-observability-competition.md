---
title: "Does Narys have competitors in software factory observability?"
date: 2026-11-28
scope: product
status: complete
---

# Software factory observability and Narys competitors

## 1. Summary

Narys has direct competitors. Archyl has the broadest documented overlap. It generates architecture maps from code, tracks architecture-relevant merges, links architectural decisions, and tracks deployments by revision and environment. CodeBoarding is the closest benchmark for interactive source-derived revision comparisons. PR Lens and ArchiLens cover architectural change in pull requests. Eyrie follows local edits, and Entire preserves agent sessions with their commits. [S15](#s15) · [S02](#s02) · [S03](#s03) · [S04](#s04) · [S05](#s05) · [S06](#s06)

Observing how software is produced and tracking how its architecture changes both have established precedents. Narys's proposed advantage is a shared record that automatically evaluates concrete change claims against the revisions immediately before and after integration. The workspace would show the decisive source, what it supports, where it conflicts with the description, and what remains uncertain. The competitive question is whether engineers can reach a more accurate understanding with less work. [S01](#s01) · [S08](#s08) · [S09](#s09) · [S15](#s15)

## 2. Research question and scope

Does the approved Narys V1 workflow have direct competitors, and is an observability layer for agent-driven software factories a new idea? This report updates the competitive comparison in the earlier research, which examined a pre-merge review workflow. It uses the current post-merge V1 specification and public primary sources available on November 28, 2026. The comparison covers the workflow trigger, maintained architecture state, revision comparisons, links to evidence, recorded rationale, and deployment. [Earlier research](2026-11-27-human-control-plane.md#42-competitive-capabilities) · [S01](#s01)

In V1, an engineer configures one area of an existing GitHub repository. Narys automatically publishes a starting map and supported effects of later architecture-changing merges from people and agents. A source observation describes what the code supports at an identified commit. A reason comes from an existing record. Deployment requires separate evidence for a revision and environment. [S01](#s01)

## 3. Standards and authoritative guidance

| Source | Status | Applicability | Relevant guidance |
|---|---|---|---|
| OpenTelemetry CI/CD semantic conventions | Release Candidate | Industry reference for observing delivery | Defines pipeline and task runs and their results. The working group's first conventions appeared in 2024. [S09](#s09) |
| SLSA build provenance | Version 1.2, approved specification | Industry reference for artifact provenance | Associates an artifact with its build method and inputs. Source correspondence, rationale, and deployment each need their own evidence. [S10](#s10) |

The earlier report reviews architecture description references, including ISO/IEC/IEEE 42010 and the C4 model. This report uses those findings as background. [Earlier standards review](2026-11-27-human-control-plane.md#3-standards-and-authoritative-guidance)

## 4. Findings

| ID | Finding | Basis | Implication |
|---|---|---|---|
| F01 | Build and agent observability already exist as products and conventions. | [S09](#s09) · [S11](#s11) · [S12](#s12) | The term can make buyers expect build metrics, run traces, cost, and failure diagnosis. |
| F02 | Source-backed architectural comparison predates today's coding agents. | [S08](#s08) | A generated architecture map or visual diff is an established technique. |
| F03 | Archyl combines source-derived modeling, architecture change requests on merge, linked decisions, and deployment evidence. CodeBoarding maintains source-derived maps, supports commit comparisons, and tracks issues tied to merged changes. | [S02](#s02) · [S15](#s15) | A live map, merge timeline, and links to rationale and deployment already have direct competition. |
| F04 | Eyrie checks whether a commit matches its message. Entire already captures agent context as commit-linked evidence. | [S05](#s05) · [S06](#s06) | A claim about recovering intent or checking an agent's account needs a narrower comparison. |
| F05 | Research has already applied visual architecture diffs to agent edits. | [S13](#s13) | The contribution to test is whether Narys helps engineers understand integrated changes over time and judge what the available evidence establishes. |

### Evidence of prior work

- In 1995, software reflexion models showed agreements and disagreements between a human-defined design view and structure recovered from source. In 2021, Striffs presented the structural effect of pull requests against the existing architecture. CodeSee released self-updating maps and visual code review in the same period. GitKraken acquired CodeSee in 2024. [S08](#s08)
- In 2021, Datadog released CI Visibility for build and test monitoring. OpenTelemetry started its CI/CD observability group in 2023. Factory's June 2026 launch explicitly describes an agent-driven software factory that observes itself. LangSmith and CloudWatch document observability for coding agents across multiple tools. [S09](#s09) · [S11](#s11) · [S12](#s12)
- In November 2026, the Rasoi preprint reported a week-long study with 12 developers. Its research prototype shows added, modified, and removed architecture elements and connections after agent edits, across multiple levels of detail. The study reports how participants used the tool to inspect changes. It leaves commercial demand and long-term reuse open. [S13](#s13)

## 5. Alternatives and trade-offs

| Alternative | Publicly documented overlap | Distinction relevant to V1 |
|---|---|---|
| **Archyl** | Source-derived C4 models, automatic discovery on default-branch pushes, architecture change requests on merge, visual comparisons of release snapshots, decisions linked to files and architecture, and deployment ingestion by SHA and environment. An agent skill can document the shipped change. | Its documented incremental discovery queues new elements for review and skips deleted files. Narys specifies automatic publication of supported effects of an actual integration, including removed relationships, conflicting PR claims, and partial observations. The quality and effort of the full workflows are open questions. [S01](#s01) · [S15](#s15) |
| **CodeBoarding** | Interactive source-derived architecture views, source navigation, commit and branch comparisons, automatic PR diagrams, and baseline updates on default-branch pushes. Optional Problem History links bug issues, merged changes, and architecture findings. | Its documented automatic PR analysis compares the PR head with its merge base. Narys specifies an explanation using the revisions immediately before and after integration, with source correspondence, attributed rationale, and a deployment observation. [S01](#s01) · [S02](#s02) |
| **PR Lens and ArchiLens** | PR Lens uses a maintained baseline, architecture and flow diagrams, and automatic updates inside pull requests. ArchiLens provides source-derived maps, base/head comparisons, process-flow views, and dependency rules. | A maintainer may get the necessary understanding during review and have little reason to open another workspace after the change lands. [S03](#s03) · [S04](#s04) |
| **Eyrie** | Local architecture map updated on save, component-linked commit history, optional checks of commit descriptions, and agent-recorded intent. | The documented map follows a local checkout and the edit session. The project lists branch and commit architecture comparisons under its roadmap. [S05](#s05) |
| **Entire** | Checkpoints associate prompts and agent sessions with Git commits. Trails bring agent context and evals into change review. Entire also offers a codebase graph. | It can preserve richer rationale when a team captures the session. Narys starts from repository records that are already available and checks concrete change claims against the integrated source. [S01](#s01) · [S06](#s06) |
| **Zindex** | Publishes recipes for a living architecture diagram from repository scans and visual comparisons against proposed changes. Diagram revisions are retained. | A configured recipe is a substitute when the team can supply detection rules and maintain its diagram workflow. [S07](#s07) |
| **Factory and Cosmos** | Vendor platforms offer agent work tracking, review, and verification. Factory also advertises a living repository wiki through AutoWiki. | These are broader substitutes for teams that choose a factory platform. Narys's approved workflow starts from an existing GitHub repository and works from the merged result. [S01](#s01) · [S12](#s12) |
| **Existing GitHub workflow** | The code diff, PR, linked issue or decision, and deployment records already supply the inputs. A human can put the decisive links in a handoff. | This is the lowest-friction comparison for a team that already handles handoffs well. [S01](#s01) · [S14](#s14) |

## 6. Conclusions and recommendations

Use **“See how your architecture changes as agent-written code merges”** as a positioning hypothesis. The existing README promise to help engineers understand what their agents build fits this direction. The product claim is strongest when it shows where a responsibility moved, which source supports that observation, why the change was made if recorded, and whether the relevant revision reached an environment. Keep the source evidence and any gaps visible in the same workflow. [S01](#s01)

For the next positioning decision, compare Narys with Archyl, CodeBoarding, and an ordinary GitHub handoff on the same changes. Use the existing Flask reference for a controlled baseline and add recent agent-led merges for intended use. Ask a maintainer to identify what behavior changed, cite decisive evidence, find the rationale, and distinguish integration from deployment. Include a plausible PR claim the source contradicts and a case with missing evidence. Measure answer accuracy, time, setup effort, and whether people return on later changes. This can distinguish the value of the evidence from the value of the map. [S01](#s01) · [S02](#s02) · [S14](#s14) · [S15](#s15)

## 7. Limitations and open questions

| Limitation | Effect | Evidence that would change the conclusion |
|---|---|---|
| The comparison uses public product documentation and technical records. | It establishes documented overlap. Relative quality, private features, and performance on the same merges are unknown. | A hands-on replay of the same cases with Archyl, CodeBoarding, and Narys. |
| Narys V1 is an approved specification for work in development. | The proposed advantage describes intended behavior. The product has yet to demonstrate it across representative merges. | The first operational slice processes real changes accurately, including cases with ambiguous or incomplete evidence. |
| The search focused on alternatives close to the approved workflow. | It cannot establish exclusivity, market demand, or willingness to pay. | Interviews and repeated use by engineers responsible for agent-heavy repositories. |

## 8. Sources

Public sources were accessed on November 28, 2026. The local sources were read at repository revision `03a86bc08f0f47f14d0761df2368fad945c8606b`.

### S01

Narys. Approved V1 specification and target architecture. See SPEC-006 through SPEC-011 and SPEC-020 through SPEC-023 for change reporting and revision evidence. [V1 specification](../../SPEC.md#3-observable-behavior) · [Architecture overview](../../ARCHITECTURE.md#1-overview) · [README](../../README.md#what-narys-is-building)

### S02

CodeBoarding. Current getting-started documentation, engine README, and GitHub Action README. See Compare any two refs, Review pull requests, Keep the baseline current, and Problem history. These establish intended behavior for revision comparisons, source navigation, and post-merge records. [Getting started](https://codeboarding.org/getting-started) · [Engine](https://github.com/CodeBoarding/CodeBoarding) · [Review and sync](https://github.com/CodeBoarding/CodeBoarding-action#review-pull-requests) · [Problem history](https://github.com/CodeBoarding/CodeBoarding-action#problem-history)

### S03

Coldtea. PR Lens README and August 27, 2026 guide. The guide describes how the hosted app keeps a baseline and redraws the PR against it. [PR Lens](https://github.com/coldteadotai/pr-lens) · [Architecture diagrams from Git diffs](https://prlens.dev/guides/architecture-diagram-from-a-git-diff)

### S04

ArchiLens. Current product documentation. See the analysis levels, GitHub Action, architectural change summary, and dependency rules. [ArchiLens](https://saurabh-oss.github.io/archilens/)

### S05

Eyrie. Current repository README, which describes project status as early. See Commit history and AI notes, agent integration, and the roadmap. [Eyrie](https://github.com/eyrie-hq/eyrie#commit-history-and-ai-notes) · [Roadmap](https://github.com/eyrie-hq/eyrie#roadmap)

### S06

Entire. February 14, 2026 Checkpoints release and October 26, 2026 forge announcement. The CLI description explains how recorded session context is associated with a commit. [Checkpoints release](https://entire.com/blog/entire-dispatch-0x0001) · [CLI design](https://entire.io/blog/the-entire-cli-how-it-works-and-where-its-headed) · [Trails and forge announcement](https://entire.com/news/entire-launches-an-independent-git-forge-for-agent-human-collaboration)

### S07

Zindex. Current examples for a repository-derived diagram with incremental updates and a structural comparison of diagram revisions. [Examples](https://zindex.ai/examples/) · [Proposed-change architecture diff](https://zindex.ai/examples/pr-architecture-diff/)

### S08

Murphy, Notkin, and Sullivan, FSE 1995. Fadhel and Sekerinski, ICCQ 2021. CodeSee's October 2021 product introduction and GitKraken's May 2024 acquisition announcement. These establish precedents for source-to-model comparison, structural review, and a self-updating code map. [Software Reflexion Models](https://www.cs.ubc.ca/~murphy/papers/rm/fse95.html) · [Striffs](https://www.cas.mcmaster.ca/~emil/pubs/FadhelSekerinski21StriffsPreview.pdf) · [Introducing CodeSee Maps](https://www.youtube.com/watch?v=CKeMsEwlIk4) · [GitKraken acquisition](https://www.gitkraken.com/press/gitkraken-acquires-codesee-launches-devex-platform)

### S09

OpenTelemetry. February 24, 2025 history of the CI/CD project and current pipeline-span specification. The history dates the work to November 2023 and identifies the first release with CI/CD conventions as v1.27.0. [CI/CD project history](https://opentelemetry.io/blog/2025/otel-cicd-sig/) · [CI/CD spans](https://opentelemetry.io/docs/specs/semconv/cicd/cicd-spans/)

### S10

SLSA. Approved v1.2 build provenance specification. See Purpose and Model for the claims made about a built artifact. [Build provenance](https://slsa.dev/spec/v1.2/build-provenance#purpose)

### S11

Datadog October 26, 2021 CI Visibility announcement, LangChain July 14, 2026 coding-agent tracing guide, and current Amazon CloudWatch documentation. These establish commercial availability or documented operation for pipeline and coding-agent telemetry. [Datadog CI Visibility](https://www.datadoghq.com/about/latest-news/press-releases/datadog-delivers-industry-first-observability-for-software-build-and-testing-pipelines/) · [LangSmith coding-agent tracing](https://www.langchain.com/blog/your-coding-agents-are-a-black-box-heres-how-to-crack-them-open) · [Amazon Coding Agent Insights](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/coding-agents-insights.html)

### S12

Factory's June 15, 2026 factory announcement and current product page. Augment Code's current Cosmos product page. Also see StrongDM's February 6, 2026 account for a deployed factory approach organized around scenarios and observed outcomes. [Factory 2.0](https://factory.com/news/software-factory) · [Factory product](https://factory.com/) · [Cosmos](https://www.augmentcode.com/product/cosmos) · [StrongDM Software Factory](https://factory.strongdm.ai/)

### S13

Sahni and colleagues. *Rasoi: Visual Diffs for Evaluating Structural Changes Made by Coding Agents*, arXiv v1, November 12, 2026. See sections III through V for the prototype, study, and results. [Rasoi](https://arxiv.org/html/2611.16293v1)

### S14

Narys. Manual Flask reference and approved intended-use comparison. The reference records expected source change, rationale, and gaps for one real merge. [Flask reference](2026-11-27-flask-merge-reference-case.md) · [V1 release acceptance](../requirements/product.md#release-acceptance)

### S15

Archyl. Current discovery, CI, release, CLI, and coding agent documentation. See Incremental Discovery, Auto CR, release comparison, the CLI `why` command, and the `archyl-postship` and `archyl-changelog` skills. The deployment announcement describes commit SHA and environment ingestion. [AI discovery](https://www.archyl.com/docs/features/ai-discovery#incremental-discovery) · [Merge-triggered change requests](https://www.archyl.com/docs/features/github-actions#auto-cr) · [Release comparisons](https://www.archyl.com/features/releases) · [Deployment tracking](https://www.archyl.com/blog/release-management-track-deployments-across-architecture) · [CLI rationale lookup](https://www.archyl.com/docs/guides/cli#why) · [Coding agent skills](https://www.archyl.com/docs/guides/agent-skills)
