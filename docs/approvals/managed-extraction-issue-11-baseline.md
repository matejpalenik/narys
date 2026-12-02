# Issue #11 implementation baseline

**Status.** Proposed for product-owner approval on December 2, 2026.

Approve this baseline for the isolated candidate for [issue #11](https://github.com/matejpalenik/narys/issues/11). The candidate starts from [revision `1600696`](https://github.com/matejpalenik/narys/commit/1600696f0afe8837ab025000ed78579625aed04d) and the approved onboarding prototype. The [ticket plan](managed-extraction-tickets.md) sets the single production cutover in the final slice.

| Area | Scope for #11 |
|---|---|
| Requirements and architecture | Apply repository-wide REQ-004 and ADR-0023 to authorized public and private GitHub repositories. Pin the branch head when setup is accepted. Save setup and its initial run atomically. [Requirements](../requirements/v1-automated-map.md#repository-scope-at-the-managed-extraction-cutover) · [ADR-0023](../adr/adr-0023-repository-index-and-semantic-extraction.md) |
| Behavior | Apply the onboarding portion of the proposed SPEC-001, SPEC-025, and SPEC-028 in [snapshot `7ec80f5c10a1`](spec-managed-extraction-7ec80f5c10a1.snapshot), along with existing SPEC-004, SPEC-017, and SPEC-024. Expose Files after the full tracked inventory is verified. Record SCIP coverage per project, including gaps for unsupported languages and missing build context. |
| Experience | Reuse the approved confirmation, indexing, and return-to-Files journey. Open Files at the pinned revision when inventory is ready. Carry progress updates without taking keyboard focus. [UX-011](../../EXPERIENCE.md#17-repository-onboarding) · [Reviewed Storybook](http://127.0.0.1:6006/?path=/story/narys-architecture-canvas-ontology-guided-extraction-narys--repository-onboarding) |
| Program and ticket | Reuse the [approved program design `b3e578e0b546`](managed-extraction-program-design-b3e578e0b546.snapshot) and [ticket snapshot `839b04723856`](managed-extraction-tickets-aa4c3d91a0a7/01-connect-and-index.md.snapshot). The slice ends at pinned inventory browsing and index coverage. First verified Components publication belongs to [#12](https://github.com/matejpalenik/narys/issues/12). |
| Verification | Apply the existing general and TypeScript standards at manifest `2e02e07dae2a17600eb8fa6c934b905d23a16e95429a6ae876b09f2a0e6f0e29`. Use REVIEW V0 through V3 and independent review. Exercise CONF-001, CONF-002, CONF-012, CONF-015, and the inventory portion of CONF-016 within the approved ticket boundary. Compare the rendered Storybook states with the running app. [Review policy](../../REVIEW.md) |

## Preflight evidence

- The #11 issue is open, is a child of #10, and has no GitHub blockers. The reviewed epic, program, ticket, and specification snapshots match their recorded digests. The adopted standards digest matches the checkout.
- The [SCIP rehearsal](../verification/managed-extraction-scip-rehearsal.md) passed for the pinned Narys and Zipline fixtures. Its missing-config control confirms that a successful SCIP exit can accompany a skipped project.
- The existing `starting-map`, `workspace-properties`, and `migrations` integration suites passed 18 tests on the candidate base.

The local [experience approval record](../../EXPERIENCE.md#17-repository-onboarding) has SHA-256 `895bedbd98c5cde4152ceda23a61ba507cf4eab972cc5612f1c805d0a2f1f82e`. The [SCIP rehearsal](../verification/managed-extraction-scip-rehearsal.md) has SHA-256 `cfad2a4d31626243a92428ce10b628ac2b83f4dd5083fe604dbbe68518be53fe`. These local files supplement the pinned base.

**Approval.** On December 2, 2026, the product owner replied “OK yes, I approve the #11 implementation baseline 411a4598d044.” The text above this entry, through its final line feed, is the approved baseline SHA-256 `411a4598d0444bf5e414affebe1fa09f7ea52397dfe4c79fae174c4eec7d6528`.
