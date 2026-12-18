# Compact SIR experiments

**Decision on 18 December 2026 — NO-GO for primary promotion.** The compressed layout deserves a further read-only trial behind existing admission, authorization, public snapshot IDs and fallback. The prototypes have no production imports or release authority.

- [Decision and qualifications](qualification/REPORT.md)
- [Design, complexity and identity](qualification/DESIGN.md)
- [Scale, failure injection, costs and rollback](qualification/OPERATIONS.md)
- [Frozen plan](qualification/PLAN.md) and [reproduction instructions](qualification/REPRODUCE.md)

From the repository root, verify the recorded measurements without any database or analysis input.

```sh
bash experiments/sir-shadow/qualification/prototype/run.sh verify
```

The expected counterexamples are part of the test. The benchmark data describes a specific development snapshot based on `a3aca3a`. That checkout included additional materialization code whose hashes are recorded in [controls](qualification/controls). Re-running the historical experiments, including `smoke`, needs those implementation bytes. For example, the committed base lacks `SirRdfStatements.local`. Running the offline checks only verifies the archived evidence. From a matching workspace, invoke the runner by absolute path with that workspace as the working directory. Never substitute newer producer outputs for the frozen reference.

The qualification directory contains the pinned reference code, experimental readers and controls, and sanitized measurements. Two trailing spaces in prototype source were removed for Git and their file hashes refreshed. The pre-experiment plan, reference hashes, controls and observed outputs are unchanged. Keep local reruns, acquired sources, private manifests, keys and databases outside Git. This work has no runtime entry point in the application.
