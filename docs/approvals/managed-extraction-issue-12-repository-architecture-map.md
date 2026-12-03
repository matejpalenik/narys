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
