# Qualification controls • follow-up

Fixed before the following additional tests. Keep the limits in PLAN.

- History — use the existing Blocks and Tree. 1,000 immutable pins, checkpoint after 10, 100 and 1,000. 435 modules for public and stable ordering, 50k for stable. Compare revision-only versus one rename per revision. Two repetitions. Require identical roots to fresh sorts at checkpoints and random historical lookup after reopening. Measure bytes including metadata and wall time, track new blocks. Do not extrapolate to complete history.
- Fault — delete the expected root and substitute one real foreign block at fixed count inside a rolled-back transaction. Test original count plus checksums, then an independently supplied ordered key set digest. A successful activation is a counterexample. Keep the original result. Require rejection and replay of all original failures. Distinguish this digest from trusted recursive manifest verification.
- Client — extend the Postgres test to multiple inspector reads and try the actual application client with a loopback test adapter, current v1 defaults and the last real pin. Require the module page and selection to be visible with correct binding, no reconstructed SIR. Record any simulated boundaries, authorization gaps, fallback or failed interaction. This cannot qualify a deployed backend.
- Recheck retained fan-in, queue and tail probes unchanged. No tuning to pass.
