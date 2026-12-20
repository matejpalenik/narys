# Compact SIR experiments

**Decision on 20 December 2026 — NO-GO for primary promotion.** The shadow worker now builds compact bases from Git source and publishes to a separate catalog. It still runs full canonical admission and a separate compatibility reduction. Production code does not import these experiments. They have no release authority.

- [Generate and publish compact structural bases from source](source-worker/README.md)
- [Publish independent worker results with primary SIR writes disabled](standalone-worker/README.md)
- [Rehearse reads without primary semantic payloads and check activation](payload-free/README.md)
- [Qualify native worker publication and historical reads](native-worker/README.md)
- [Compare the app and worker against both stores](integration/README.md)
- [Measure batched PostgreSQL reads over delayed connections](network/README.md) and [review the remaining promotion decisions](network/READINESS.md)
- [Page high-volume direct callers and compare every cited excerpt](callers/README.md)
- [Qualify independent PostgreSQL publication, projections and browser reads](independent/README.md)
- [Compare full and compact replay across public Git histories](cross-repository/README.md)
- [Reduce independent replay costs](replay-cost/README.md) and [assess production readiness](replay-cost/READINESS.md)
- [Qualify incremental declaration checks on the original compact pages](declaration-validation/README.md)
- [Separate declaration and body storage and verify affected declarations](declarations/README.md)
- [Verify changed graph partitions in an isolated session](graph-delta/README.md)
- [Separate private verification from draft.4 export](export-split/README.md)
- [Incremental provenance and schema verification](receipts/README.md)
- [Incremental native admission checks on a closed archive](admission/README.md)
- [Assembling changed compact files without a full draft](assembly/README.md)
- [Dependency-aware analysis and validation on changes](dependencies/README.md)
- [Reusing validated content before unchanged-input analysis](reuse/README.md)
- [Revision-independent lookup indexes and versioned references](references/README.md)
- [Published PostgreSQL positions and scoped application reads](publication/README.md)
- [Lookup trade-offs for retained public references](locators/README.md)
- [Follow-up trial with canonical snapshot IDs and lookup directories](replica/README.md)
- [Decision and qualifications](qualification/REPORT.md)
- [Design, complexity and identity](qualification/DESIGN.md)
- [Scale, failure injection, costs and rollback](qualification/OPERATIONS.md)
- [Frozen plan](qualification/PLAN.md) and [reproduction instructions](qualification/REPRODUCE.md)

From the repository root, verify the recorded measurements without any database or analysis input.

```sh
bash experiments/sir-shadow/qualification/prototype/run.sh verify
bash experiments/sir-shadow/replica/run.sh verify
bash experiments/sir-shadow/locators/run.sh verify
bash experiments/sir-shadow/publication/run.sh verify
bash experiments/sir-shadow/references/run.sh verify
bash experiments/sir-shadow/reuse/run.sh verify
bash experiments/sir-shadow/dependencies/run.sh verify
bash experiments/sir-shadow/assembly/run.sh verify
bash experiments/sir-shadow/admission/run.sh verify
bash experiments/sir-shadow/receipts/run.sh verify
bash experiments/sir-shadow/export-split/run.sh verify
bash experiments/sir-shadow/graph-delta/run.sh verify
bash experiments/sir-shadow/declarations/run.sh verify
bash experiments/sir-shadow/declaration-validation/run.sh verify
bash experiments/sir-shadow/replay-cost/run.sh verify
bash experiments/sir-shadow/cross-repository/run.sh verify
bash experiments/sir-shadow/network/check.sh
bash experiments/sir-shadow/standalone-worker/run.sh verify
```

The expected counterexamples are part of the test. Commit `3a38891` includes the 119 working-tree changes present during qualification on `a3aca3a`. Its producer, projection and implementation hashes match [controls](qualification/controls). On that checkout with dependencies installed, run `bash experiments/sir-shadow/qualification/prototype/run.sh smoke`. The offline check verifies the archived evidence. Historical reruns also require the original authorized sources and private control store. Never substitute newer producer outputs for the frozen reference.

The qualification directory contains the pinned reference code, experimental readers and controls, and sanitized measurements. Two trailing spaces in prototype source were removed for Git and their file hashes refreshed. The pre-experiment plan, reference hashes, controls and observed outputs are unchanged. Keep local reruns, acquired sources, private manifests, keys and databases outside Git. This work has no runtime entry point in the application.
