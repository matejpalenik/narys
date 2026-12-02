# Issue #11 independent review

**Verdict.** Failed on December 2, 2026. Candidate `0c184a7ccc6541c1b6f013da1fc75bff865256e4` was reviewed against base `1600696f0afe8837ab025000ed78579625aed04d` and [approved amendment `aaa422be9977`](../approvals/managed-extraction-issue-11-first-party-acceptance.md). Two fresh reviewers independently inspected Files and SCIP. The candidate code was held at the committed revision for execution. The combined amendment digest was reproduced from its snapshot patch. The original implementation baseline and adopted standards still match their recorded digests.

## Findings

| Severity and contract | Evidence |
|---|---|
| P2 · Files labels are ambiguous for distinct tracked paths. SPEC-025, CONF-016. | In the built app, a local response fixture supplied sibling paths `a b.txt` and `a  b.txt`. Chromium reported two links named `a b.txt`, with the same visible text and different pinned URLs. Display conversion handles blank-only names and control characters. Ordinary whitespace in nonblank names collapses in the link. Add a regression for repeated and edge whitespace that checks labels and exact links. [Path display](../../apps/narys/src/feature/architecture/domain/git-tree-path.ts#L44) · [Link markup](../../apps/narys/src/feature/architecture/ui/code-map.tsx#L212) |
| P2 · SCIP gives deliberate TypeScript exclusions the wrong coverage reason. SPEC-028, CONF-016. | A checked synthetic project used `include: ["src/**/*.ts"]` and `exclude: ["scripts"]`. Adding the excluded `scripts/generate.ts` changed coverage to `unresolved` with `missing-build-context`, although the included files and compiler context were identical. The UI shows **Missing build context**. Distinguish files outside the compiler selection from compiler errors and verify both outcomes. [Scope calculation](../../apps/narys/src/feature/architecture/infrastructure/analysis/scip-repository-index.ts#L186) |

## Verification

| Check | Observed result |
|---|---|
| Pinned Files and #12 handoff | The committed worker indexed real local Git objects from Narys `f262cd0` and `03a86bc` with fixture access. All 892 and 841 paged entries matched the respective Git tree paths and kinds. Stored object IDs matched. A wrong pin was denied. The run-bound index and inventory could be read by digest. |
| First-party links | The Storybook import and JSX reference matched `WorkspaceProjectBar` in the app package. The Narys #5 worker call and both Zipline archive links also matched their pinned definitions by span and full SCIP symbol. The run used Node 22.19.0, SCIP TypeScript 0.4.0, TypeScript 5.9.3 and no installed target dependencies. Partial project artifacts retained their coverage gaps. [Fixture identities](../epics/managed-extraction-tickets/02-publish-initial-map.md#readiness-check) |
| V0 and V1 application checks | Lint, formatting, types, boundaries and Storybook build passed. Unit tests passed 16. Default integration passed 80 and skipped the opt-in SCIP case. The real opt-in SCIP, Git, and migration run passed all 9 tests. |
| V2 browser and Storybook | Chromium passed all 3 app cases with a Webpack production build. The Turbopack build encountered a local port-permission error. The app and shared Storybook passed keyboard confirmation and preserved search focus at completion in the light theme at 1280 × 720. Storybook had no horizontal overflow at 390 px. The app used a GitHub access fixture. The separate repeated-whitespace witness failed as described above. |
| V3 bounded properties | The existing three workspace property suites passed 33 cases. In disposable copies of `0c184a7`, removing the setup transaction or the inventory transaction separately caused the corresponding rollback assertion to fail. The committed tests passed with both transactions in place. The existing manifests describe earlier publication and disclosure boundaries. Exact-revision correspondence for the new Files and setup paths remains open. [Bounded #11 harness](../../apps/narys/tests/integration/repository-inventory.test.ts#L41) |

## Handoff

The risk route is `blocked` while the findings remain open. No PR workflow run was returned for the exact candidate by GitHub. Live private GitHub access remains pending. Keep #12 production implementation on hold until the repaired candidate passes independent review and #11 is integrated. Managed sessions and semantic publication belong to #12.
