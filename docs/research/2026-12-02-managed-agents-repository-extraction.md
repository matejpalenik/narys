---
title: "Managed Codex extraction with deterministic repository discovery"
date: 2026-12-02
scope: technology
status: complete
---

# Managed Codex extraction with deterministic repository discovery

## 1. Summary

Benchmark the OpenAI Agents API as an explicitly selected extraction runtime for public repository slices. Run deterministic discovery in Narys. Give the managed Codex harness a pinned investigation, a versioned extraction skill and a structured output contract. Narys owns source access, coverage, identity reconciliation, claim verification and publication. Keep the existing TanStack AI route as the benchmark baseline and the existing option for local-only inference. The installed TanStack OpenAI adapter sends Responses API requests. Use the official OpenAI SDK or documented HTTP API for managed sessions. [S01](#s01) · [S04](#s04) · [S05](#s05)

Use the existing GitHub App webhook and branch reconciliation to discover merged work. CI can later provide an index or test artifact for a verified commit when build context matters. Managed session notifications serve a separate purpose. They wake Narys to recover or inspect extraction results. [S03](#s03) · [S05](#s05) · [S10](#s10) · [S11](#s11)

The managed service is in public beta. OpenAI documents US-only residency and ineligibility for Zero Data Retention, including with a self-hosted execution sandbox. Narys should test the managed route on public or approved synthetic source first. A private-repository rollout requires an explicit data-handling decision. A million-line onboarding run remains an evaluation target. [S01](#s01) · [S12](#s12)

## 2. Research question and scope

Can Narys use OpenAI's managed Codex harness to extract ontology-guided claims from real repositories, keep those claims anchored to pinned code, and update the graph economically after merges? The research compares discovery and extraction boundaries, the installed TanStack AI route, and GitHub webhook and CI integration. It uses the checkout at `963ee39400a3f0a696198c4c1e3895ad53d51c49`, existing source replays and official service documentation. It proposes a real public demo and a separate scale test. [S04](#s04) · [S05](#s05) · [S06](#s06)

Narys V1 analyzes a configured repository area, which can include relevant relationships outside the starting path. Whole-repository semantic coverage and new kinds of merge behavior are potential scope changes. The accepted public-workspace requirement already gives the demo a publication path. Source-backed changes, visible gaps, local destination isolation and revision continuity remain applicable. [S05](#s05)

## 3. Standards and authoritative guidance

| Source | Version and status | Applicability |
|---|---|---|
| Narys SPEC-001, SPEC-005, SPEC-007–009, SPEC-012, SPEC-014–016 and SPEC-020–023 | Approved project baseline | Govern source disclosure, merge identity, claim support, retry, and continuity. ADR-0021 specifies direct model inference through TanStack AI. ADR-0020 specifies repeatable source checks. [S05](#s05) |
| Git object and diff interfaces | Official Git reference | Use immutable commit trees and blob IDs for inventory and compare verified before and after commits. Keep merge attribution in the existing Narys reconciliation path. [S07](#s07) |
| SCIP | Open source indexing protocol and candidate interoperability format | Symbol occurrences and relationships support navigation across files. The indexer and its build context determine what it can resolve. [S08](#s08) |
| W3C SHACL | W3C Recommendation, 20 July 2017 | Validate the RDF graph against shapes. Application checks still establish claim meaning against source. [S09](#s09) |
| OpenAI and GitHub endpoint contracts | Vendor specifications, accessed 2 December 2026 | Establish service lifecycle, evidence transfer, notifications and CI event semantics. These contracts give no repository extraction quality target. [S01](#s01) · [S02](#s02) · [S03](#s03) · [S10](#s10) · [S11](#s11) |

## 4. Findings

### The existing baseline covers bounded source and evidence

The current starting-map worker reads a pinned set of files, asks for a candidate and checks the result before publication. The merge worker has a separate candidate port for attributed rationale and narrow source assertions. The merge prompt encoder caps changed excerpts at eight. The GitHub reader has an 80-file cap. One adapter implements both candidate ports. An ontology-guided extraction result can use the current ports for comparable cases, but richer relationships need an explicit output contract and a checker that can establish them. Simply routing the existing prompt to another endpoint leaves both the discovery limits and the supported claim types in place. [S04](#s04) · [S05](#s05)

The installed `@tanstack/ai` `1.8.0` and `@tanstack/ai-openai` `1.2.0` integration implements the direct call. An offline injected-fetch probe observed one `POST /v1/responses` with `store: false` and a JSON Schema output setting. Upstream TanStack documents direct model adapters and an application-owned agent loop. The documented and inspected surface contains no managed Agents API session adapter. A custom TanStack adapter could delegate to the official client, but Narys would still need to model the remote session, turns and recovery. Use the official SDK behind an application-owned boundary for the experiment. Keep TanStack AI for direct inference and comparisons. [S01](#s01) · [S04](#s04)

### Discovery should bound agent work and preserve cross-file meaning

The Next.js #81088 replay found 1,487 supported files per pin in the selected package. The narrower read missed four decisive files. Five manually selected files yielded 45 structural changes and zero behavior findings. This shows two independently measurable problems. The reader must find relevant code, and the checker must establish what that code does. [S06](#s06)

1. **Inventory the pinned scope.** Enumerate tracked paths, modes, blob IDs and project boundaries at each commit. Git tree traversal gives a deterministic inventory. If using the GitHub recursive tree API, handle its `truncated` signal by walking subtrees or using a local Git object store. Report exclusions and missing build context separately from analyzed files. [S07](#s07)
2. **Index project and language semantics.** Start with a TypeScript compiler or SCIP index for the Narys slice. Use SCIP Python for the Flask comparison when the interpreter, dependencies and import settings can be reproduced. Detect framework configuration and entry points from pinned files, then use versioned rules for boundaries such as Next.js route handlers and client modules. Record unresolved imports and registrations. A reference, type-only import, or syntactic call supplies a lead. The applicable binding and condition establish a runtime claim. Check indexer compatibility with the deployed Node toolchain. [S08](#s08) · [S13](#s13)
3. **Plan investigations with a specific question.** On onboarding, seed all in-scope capabilities, entry points and boundaries from the inventory. Schedule coherent slices so each can follow definitions, callers, configuration, unchanged consumers and related modules when needed. Track which entry points and relationships have been analyzed. On a merge, seed changed declarations and use reverse dependencies to find affected consumers. Give each task explicit file, byte, tool, time and model budgets. A budget stop leaves a visible gap at the affected relationship. [S06](#s06) · [S08](#s08)
4. **Give the harness a bounded evidence bundle.** Start with relevant whole declarations and the index neighborhood. Use a fixed public slice staged with its trusted skill and a request that names the question and exact revisions. Use observed framework and dependency signals to select approved ontology modules and their checksums. Let the agent request another approved module through the planner when the slice needs it. For larger tasks, expose a scoped read interface that checks the repository and pin for every request. Keep GitHub installation credentials and publication authority in Narys. Treat repository contents, including repository-authored agent instructions, as source data. Start with a hosted sandbox with network access disabled, no remote tools and no execution of repository code. [S02](#s02) · [S09](#s09) · [S12](#s12)
5. **Verify and compose.** Return typed proposals with relation kind, source and target identities, conditions, and evidence references. A reference identifies a repository, commit, file, blob and range with a known position encoding. Record unresolved endpoints and why they are unresolved. Verify the cited bytes independently, then check claim-specific semantics such as registration, guard, binding and SQL write target. Validate the graph separately. Resolve both sides of Before and After before describing a change. Reuse an existing symbol identity across pins only when the supporting identity check succeeds. [S05](#s05) · [S06](#s06) · [S08](#s08) · [S09](#s09)

Use immutable parse results keyed by blob and tool version. Include project configuration, dependency resolution, stubs and generated inputs in the index fingerprint where they matter. Record the sources and lookup results that each checked claim used, including relevant failed lookups. Invalidate affected claims and their dependents after edits, removals, renames or applicable configuration changes. Reattach evidence for the new pin. When affected scope cannot be bounded safely, rebuild the affected project and flag any unresolved coverage. Check warm output against a clean rebuild on sampled merges and a deliberately broad configuration change. This is a recommended design derived from existing index and incremental-build practices. No performance number is established for Narys. [S06](#s06) · [S08](#s08) · [S14](#s14)

### Managed turns and Narys work have distinct lifecycles

OpenAI's managed API runs the Codex loop and stores session state. The API documents hosted skills, file staging, structured final output and turn-scoped artifacts. Use a versioned hosted skill or staged capability directory with an explicit skill selection. Use a small JSON Schema response for the first spike. The documented session input and output schema share a 4 MiB limit, while staged files and artifacts have separate limits. Measure artifact retrieval separately if bigger results need it. Keep the extraction skill's instructions and ontology validation versioned independently from source under analysis. [S01](#s01) · [S02](#s02) · [S03](#s03)

For the first experiment, use one root turn for each bounded task. For production, checkpoint the Narys analysis identity, allowed source pins, input digest, versioned extraction inputs, remote session and intended turn. Recover saved items if the stream disconnects. Check the actual turn outcome, tool failures and output identity before reading the proposal. An idle notification means the session can take input. The worker must confirm the intended turn's outcome and validate its result before any publication. Use documented idempotency keys for retried input submissions and test an ambiguous session create separately. [S03](#s03)

The current worker applies a 110-second budget to the full attempt and its SQLite lease adds a 10-second margin. A managed run that outlives that attempt needs a persisted submit and resume boundary. Release the short local claim while waiting on remote work and reacquire a current claim for validation and publication. Preserve the existing version, revision and lease guards. Reconcile sessions with missing notifications, reject stale results, and account for requests whose result is unknown after a timeout. Test cancellation, duplicate wake-ups and restart before enabling automatic publication. Apply session and artifact cleanup separately from cancellation. OpenAI documents that deleting a session leaves provider compute running. [S03](#s03) · [S04](#s04) · [S05](#s05)

### GitHub integration and CI serve different needs

| Input | Recommended role | Why |
|---|---|---|
| GitHub App webhooks | Primary wake-up for qualifying tracked-branch work | The existing route validates the event, persists a receipt and returns 202. The worker reads branch history, establishes the integration revision pair and recovers missed events with periodic reconciliation. Dedupe deliveries and ensure retries converge on the same publication. [S05](#s05) · [S10](#s10) |
| CI/CD | Optional index, test or deployment evidence | CI can use repository-specific build context to generate a commit-bound index or test artifact. Verify repository and exact analyzed SHA, trusted producer and content digest. Use deployment events for deployment evidence under SPEC-011. If consuming `workflow_run`, derive the analyzed commit from verified run data and treat artifacts as untrusted input. [S05](#s05) · [S08](#s08) · [S11](#s11) |
| OpenAI session webhooks | Optional result wake-up after the initial spike | Verify the signature, dedupe and store delivery identity, then inspect the known remote session and turn. Maintain a polling or reconciliation path. A remote notification carries no GitHub merge or publication authority. [S03](#s03) |

Use the existing GitHub event path for the demo. Poll the managed session from the experiment and add a completion webhook if measured load or freshness warrants it. A CI-only trigger would require repository workflow adoption. It also ties map freshness to the success, timing and permissions of workflows that can run independently of a merge. [S05](#s05) · [S10](#s10) · [S11](#s11)

## 5. Alternatives and trade-offs

| Approach | What it buys | What to resolve |
|---|---|---|
| TanStack AI with deterministic discovery | Preserves explicit provider and local routing. Isolates the value of better evidence discovery. | Additional iterative retrieval and context management would remain Narys responsibilities. [S04](#s04) |
| Managed Agents API with the same discovery | Buys the hosted Codex loop, skill loading and recoverable session outputs. Use it as the first managed runtime to benchmark. | Beta/API access, retention, sandbox provisioning, result recovery, session duration and measured cost. An operator must explicitly select an eligible destination. [S01](#s01) · [S03](#s03) · [S12](#s12) |
| Application-owned Agents SDK or custom agent loop | Provides direct control over orchestration and state. Could suit an operator requirement that the managed route cannot meet. | Own the loop, tooling, retries and recovery. Consider it when a measured or approved requirement warrants that work. [S01](#s01) · [S05](#s05) |

## 6. Conclusions and recommendations

Run three arms on the same pinned questions. **A** is the shipped TanStack route and reader. **B** gives direct inference the deterministic evidence planner. **C** gives the managed harness the same index, permitted source scope and initial evidence. Keep adjudicated expected claims, checker rules and budgets fixed. If the two runtimes cannot use the same model or retrieval interaction, report the difference as part of the treatment. Compare each claim and evidence location to an engineer-reviewed answer set. Record admission to the output schema, decisive-span retrieval recall, supported claim precision and recall, false support, and justified abstention. Score outcomes with unsupported bindings and unchanged consumers separately. [S04](#s04) · [S06](#s06)

Measure cold inventory and indexing separately from warm analysis. Record files indexed, evidence read, cache hits, invalidation scope, cold and warm latency distributions, input/output tokens, tool and sandbox charges, and repeated or cancelled work. Capture exact session/turn IDs, artifact digests and usage when available. Model, tool and sandbox usage can all affect cost. Compare warm results with a clean rebuild. Use Narys #5 and Flask #4692 as known cases, Next.js #81088 as the first cross-boundary stress case, and an independently chosen pinned million-line repository before making claims at that size. [S03](#s03) · [S06](#s06)

**Demo scope.** Narys is public at the time of research. Use a real pinned Narys area for onboarding and Narys #5 for the recorded comparison. The user can open the worker component and see how an `idle` result reaches merge analysis after the PR, then open the guard and result-producing source. Freeze the demo pins and precompute the actual extraction if needed. Label it as precomputed. Before recording, reproduce it from a blank workspace or clean extraction state with a run record. Keep the million-line benchmark separate from the demo. [S05](#s05) · [S06](#s06) · [S15](#s15)

If the recorded story needs the endpoint-to-table trail from the Zipline mockup, use real Zipline PR #1128 as the alternate demo. Its sign-in path calls the session helper on both pins. In the selected non-overwrite path, the write changes from Prisma's nested session creation to an explicit Drizzle insert into `UserSession`. The branch that overwrites sessions uses a separate transaction. Show the real implementation change on the existing handoff and table nodes. The evidence supports a change to the write path and supplies no additional sign-in guard on the selected path. [S16](#s16)

**Decision supported.** Use `$design-architecture` to decide whether to add a public-only, operator-selected managed extraction route alongside direct inference. Carry forward the approved evidence, disclosure, and publication rules. Address ADR-0021's single direct-provider mechanism with a scoped proposed ADR and define the durable session boundary. Decide before implementation whether whole-repository semantic coverage becomes a new approved success criterion. [S05](#s05)

## 7. Limitations and open questions

| Limitation | How to resolve it |
|---|---|
| Managed API access, skill activation and a recovered structured result are documented. This research ran no live managed session. | Run an authorized public fixture through sandbox creation, skill activation, result retrieval and a dropped-stream recovery. Record usage and errors. [S01](#s01) · [S02](#s02) · [S03](#s03) |
| Private source has different data-handling requirements. The existing direct adapter's `store: false` setting and managed session retention are distinct mechanisms. | Approve a destination, retention, cleanup and disclosure policy before enabling private repositories. Exercise local-only failure with hosted credentials present. [S04](#s04) · [S05](#s05) · [S12](#s12) |
| The available replays provide narrow source evidence. No cold or warm million-line benchmark has run. | Benchmark a pinned held-out monorepo with failed dependency resolution, high-fanout changes, file deletion and external configuration. Track supported scope and unresolved gaps. [S06](#s06) · [S08](#s08) |
| Existing source checkers cover selected calls, declarations and bindings. An ontology module and a valid RDF shape leave claim verification to the source checks. | Choose the demo claims, assign expected proofs and include cases with deceitful labels, missing targets and unsupported paths. Keep a proposed relation visibly unconfirmed when the checker cannot establish it. [S05](#s05) · [S09](#s09) |

## 8. Sources

External documentation was inspected on 2 December 2026. Project code and accepted records refer to the checkout identified in Section 2. Upstream contracts describe supported interfaces. Findings from source inspection and the offline TanStack probe have their own scope.

### S01

OpenAI, *Agents API*, *Agents*, *Quickstart* and 10 September 2026 public beta announcement. The overview and quickstart distinguish managed sessions from the application-owned Agents SDK and Responses API and document the official session client. The quickstart identifies required project permissions and the beta header. [Agents API](https://developers.openai.com/api/docs/guides/agents-api/overview) · [Runtime comparison](https://developers.openai.com/api/docs/guides/agents) · [Quickstart](https://developers.openai.com/api/docs/guides/agents-api/quickstart) · [Public beta announcement](https://developers.openai.com/api/docs/changelog?mw_entry=2026-09-10-f35b72a1a7114c5e)

### S02

OpenAI, *OpenAI-hosted sandboxes*, *Skills*, *Files and artifacts*, and *Create session*, current beta reference. Hosted configuration documents skill inputs and capability directories, sandbox network policy and file staging. The create reference documents versioned hosted skill references and `agent.text.format`. Artifact retrieval is scoped to an identified turn. [Hosted skill configuration](https://developers.openai.com/api/docs/guides/agents-api/environments/openai-hosted#add-skills-and-plugins) · [Network settings](https://developers.openai.com/api/docs/guides/agents-api/environments/openai-hosted#control-network-access) · [Skills loading](https://developers.openai.com/api/docs/guides/tools-skills#agents-api) · [File and artifact limits](https://developers.openai.com/api/docs/guides/agents-api/environments/files#file-limits) · [Session creation reference](https://developers.openai.com/api/reference/resources/beta/subresources/agents/subresources/sessions/methods/create)

### S03

OpenAI, *Run and continue sessions*, *Session webhooks*, *Webhooks*, and *Observability*, current beta and production webhook documentation. Sources cover durability, event-input idempotency, item recovery, session versus turn outcomes, duplicate delivery, and model, tool and sandbox usage. [Session lifecycle](https://developers.openai.com/api/docs/guides/agents-api/sessions) · [Session and turn outcomes](https://developers.openai.com/api/docs/guides/agents-api/sessions/webhooks#session-and-turn-outcomes) · [Webhook delivery and signature](https://developers.openai.com/api/docs/guides/webhooks) · [Session usage](https://developers.openai.com/api/docs/guides/agents-api/observability#model-usage-and-cost)

### S04

Narys and TanStack AI, installed direct inference and worker code at the checked revision. Inspect the package versions, `TanStackAiAdapter`, `CandidateModel`, `IntegrationCandidateModel`, `IntegrationModelInput` and SQLite lease constants. The offline probe used the installed adapter and an injected fetch that returned HTTP 503 after recording method, path and output settings. It established the request target and shape without calling a live provider. TanStack upstream documentation corroborates the adapter and application loop. [Package versions](../../apps/narys/package.json) · [Inference adapter](../../apps/narys/src/feature/architecture/infrastructure/inference/tanstack-ai-adapter.ts) · [Starting-map worker](../../apps/narys/src/feature/architecture/application/analysis-worker.ts) · [Merge candidate contract](../../apps/narys/src/feature/architecture/application/integration-candidate-contract.ts) · [Merge worker](../../apps/narys/src/feature/architecture/application/merge-analysis-worker.ts) · [Reader limits](../../apps/narys/src/feature/architecture/infrastructure/github/github-api.ts) · [Lease store](../../apps/narys/src/feature/architecture/infrastructure/stores/job-store-sqlite.ts) · [TanStack OpenAI adapter](https://tanstack.com/ai/latest/docs/adapters/openai) · [TanStack agentic cycle](https://tanstack.com/ai/latest/docs/chat/agentic-cycle)

### S05

Narys accepted architecture and specification at the checked revision. Scope, evidence rules, GitHub attribution, direct inference, delivery acceptance, and the public demo are established independently of the proposed runtime. The webhook and merge store implement receipt and scan behavior. [SPEC](../../SPEC.md#3-observable-behavior) · [ADR-0021](../adr/adr-0021-direct-model-inference.md) · [ADR-0020](../adr/adr-0020-first-slice-source-checks.md) · [ADR-0005](../adr/adr-0005-merge-detection.md) · [ADR-0009](../adr/adr-0009-merged-revision-attribution.md) · [Public demo requirement](../requirements/v1-public-narys-demo.md) · [Webhook route](../../apps/narys/src/app/api/github/webhook/route.ts) · [Merge store](../../apps/narys/src/feature/architecture/infrastructure/stores/merge-store-sqlite.ts)

### S06

Narys, previous semantic map and merge feasibility reports, 29 November 2026. They record the pinned Narys, Flask and Next.js source replays, scope limitations, and the evidence-first discovery proposal. The measurements came from bounded source replays. [Generating semantic maps](2026-11-29-generating-source-backed-semantic-maps.md) · [Pinned merge feasibility](2026-11-29-pinned-merge-view-feasibility.md) · [Flask expected correspondence](2026-11-27-flask-merge-reference-case.md#source-correspondence-check)

### S07

Git project and GitHub, Git tree and object comparison interfaces. The Git references document tree traversal and raw path/object changes. GitHub documents maximum recursive trees of 100,000 entries or 7 MB and exposes `truncated`. [Git ls-tree](https://git-scm.com/docs/git-ls-tree) · [Git diff-tree](https://git-scm.com/docs/git-diff-tree) · [GitHub Get a tree](https://docs.github.com/en/rest/git/trees#get-a-tree)

### S08

SCIP maintainers, upstream schema and TypeScript/Python indexers. The schema defines occurrences, symbol identities, relationships and encoding for positions. Indexer docs describe required environments. Sourcegraph documents generation in CI as an operational precedent. The TypeScript compiler API supplies an alternative for one scoped TypeScript project. [SCIP schema](https://github.com/scip-code/scip/blob/main/scip.proto) · [TypeScript indexer](https://github.com/sourcegraph/scip-typescript#quick-start) · [Python indexer](https://github.com/sourcegraph/scip-python#pre-requisites) · [SCIP in CI](https://sourcegraph.com/docs/code-navigation/index-in-ci) · [TypeScript checker API](https://github.com/microsoft/TypeScript/wiki/Using-the-Compiler-API#type-checker-apis)

### S09

W3C, *Shapes Constraint Language (SHACL)*, Recommendation of 20 July 2017, abstract and conformance model. Narys's backend–SQL bridge uses scoped SHACL and source evidence checks. [SHACL](https://www.w3.org/TR/2017/REC-shacl-20170720/) · [Backend–SQL bridge](../ontology/backend_sql_bridge/development.md)

### S10

GitHub, *Best practices for using webhooks*, *Handling failed webhook deliveries* and *Webhook events and payloads*. These document signature handling, a 10-second acknowledgement window, the stable delivery header for redelivery, failed-delivery recovery and push payload semantics. [Webhook best practices](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks) · [Failed deliveries](https://docs.github.com/en/webhooks/using-webhooks/handling-failed-webhook-deliveries) · [Push payload](https://docs.github.com/en/webhooks/webhook-events-and-payloads#push)

### S11

GitHub, *Events that trigger workflows*, *Secure use reference* and *OpenID Connect reference*. `workflow_run` has its own default-branch context and privilege considerations. OIDC can establish producer identity. The index still needs commit binding and content validation. [Workflow run events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run) · [Workflow security](https://docs.github.com/en/actions/reference/security/secure-use) · [OIDC claims](https://docs.github.com/en/actions/reference/security/oidc)

### S12

OpenAI, *Agents API data controls*, *Data controls in the OpenAI platform*, and *Sandbox security*. They describe retention, US-only residence, ZDR ineligibility and the files, credentials and network access available to executing code. The endpoint table identifies Agents API application state retention until deletion. [Agents API data controls](https://developers.openai.com/api/docs/guides/agents-api/overview#data-controls) · [Endpoint retention table](https://developers.openai.com/api/docs/guides/your-data#storage-requirements-and-retention-controls-per-endpoint) · [Sandbox security](https://developers.openai.com/api/docs/guides/agents-api/environments/security)

### S13

Vercel and TypeScript, *Route Handlers*, *use client*, and *Modules reference*. They define framework route conventions, client-module entry points and type-only import semantics. Apply the rules for the pinned project version and entry-point context. [Route Handler conventions](https://nextjs.org/docs/app/api-reference/file-conventions/route) · [Client boundary directive](https://nextjs.org/docs/app/api-reference/directives/use-client) · [TypeScript modules reference](https://www.typescriptlang.org/docs/handbook/modules/reference.html)

### S14

Bazel, *Skyframe*, incrementality section. It illustrates dependency tracking and incremental pruning. The report uses it as a reference design for invalidation. [Skyframe incrementality](https://bazel.build/reference/skyframe#incrementality)

### S15

GitHub repository metadata reports `matejpalenik/narys` as public on the research date. PR #5 and its landed pair are already recorded and independently inspected in the Narys replay. The actual change is the demo subject. [Narys repository](https://github.com/matejpalenik/narys) · [Narys #5 source replay](2026-11-29-pinned-merge-view-feasibility.md#what-the-current-pipeline-can-already-establish)

### S16

diced/zipline, *refactor: prisma to drizzle-orm*, merged PR #1128 on 27 August 2026. The compared revisions are `97f90c20d76ba108f1d9591b6ea392eb7cf54dfd` and `a2ac5f2ddcf9c6110f999a3a3e9ed29418ccc480`. The scoped source review covers the login call, the selected write and the two table declarations. [PR](https://github.com/diced/zipline/pull/1128) · [Pinned comparison](https://github.com/diced/zipline/compare/97f90c20d76ba108f1d9591b6ea392eb7cf54dfd...a2ac5f2ddcf9c6110f999a3a3e9ed29418ccc480) · [Login before](https://github.com/diced/zipline/blob/97f90c20d76ba108f1d9591b6ea392eb7cf54dfd/src/server/routes/api/auth/login.ts#L90-L95) · [Login after](https://github.com/diced/zipline/blob/a2ac5f2ddcf9c6110f999a3a3e9ed29418ccc480/src/server/routes/api/auth/login.ts#L84-L89) · [Prisma write](https://github.com/diced/zipline/blob/97f90c20d76ba108f1d9591b6ea392eb7cf54dfd/src/server/session.ts#L82-L119) · [Drizzle write](https://github.com/diced/zipline/blob/a2ac5f2ddcf9c6110f999a3a3e9ed29418ccc480/src/server/session.ts#L82-L104) · [Prisma table model](https://github.com/diced/zipline/blob/97f90c20d76ba108f1d9591b6ea392eb7cf54dfd/prisma/schema.prisma#L196-L206) · [Drizzle table declaration](https://github.com/diced/zipline/blob/a2ac5f2ddcf9c6110f999a3a3e9ed29418ccc480/src/lib/db/schema.ts#L301-L319)
