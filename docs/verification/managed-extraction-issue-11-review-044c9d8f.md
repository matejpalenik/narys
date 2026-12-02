# Issue #11 repair review

**Verdict.** Both repairs passed independent local review on December 2, 2026. Full #11 verification is blocked by the remaining evidence listed below. The reviewed source manifest is `044c9d8f457a9b9737e2b254ca67e60e95ca3b91424e7b2f65bfabc7fd8636a6`, on repair base `0c184a7ccc6541c1b6f013da1fc75bff865256e4`. The original issue base is `1600696f0afe8837ab025000ed78579625aed04d`. The [approved amendment](../approvals/managed-extraction-issue-11-first-party-acceptance.md) reproduced digest `aaa422be9977b51220579097f5c81d825a9b7743b25171edf43ae66ad83bfc34`.

Two separate reviewers inspected Files and SCIP with a read-only review of the frozen repair. The first review exposed remaining cases in literal and copied search, solution configs, and compiler-selected files without symbols. The final review reproduced those cases against the updated manifest.

| Acceptance check | Observed result |
|---|---|
| Distinct tracked paths, SPEC-025 and CONF-016 | Space variants and byte-only names had distinct accessible labels and exact pinned URLs. The Storybook fixture and real SQLite filter agreed for eight queries, including literal and escaped double spaces and a copied 246-character label. Chromium exercised both search forms and the pinned long-name link on the app's normal route. |
| Correct project coverage, SPEC-028 and CONF-016 | An ordinary configuration and a solution configuration reported deliberately excluded source as unexamined. The referenced project remained checked and retained its index. A comment-only file selected by the compiler no longer created a missing-context outcome. A genuinely missing import stayed unresolved. |
| Migration and recovery | The real SQLite migration tests covered upgrades from migrations 0005 through 0008. Migration 0009 immediately queues affected completed coverage checks at their original commit, preserves the sealed file inventory, and clears stale coverage and index pointers. The reviewer verified that running and unrelated completed records kept their state. The migration snapshot matches the previous schema. |
| Approved pinned Files and first-party criteria | All 892 and 841 paged Git-tree entries matched their respective Narys pins `f262cd0` and `03a86bc`, including paths, modes, and stored object IDs. Wrong-pin requests were denied. Five reference and definition pairs matched by pinned source span and full SCIP symbol, including the Storybook-to-app workspace link and both links in the Zipline comparison at `a2ac5f2`. The isolated runner used Node 22.19.0, SCIP TypeScript 0.4.0, and TypeScript 5.9.3 without running repository scripts or installing target dependencies. Partial index artifacts retained visible gaps. |

## Verification profiles

| Profile | Result |
|---|---|
| V0 and V1 | Lint including TSDoc syntax, type checking, formatting, dependency boundaries, and Storybook build passed. Unit tests passed 16. Default integration passed 81 and skipped the opt-in SCIP case. With the pinned toolchain and network denied in the SCIP subprocess, all 10 focused SCIP, Git, and migration tests passed. |
| V2 | The standard Turbopack build encountered a local port-permission error. The production Webpack build passed all three Chromium tests with GitHub access fixtures, including keyboard confirmation, returning to the same pinned Files view, and stable focus as indexing completed. The rendered Storybook passed keyboard confirmation, focus restoration, exact pinned URLs, filename filtering, and coverage disclosure. The shared Files and coverage panels matched in light-theme Chromium screenshots at 1280 × 720, with repository and sign-in controls supplied by their respective fixtures. Storybook had no horizontal page overflow at 390 px. |
| V3 | The three existing bounded property suites passed 33 tests. The registered input digests matched their synchronization revision and differed at the repair base. Registered correspondence for the newer Files and setup/inventory paths remains open. The scoped #11 tests exercise wrong revisions, access, and atomic setup and inventory rollback. [Property records](PROP-001-revision-bound-disclosure.md) · [Atomic publication](PROP-002-atomic-publication.md) · [Map continuity](PROP-003-contiguous-map-advancement.md) |

## Handoff

No CI result exists for the exact local source manifest. Live authorized private-repository setup and current property correspondence remain pending. The #12 readiness replay passed its pinned inventory and first-party link checks. Keep #12 implementation on hold pending full #11 verification and integration.

Reproduce the source manifest from the repair workspace root.

```sh
git ls-files -m -o --exclude-standard -- apps/narys docs/design/prototypes/canvas-storybook |
  LC_ALL=C sort -u | xargs shasum -a 256 | shasum -a 256
```
