# Native shadow publication trial

Frozen on 20 December 2026 before running the qualification. Reference commit `74db4c65ad824556849e097cf26037c068290281`. This is a private test composition. It grants no production authority.

## Question

Can a worker publish the exact admitted semantic result directly to compact storage without obtaining that result from the production semantic tables or from the earlier offline supplement builder? Can the app read that result after a restart? A signed structural base alone failed this test previously.

## Design and rejection criteria

- Regenerate the compact structural bases from the five locked public mirrors, with two builds, the previous independent controls and the same ten first-parent commits each. Require unchanged ordered and original JSON evidence. Keep the existing request budgets. No hosted provider or new repository access.
- Treat the admitted worker snapshot and its retained bytes as authoritative inputs. Bind each publication to its workspace, revision, exact immutable base, producer evidence and job. Persist the remaining information under the job transaction. A mismatch, stale writer, missing or corrupt base, incomplete data, alias across workspaces, silent discard or partial visibility fails the claim. Keep the primary authoritative throughout the trial.
- Test interrupts, idempotence, conflicting attempts and recovery. Independently reopen and verify every ordered lane, artifact digest and retained location and byte. Require exact canonical identities. Verify that online reads cannot use an offline reconstructed graph. Record unsupported contributions explicitly.
- Run the same 50 jobs with the provider offline, five additional eligible first-map controls and the previous 50 structural controls. Compare all frozen questions, historical Next.js requests, exact evidence, viewer denial, expiry, private caller windows and visible browser flows. A refusal is unserved, even when both readers agree.
- Measure cold preparation and publication work, transaction overhead, bytes, query timing, errors and scope. Use a disposable durable PostgreSQL cluster, one sequential process per history, at most 7850 MiB of V8 heap per analysis on the shared 24 GiB host. Reduce parallelism under pressure. These are local observations. No throughput ranking, promotion, remote capacity or large-project claim.
