# Can the compact store stand alone?

Frozen against `ea7dba40d51930f9d5113eea82fb7896d57b848a`. This is a local qualification exercise. No deployment, production registration, migration or removal of legacy code.

## Decision and boundaries

Test whether a worker can materialize and validate compact input, publish it into an empty PostgreSQL database and serve the current projection and application through a fresh process. The candidate must have no legacy SIR tables, no primary reader, no registered scenes provided by a comparison process, no reverse lookup in a full snapshot and no request-time draft reconstruction. Keep the existing public snapshot identity, ordering, evidence and unavailable states. Charge compatibility lookup storage explicitly. Stable ordering changes require a separate version and policy decision under ADR-0032.

Use the [frozen five public histories](../cross-repository/targets.txt), ten consecutive first-parent commits each, without path overrides or target execution. Use identical input selection, clock, frozen compiler, worker, validator and ontology. The earlier [independent cold witnesses](../cross-repository/results) are controls. Rebuild the writer and separate verifier from Git. Compare all seven ordered lanes, public and assembly identities, initial and retained evidence and exact producer-order compatibility bytes. Keep the original raw failure visible. Do not feed control IDs to the writer. Compare real application or engine requests with independent full-reader answers in a separate process. The last project is the held-back application. No workload substitutions.

## Conditions to reject

- Missing or reordered commits, changed scopes, unsupported inputs, semantic or evidence drift, failed readback or a hidden fallback fail that history. Keep counterexamples and failed attempts. Distinguish an unavailable source from a verified citation.
- Reject stale scopes, incorrect positions, corrupt blocks, unauthorized access, duplicate conflicting output and stale publication. Verify no partial or out-of-order visibility, retry safety, historical reopen after append and restart, and authorization on reads. Exercise real loopback PostgreSQL, application and browser separately. Record what the browser actually receives. Qualify only journeys supported by the frontend and admitted facts. Unsupported surfaces stay open.
- Measure initial, changed and unchanged storage, indexes, manifests, compatibility overhead and WAL separately. Reject claims of constant additional storage if identical verified inputs rebuild revision-wide mappings. Disclose compiler, writer and reader costs independently. Initial latency is diagnostic. Keep existing reader budgets. Record material misses without raising caps.
- Use one serial analysis at a time with the previous Node 7,850 MiB and Jena 2,048 MiB budgets. Keep raw Git, SQLite staging, PostgreSQL and logs in ignored private scratch. No paid models or additional private inputs. Pause on sustained resource contention. Compare only observed results. No promotion follows from local evidence.

## Further qualification

The 50 pins test independence. They cannot by themselves establish ten-million-line capacity, long-term retention, full application feature parity, multi-worker operation, live provider revocation or production recovery. Keep the independent full verifier and the existing primary intact. Retiring the old store requires separate authorization after all gates pass.
