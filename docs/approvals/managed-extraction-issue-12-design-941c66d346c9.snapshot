# Issue #12 program design amendment · Configured onboarding

**Draft for approval.** This is a local amendment to the program design and acceptance checks for [#12](managed-extraction-tickets/02-publish-initial-map.md) in [draft PR #16](https://github.com/matejpalenik/narys/pull/16). Apply approved baseline `0ce4779a7d9c` and specification amendment `f0c99c884594` to reference candidate `537e1a13a829e66d18f712d7507da9bef9f4b99c`. Manual retry remains in #13. Merge processing and production cutover remain in #14. [Baseline](../approvals/managed-extraction-issue-12-baseline.md) · [Scope approval](../approvals/managed-extraction-issue-12-configured-onboarding.md) · [SPEC-031–035 and CONF-021–023](../../SPEC.md#7-configured-onboarding-scope-amendment)

Retain the complete pinned Files tree. Seal project membership before creating hosted work. Save one queued entry for every eligible project, then use 64 as the maximum number of running scopes per run. Each leased worker tick advances at most one scope. [ADR-0023](../adr/adr-0023-repository-index-and-semantic-extraction.md) · [Current planner](../../apps/narys/src/feature/architecture/infrastructure/analysis/extraction-bundle.ts) · [Current worker](../../apps/narys/src/feature/architecture/application/repository-analysis.ts)

## Files

Application paths in this table are relative to `apps/narys`.

| Path | Change |
|---|---|
| `src/feature/architecture/infrastructure/analysis/repository-analysis-policy.ts` and `src/feature/architecture/infrastructure/analysis/repository-ignore.ts` | Add the pinned policy reader and reuse the root `.narysignore` matcher. |
| `package.json` in `apps/narys` and the root `pnpm-lock.yaml` | Pin `smol-toml` 1.9.1 for TOML decoding. Use strict Zod validation for Narys keys and paths. [Parser API](https://www.npmjs.com/package/smol-toml) |
| `src/feature/architecture/infrastructure/analysis/scip-repository-index.ts` | Discover eligible project roots, resolve local compiler inputs, and seal the project manifest. |
| `src/feature/architecture/domain/repository-analysis.ts` | Give policy and directory outcomes stable coverage codes and scope IDs. |
| `src/feature/architecture/infrastructure/analysis/extraction-bundle.ts` | Read the sealed manifest, plan all eligible scopes, and check the hosted source allowlist during preparation and staging. |
| `src/feature/architecture/application/extraction-ports.ts` and `src/feature/architecture/infrastructure/analysis/extraction-verifier.ts` | Bind new local attempts to the project manifest. The verifier checks the same assignment against the run's sealed index before admission. |
| `src/feature/architecture/application/repository-analysis.ts` | Enforce the running-scope limit and resume via the saved scope list. Reuse the SQLite checkpoint and publication interfaces. |
| `src/feature/architecture/ui/analysis-coverage.tsx` and `src/feature/architecture/ui/repository-onboarding.tsx` | Map the policy and directory codes to readable reasons in the existing disclosure. Reuse its props, focus behavior, and states. |
| Root `docs/design/prototypes/canvas-storybook/src/ManagedFirstMap.stories.tsx`, `tests/browser/managed-repository.spec.ts` | Exercise both coverage and unavailable with the production components, then compare the running app. [Approved experience](../../EXPERIENCE.md#17-repository-onboarding) |
| `tests/integration/repository-inventory.test.ts`, `tests/integration/managed-extraction-protocol.test.ts`, `tests/unit/repository-extraction-recovery.test.ts`, `tests/integration/workspace-properties.test.ts` | Verify pinned policy, compiler membership, hosted boundaries, restart recovery, and existing properties. |
| Root `README.md` and the three affected property manifests under `docs/verification/` | Document verified scope behavior and synchronize the manifests against the tested candidate. |

## Types and signatures

Reuse `AnalysisRunReference`, `RepositoryProjectIndexer.index`, `ExtractionProtocol.plan`, `ExtractionStore.save`, and `ExtractionStore.publish`. The infrastructure-side policy reader returns a discriminated result for repository defaults, configured folders, or failed policy. `Configured` carries an array even when empty. `Failed` carries the policy filename and a reason code only. A successful result carries both inventory blob IDs, with explicit absence, and the ignore matcher. Use named values for policy outcomes and coverage reasons. [Existing analysis contracts](../../apps/narys/src/feature/architecture/application/repository-analysis.ts) · [Extraction ports](../../apps/narys/src/feature/architecture/application/extraction-ports.ts)

```ts
/** Supplies the pinned inventory and source reader for both policy files. */
interface ReadRepositoryAnalysisPolicy {
  readonly run: AnalysisRunReference;
  readonly inventory: ArtifactDigest;
  readonly entries: readonly TrackedRepositoryEntry[];
  readonly readFile: PinnedSourceCodeRepositorySource['readFile'];
  readonly signal: AbortSignal;
}

/** Names the possible outcomes of reading the pinned root policy. */
declare enum RepositoryAnalysisPolicyKind {
  Repository = 'repository',
  Configured = 'configured',
  Failed = 'failed',
}

/** Identifies the control blobs and the exclusion predicate for valid policy. */
interface ValidRepositoryAnalysisPolicy {
  readonly configurationBlob: string | null;
  readonly ignoreBlob: string | null;
  readonly ignores: (repositoryPath: string) => boolean;
}

/** Distinguishes default discovery, an explicit selection, and policy failure. */
type RepositoryAnalysisPolicyResult =
  | (ValidRepositoryAnalysisPolicy & { readonly kind: RepositoryAnalysisPolicyKind.Repository })
  | (ValidRepositoryAnalysisPolicy & {
      readonly kind: RepositoryAnalysisPolicyKind.Configured;
      readonly directories: readonly string[];
    })
  | {
      readonly kind: RepositoryAnalysisPolicyKind.Failed;
      readonly file: 'narys.toml' | '.narysignore';
      readonly reason: 'policy-unreadable' | 'configuration-invalid';
    };

/** Reads and validates the root policy blobs through the pinned source reader. */
declare class RepositoryAnalysisPolicy {
  /** Applies strict TOML validation and constructs the existing ignore predicate. */
  static read(input: ReadRepositoryAnalysisPolicy): Promise<RepositoryAnalysisPolicyResult>;
}

/** Identifies the immutable project assignment in a new local task attempt. */
interface PinnedProjectAssignment {
  readonly version: 3;
  readonly manifest: ArtifactDigest;
}
```

Version 3 of the local index manifest retains the run, inventory digest, ordered scope IDs, compiler artifacts, and import locators. Add the policy outcome and both control blob identities. For each eligible project, record its normalized compiler config identity and assigned source paths. Give terminal policy and folder outcomes separate IDs, such as `policy:narys.toml` and `no-supported-project:apps/website`. Seal a version 3 manifest even when the outcome contains only coverage and there is no SCIP artifact. This preserves the reason through the existing `IndexedRevision` handoff. New local attempts carry `PinnedProjectAssignment` instead of the legacy compiler assignment marker. The managed task, selection, and fragment wire schemas keep their current shape.

| Condition | Existing status and reason |
|---|---|
| Unreadable policy or invalid TOML | `Failed` with `policy-unreadable` or `configuration-invalid`, labeled by the control file. |
| Missing folder or configured path is a file | `Unexamined` with `configured-directory-unavailable`, labeled by the requested path. |
| Ignored folder or project | `Unexamined` with existing `excluded-by-narysignore`. |
| Unsupported project or no supported project detected in a folder | `Unsupported` with the existing reason for an unsupported language, or `Unexamined` with `no-supported-project` when no supported root was discovered. Deduplicate the folder summary when its specific reason already explains the outcome. |
| Zero eligible projects after valid policy | `Unexamined` with `no-eligible-projects` for the overall selection, plus any path-specific outcomes. |

Use the existing saved `ExtractionScope[]` as the work list and checkpoint. A queued scope has no active deadline. The transition to `Running` takes one slot and sets the existing deadline. A terminal outcome frees the slot. There is one scope identity per normalized project config within a run. Reuse `sessionId`, `turnId`, `submissionKey`, `staging`, and `retryAt` as the resume coordinates.

## Call stack

1. **Pin → inventory → read policy.** Keep the existing atomic inventory write and Files read path. Load both policy inputs through `PinnedSourceCodeRepositorySource.readFile` using the accepted run and inventory. Decode regular files as UTF-8. A present policy that cannot be read or decoded yields a readable failure. Invalid TOML, unknown keys, and invalid path syntax end selection before project indexing. Absent `projects` enables repository discovery. An explicit array selects exactly its normalized tracked directories. Record missing or file-valued entries and continue with valid entries. Apply `.narysignore` to both candidate directories and potential compiler inputs using the existing path and directory matching rules.
2. **Discover → stage compiler inputs → seal.** Enumerate candidate configs from the pinned inventory using segment-aware directory matching. The TypeScript detector classifies `extends` targets, project references, and solution configs. Use eligible source-bearing configs as independent projects. Resolve references outside the configured directories as compiler context only. For configured mode, use a probe in the existing isolated compiler child. Its compiler host enumerates permitted inventory names and records reads of needed config, package metadata, and source that are still absent from the fixture. The parent stages those files in bounded batches through the pinned reader and reruns the probe with the new bytes. Stop when a pass requests no new file. Track failed paths so a missing input cannot cause a loop. Run SCIP on the resulting fixture. Compilers only see allowed pinned inputs and the trusted toolchain. A missing, ignored, or unsafe input stays a coverage gap. Keep repository-mode discovery on its existing path. Store the complete outcome list and manifest digest in the existing fenced index write. **Files** continues to read the complete inventory.
3. **Lease → persist plan → advance one scope.** Build a deterministic list from the sealed manifest. Validate the full set of scope IDs and persist it before remote work. Every eligible project starts `Queued` and each coverage-only entry starts terminal. On subsequent ticks, select a due running scope or, if fewer than 64 are running, a due queued scope. Reuse the existing rotation of the saved list. When all slots are occupied, calculate the next wake-up from running scopes' retry times only. Backing-off scopes retain their slot and checkpoint. A newly queued scope can advance whenever another slot is free. Preserve the existing per-tick timeout, lease, per-scope deadline, and request budgets.
4. **Prepare → authorize → stage → check.** In configured mode, intersect compiler membership with the assigned project root and the policy-approved inventory. For nested project roots, assign files to the deepest eligible root. Preserve separate compiler membership when two configs share a root. Include the project's own config and package metadata through the same filter. Filter hosted source bytes and index and evidence locators by this assignment. Keep compiler-only links locally for index verification. Persist the prepared attempt before reserving a session. Recheck the sealed assignment when staging cached source and require current repository authorization before disclosure. Resume with the saved attempt metadata, submission key, and confirmed staging checkpoint. On a lost response, reconcile the original session and root turn through the adapter before retrying. Independent admission checks pinned evidence against the same manifest and approved task contract.
5. **Observe → commit → recover.** Save scope status, attempt checkpoint, and next due time in one fenced update. If the tick stops before this write, the next lease reads the last saved state. Planning and preparation can repeat safely before the first remote effect. Remote recovery retains the logical scope and recorded attempt identity. Stale fences cannot replace checkpoints or publish. Publish one generation only when the full saved list has an outcome for every scope and includes an admitted finding. If no finding is admitted, commit the coverage and unavailable outcome. Configuration failure and empty selection take this path with zero hosted work. Preserve the existing workspace pointer guard.

**Stored-run compatibility.** Published generations and their evidence stay readable at their recorded revisions. A pending version 2 run can continue through the existing default path when the pinned policy permits whole-repository discovery. Reconcile only the legacy `scope-limit` entries from its sealed manifest under the same lease and preserve existing checkpoints. If a legacy pending run requires configured scope, or its policy is invalid or unreadable, stop before any further use of its legacy attempts and report the pinned reason. A configured restart needs a fresh scoped index at that pin before any new hosted work. Confirm the local upgrade case before dispatch and preserve the original approved snapshots.

## Test plan

Add the following to the existing #12 acceptance checks. Use the real pinned source and SQLite paths with a local recorder at the hosted boundary. Capture the local stage paths, logical queue entries, submitted path sets, and admitted evidence independently. Retain the existing live onboarding, revocation, and evidence acceptance cases. [Existing acceptance and verification](managed-extraction-tickets/02-publish-initial-map.md#acceptance-criteria)

| Proposed test | Pass criterion | Acceptance mapping |
|---|---|---|
| `uses pinned folders and resolves local first-party links` | Discover `apps/narys` and `apps/website` using their respective compatible configs, with an independent project under `tools/standalone` and a shared config and source dependency outside `apps/`. Include a project reference from inside to outside. Change both policy files on the branch after setup. Initial work and same-pin recovery use the accepted policies. Inspect the two apps' compiler inputs and the exact cross-package reference and definition. Each app queues once, including with overlapping folders. The unrelated tool is absent from staging and hosted submissions. Shared inputs stay local. Files matches all tracked paths, modes, and blob IDs. | CONF-021 extends CONF-016 and its Files, first-party, and evidence check. CONF-011 checks exact outbound source. |
| `honors ignored projects and compiler dependencies` | An explicitly configured website is ignored and keeps its Files entries and coverage reason. Ignore a required shared dependency in a second case. Its bytes and locators stay out of hosted payloads, its bytes stay out of local staging, and the binding stays unresolved. The neighboring eligible app still queues. | CONF-022 extends CONF-016, CONF-017 and CONF-018. |
| `reports pinned policy failures and empty selections` | Cover absent config, valid config with omitted `projects`, invalid policy, mixed eligible and missing or unsupported folders, and zero eligible projects. Inspect the queue, readable coverage reason, Files, and unavailable state. Invalid policy and empty selection cause zero hosted jobs. Verify keyboard focus and the selected Files or Components view. | CONF-023 extends CONF-016 and CONF-017. |
| `drains all 66 eligible projects with a running limit of 64` | Seal 66 valid project assignments using a synthetic manifest at the worker boundary. Hold the first 64 scopes in progress, interrupt and reopen SQLite, and verify scopes 65 and 66 stay queued. Release slots and drain both. Interrupt after the initial plan write, after a staged checkpoint, and after the provider recorder accepts a root turn but before the worker saves its ID. Observe 66 unique logical scope IDs, one resumed root turn for the interrupted attempt, one terminal outcome per scope, and one publication after the last outcome. Check zero premature publications and no more than 64 running scopes at each checkpoint. | SPEC-032 and CONF-021 scheduling extension. Reuse CONF-011, CONF-017 and CONF-018 recovery and publication controls. |

| Property | Correspondence on the candidate and failing witness |
|---|---|
| [PROP-001](../verification/PROP-001-revision-bound-disclosure.md) | Preserve private Files and excerpt authorization. Reject a wrong-pin or foreign project assignment with an otherwise valid attempt and no source disclosure. Keep the existing live access revocation check required for acceptance. |
| [PROP-002](../verification/PROP-002-atomic-publication.md) | Abort the plan or scope checkpoint write and verify restart resumes from the previous complete state. With admitted findings and one queued scope remaining, publication stays pending. Re-run the existing aborted publication transaction and stale-fence witnesses. |
| [PROP-003](../verification/PROP-003-contiguous-map-advancement.md) | Retain the current merge model and its bounds. Exercise a stale initial worker against an already populated map pointer and show that its recovered scope list cannot advance or replace the pointer. |

## Least confident decisions

| Decision | Recommendation and evidence needed |
|---|---|
| Active scope limit | Retain 64 as the first per-run running cap. This limits active projects while keeping queued projects eligible. The 66-project recorder case must demonstrate progress after slot release and restart. It establishes local scheduling behavior. The existing hosted acceptance checks establish provider replay behavior. |
| Local compiler closure | Verify the bounded probe with the pinned SCIP toolchain on macOS, including inherited paths and a workspace reference outside `apps/`. A stalled local index pass keeps Files ready and retries at the same pin. Fragmented or resumable local indexing is outside this hosted scheduling amendment. |
| Legacy unfinished configured run | Check the local candidate for unfinished runs before dispatch. If one needs configured policy, verify that the implementation prevents further submission through the legacy assignment and can establish a fresh scoped index before resuming the run. |

**Approval requested.** Approve this design and its acceptance mapping together before #12 implementation resumes.
