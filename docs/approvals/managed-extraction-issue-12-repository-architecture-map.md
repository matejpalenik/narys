# Issue #12 repository architecture map specification approval

On December 3, 2026, the product owner replied “OK, I approve `df5783e5c175`” and requested a local program design draft. The approval covers SPEC-036 through SPEC-040 and the planned checks CONF-024 through CONF-026 for [#12](https://github.com/matejpalenik/narys/issues/12) in [draft PR #16](https://github.com/matejpalenik/narys/pull/16). [Approved specification](../../SPEC.md#8-repository-architecture-map-amendment)

The [reviewed snapshot](spec-repository-architecture-map-df5783e5c175.snapshot) contains the exact reviewed Section 8 bytes, including the draft status heading. Its SHA-256 is `df5783e5c1754af784c5e369424b650158cc6841e99f77b9161c0d0bb5e17db2`. The approval binds candidate `a80fdd173a345b29f1b25233e2504add2d971eb9`, [baseline `0ce4779a7d9c`](managed-extraction-issue-12-baseline.md), and [configured-onboarding ticket `c355c0addb88`](managed-extraction-issue-12-configured-onboarding.md#ticket-approval-and-implementation-authorization).

## Delivery impact

Apply the amendment to #12 onboarding. Retain the pinned Files and configured-onboarding obligations, with manual GitHub App revocation verification still open for the product owner. Manual retry belongs to #13. Merge processing and production cutover belong to #14.

## Program design approval

On December 3, 2026, the product owner replied “I approve - please update the ticket” after review of design `089176ac1bbc`. The [approved design snapshot](managed-extraction-issue-12-design-089176ac1bbc.snapshot) has SHA-256 `089176ac1bbc8e7dcbbb076573c6ebbef77342c9706911e0b075485b2fc7e978`. It binds the approved specification `df5783e5c175`, baseline `0ce4779a7d9c`, and reference candidate `a80fdd173a345b29f1b25233e2504add2d971eb9`. It retains a ceiling of 64 active projects, allows one active investigation per project, and applies the 15-minute deadline to each active investigation.

The approval covers the exact program design and the request to prepare the [#12 ticket amendment](../epics/managed-extraction-tickets/02-publish-initial-map.md). The amended ticket has its own approval before dispatch.

## Ticket approval and implementation authorization

On December 3, 2026, the product owner replied “OK, I approve `0247ecce5969`” and authorized publication of the plans to draft PR #16, synchronization of GitHub #12, and one local implementation run with an isolated database. The [approved ticket snapshot](managed-extraction-issue-12-ticket-0247ecce5969.snapshot) has SHA-256 `0247ecce59695618f2007109d4940be8f8dd75b739eaef70aa9ebc3f9b22e0db`. The prior acceptance cases remain in effect. AC-09 through AC-11 implement CONF-024 through CONF-026 under approved design `089176ac1bbc`.

Run the local recorder and Storybook-to-app checks before independent review. Hosted acceptance remains pending. The live GitHub App revocation check remains with the product owner.

## Repair program design approval

On December 3, 2026, the product owner replied “I approve repair design `f6933cff3fca`” and requested a local amendment to #12 for PR #16. The [approved design snapshot](managed-extraction-issue-12-design-f6933cff3fca.snapshot) preserves the exact reviewed bytes. Its SHA-256 is `f6933cff3fcacf130820b82f2effbfaab76e57ca1ef7a7229ba24aec8f1575dc`. [Readable design](../epics/managed-extraction-issue-12-repair-design-draft.md)

This approval binds local head `4f775b2151b693c53a67b2ebdb893acc25ddb760`, product source `93b870174e2b5b8aa7b5300f2255a33a33175f3d`, [baseline `0ce4779a7d9c`](managed-extraction-issue-12-baseline.md), [prior design `089176ac1bbc`](managed-extraction-issue-12-design-089176ac1bbc.snapshot), and [approved ticket `0247ecce5969`](managed-extraction-issue-12-ticket-0247ecce5969.snapshot). It covers the design within existing specification and acceptance. The ticket approval and supervised authorization are recorded below.

## Repair ticket approval and supervised authorization

On December 3, 2026, the product owner replied “I approve amended ticket `ded511c2dace` and authorize one additional supervised local repair for #12 on PR #16.” The [approved ticket snapshot](managed-extraction-issue-12-ticket-ded511c2dace.snapshot) has SHA-256 `ded511c2daceb829be443ddd4ec2afeb5bdeecafd7d860bdc763afaf7f6618ad`. It binds local head `4f775b2151b6`, baseline `0ce4779a7d9c`, and repair design `f6933cff3fca`.

The previous supervised attempt was consumed. Reserve the one newly authorized attempt for this local repair before editing. The outstanding allocation is zero after reservation. Use only an isolated SQLite database. Local commits, recorder checks, and property witnesses are authorized. Hosted onboarding, revocation, push, merge, and #13 remain deferred.

## Full-app live acceptance approval

On December 3, 2026, the product owner replied “I approve `fc4a25a30617` for #12 / PR #16, including the CONF-026 wording, four-workflow checklist, and config-only fixture recipe.” The [approved snapshot](managed-extraction-issue-12-conf-026-fc4a25a30617.snapshot) has SHA-256 `fc4a25a30617e3cd8737b53f5f9c9720d9354eaac8dde8eb9c0d238fe900dfc9`. The [canonical CONF-026](../../SPEC.md#conf-026--live-map-of-the-eligible-narys-app) records the approved wording. The snapshot also records the corresponding AC-11 wording for the next local #12 ticket update.

The product owner authorized local program design from `d97c1c0e46634dc8ca5f211747c62a37edd71da2` under this acceptance case. The design must reuse the approved source authorization, partial publication, and canvas behavior. The proposed source fixture has tree `2fd2931a8a343180802117bf32039d26e932fa3f`; the source commit SHA is recorded during separately authorized fixture preparation. The design and affected ticket require approval before dispatch. This approval leaves the repair allocation at zero. Fixture provisioning, hosted execution, and GitHub writes are deferred. The owner's separate manual revocation gate remains open.

## Full-app program design approval

On December 3, 2026, the product owner replied “I approve program design `93586e0dd485` for #12 / PR #16.” The [approved design snapshot](managed-extraction-issue-12-design-93586e0dd485.snapshot) has SHA-256 `93586e0dd485ff0d01ff890cc68f7454558ba70f40d4fd86e915c6d37cec77a6`. It binds candidate `d97c1c0e46634dc8ca5f211747c62a37edd71da2`, baseline `0ce4779a7d9c`, and approved CONF-026 amendment `fc4a25a30617`. [Readable program design](../epics/managed-extraction-issue-12-full-app-program-design-draft.md)

The product owner authorized a local draft amendment to existing issue #12. Ticket approval and implementation dispatch remain separate. The remaining supervised repair allocation is zero. Fixture provisioning, hosted execution, and GitHub writes are deferred. The owner's manual GitHub App revocation gate remains open.

## Full-app ticket approval and supervised authorization

On December 3, 2026, the product owner replied “I approve amended ticket `d7bfdae36f68` for #12 / PR #16. I authorize one additional supervised local implementation attempt for this amendment.” The [approved ticket snapshot](managed-extraction-issue-12-ticket-d7bfdae36f68.snapshot) has SHA-256 `d7bfdae36f683500ec27632eae13c8c01d7df5ba0493baab7cd108dcd9d6ab99`. It binds candidate `d97c1c0e46634dc8ca5f211747c62a37edd71da2`, baseline `0ce4779a7d9c`, CONF-026 amendment `fc4a25a30617`, and design `93586e0dd485`.

Reserve the one additional authorized attempt before editing source. The remaining allocation after reservation is zero. Use isolated SQLite and hold unfinished incompatible runs at the accepted revision. Local implementation, recorder and browser verification, and local commits are authorized. Fixture provisioning, hosted execution, revocation, push, merge, and #13 remain deferred.

## Repository-wide mapping program design approval

On December 3, 2026, the product owner replied “OK, I approve design `f47e2cea0385`” and requested a local planning-only amendment to existing issue #12 for draft PR #16. The [approved design snapshot](managed-extraction-issue-12-design-f47e2cea0385.snapshot) preserves the reviewed bytes. Its SHA-256 is `f47e2cea0385d9e3027673291d91acdd0357ba3aa7a38d379f182f6b3eddf60c`. [Readable program design](../epics/managed-extraction-issue-12-repository-mapping-redesign.md)

The approval binds reference head `0c4ec008b730e607aa58bcb43212d422bc569111`, [baseline `0ce4779a7d9c`](managed-extraction-issue-12-baseline.md), [CONF-026 amendment `fc4a25a30617`](managed-extraction-issue-12-conf-026-fc4a25a30617.snapshot), [prior design `93586e0dd485`](managed-extraction-issue-12-design-93586e0dd485.snapshot), and [prior ticket `d7bfdae36f68`](managed-extraction-issue-12-ticket-d7bfdae36f68.snapshot). It covers range-based assignments, verified selection reuse, claim-specific evidence disposition, and a durable work and attempt ledger within the approved source authorization and publication rules.

The [ticket amendment](../epics/managed-extraction-tickets/issue-12-repository-mapping-amendment-draft.md) is pending its own approval. The previous supervised allocation is exhausted. Publication and implementation require separate authorization. The live fixture, hosted acceptance, and the product owner's manual revocation gate remain open.

## Repository-wide mapping ticket approval and supervised attempt

On December 3, 2026, the product owner replied “I approve ticket `cd3450be4d5d` and authorize one supervised local attempt for #12 on PR #16.” The [approved ticket snapshot](managed-extraction-issue-12-ticket-cd3450be4d5d.snapshot) has SHA-256 `cd3450be4d5da3c0087fc3457954b18b311d319aae0cf1a8a8d414513851ffa3`. It binds feature head `0c4ec008b730e607aa58bcb43212d422bc569111`, baseline `0ce4779a7d9c`, approved CONF-026 amendment `fc4a25a30617`, and program design `f47e2cea0385`.

Reserve the single authorized supervised attempt before editing source. The unused allocation after reservation is zero. Use isolated SQLite. Local verification and commits are authorized. The product owner will run hosted testing manually. Hosted calls, fixture provisioning, revocation, GitHub writes and integration are outside this attempt.

## Supervised ledger and composition repair

On December 4, 2026, the product owner authorized one supervised local repair of #12 from `652ce9ef711f6e64aa93ae8518e9ad903d58d185`. The repair applies baseline `0ce4779a7d9c`, design `f47e2cea0385`, and ticket `cd3450be4d5d`. Complete the project and source-region ledger and bounded graph composition, correct the independent coverage and recovery findings, and rerun PROP-001 through PROP-003.

The attempt is reserved before source edits. The unused allocation is zero. Use isolated SQLite, preserve unfinished incompatible work and published graphs, and commit the candidate locally for independent review. Hosted runs and GitHub writes are deferred.

## Single-session experiment approval

On December 4, 2026, the product owner replied “approved” to the request to approve `121aaea3180d` for one local #12 implementation attempt. The [approved experiment snapshot](managed-extraction-issue-12-single-session-121aaea3180d.snapshot) has SHA-256 `121aaea3180da786a28d319cd589d859f832d192fddaa8fe8d3579347741b315`. It applies to PR #16 from `56c24d1fa0f256e3e12cb16d2977544f2a4b5584` under baseline `0ce4779a7d9c`, design `f47e2cea0385`, and ticket `cd3450be4d5d`.

Reserve the single supervised local attempt before source edits. The unused allocation is zero. The local baseline and adopted standards digests match. The standard database contains one unfinished run with a durable batched plan. Preserve it and run checks against isolated SQLite. The operator owns hosted testing.

## Single-session mapping and canvas repair design approval

On December 4, 2026, the product owner replied “OK, I approve `33c448628fe9`” and requested a local planning-only amendment to issue #12 for draft PR #16. The [approved repair design snapshot](managed-extraction-issue-12-design-33c448628fe9.snapshot) preserves the reviewed bytes. Its SHA-256 is `33c448628fe9c14d8996059770c30b847bd9ceee42a2563c1a59d6b7a9035e30`.

The approval binds `feat/managed-extraction-first-map` at `56c24d1fa0f256e3e12cb16d2977544f2a4b5584` plus the uncommitted single-session implementation, baseline `0ce4779a7d9c`, experiment `121aaea3180d`, prior design `f47e2cea0385`, ticket `cd3450be4d5d`, and CONF-026 amendment `fc4a25a30617`. The app and test source manifest at design review is `b051cf437b78b6b96a564a0adaabb0705a42c9489b7f064cfe613582a7599c05`.

The [local #12 ticket amendment](../epics/managed-extraction-tickets/issue-12-single-session-repair-amendment-draft.md) is pending exact body approval. The previous supervised allocation is exhausted. Implementation requires a new supervised authorization. Tracker publication, hosted verification, and integration have their own authorization. The owner-run GitHub App revocation gate remains open.

## Single-session repair ticket approval and supervised attempt

On December 4, 2026, the product owner approved ticket `14f13f3141cf` and authorized one supervised local repair of #12 for draft PR #16. The exact [ticket snapshot](managed-extraction-issue-12-ticket-14f13f3141cf.snapshot) has SHA-256 `14f13f3141cf18017eb17ad400509ad5bec98031bcbba1fba50fd3604e181398`. It binds decision `33c448628fe9` and the working tree and baseline recorded above.

Reserve the one authorized attempt before source edits. The unused allocation is zero. Use isolated SQLite. The approved app and test source manifest and adopted standards digest match, and the approved #11 integration is an ancestor. The default local database holds the completed diagnostic run. Preserve its receipts and use read-only replay. Local implementation, verification, and a local commit are authorized. Hosted runs, revocation, GitHub writes and integration remain deferred.

## Coverage continuation and canvas drill-down design approval

On December 4, 2026, the product owner replied “OK, I approve `fe5b4f5a769e`” and requested a local planning-only amendment to issue #12 for draft PR #16. The [approved design snapshot](managed-extraction-issue-12-design-fe5b4f5a769e.snapshot) preserves the reviewed bytes. Its SHA-256 is `fe5b4f5a769e853a30fc99340e0d8537c7082b4aeb57af038dd961427073f065`.

The approval binds `feat/managed-extraction-first-map` at `b4001f5a13cc486a67914ffd8833f75b2eb69ed8`, baseline `0ce4779a7d9c`, experiment `121aaea3180d`, CONF-026 amendment `fc4a25a30617`, prior design `33c448628fe9`, and ticket `14f13f3141cf`. It covers structured same-session continuation, verified nested structure, lazy endpoint routing in the shared canvas, and the exact AC-10 and AC-11 additions in the snapshot.

The [replacement ticket draft](../epics/managed-extraction-tickets/issue-12-coverage-and-drill-down-amendment-draft.md) awaits exact body approval. The existing parent #10, prerequisite #11 and live checks carry forward. The previous supervised allocation is exhausted. Implementation requires a new supervised authorization.

## Coverage continuation and canvas repair authorization

On December 4, 2026, the product owner approved ticket `246f7557c2e0` and authorized one supervised local attempt for #12 on draft PR #16. The exact [ticket snapshot](managed-extraction-issue-12-ticket-246f7557c2e0.snapshot) has SHA-256 `246f7557c2e079a10366297678cc422efa99bdfe5bbc679c4703a4ac33b7a223`. It binds `b4001f5a13cc486a67914ffd8833f75b2eb69ed8`, baseline `0ce4779a7d9c`, and design `fe5b4f5a769e`.

Reserved the single attempt before source edits at `2026-12-04T14:52:53+00:00`. The unused allocation is zero. Use isolated SQLite. Read-only preflight found no unfinished runs in the standard database. Preserve the existing run and its artifacts. The adopted standards digest matches the baseline and the reviewed #11 integration is an ancestor. The authorization covers local implementation, verification and a local commit. Hosted runs, revocation, GitHub writes and integration remain deferred.
