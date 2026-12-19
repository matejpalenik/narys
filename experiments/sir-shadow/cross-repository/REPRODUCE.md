# Reproduce the history comparison

Work from the repository root. Read the [frozen protocol](PLAN.md) and [wire diagnostic](WIRE.md) before interpreting a pass. Production code does not import this harness. Its private results have no publication authority.

## Check recorded observations

```sh
study=experiments/sir-shadow/cross-repository
bash "$study/run.sh" verify
bash "$study/run.sh" strict
```

`verify` checks the pinned predecessor, checksums, rejection tests, machine-readable [summary](results/summary.json), revision order, raw stream verdict and independent semantic comparisons. `strict` also requires byte-for-byte compatibility of the original exporter. A successful evidence check can reproduce a negative verdict. Neither command starts a database, fetches Git objects or invokes the analyzer.

## Rerun from Git

Use a clean checkout of this revision with the pinned workspace dependencies installed, Node 26, Git with `--no-lazy-fetch` and the matching Jena installation configured in `NARYS_JENA_BIN`. Use a fresh private destination. The first command that uses the network is `fetch`.

```sh
study=experiments/sir-shadow/cross-repository
mkdir -p experiments/sir-shadow/private
lab=$(mktemp -d experiments/sir-shadow/private/histories.XXXXXXXX)
bash "$study/run.sh" fetch "$lab/objects"
bash "$study/run.sh" run "$lab/objects" "$lab/trial"
bash "$study/run.sh" report "$lab/trial" > "$lab/summary.json"
bash "$study/run.sh" cache "$lab/trial" > "$lab/cache.jsonl"
```

Run each command separately. The offline checks verify the committed observations. A wire difference makes `run` return a nonzero status even if all histories completed. `report` can summarize complete observations with a recorded byte difference. It rejects missing rows and failed semantic comparisons. On any phase error inspect the private numbered folder, `failure.json` and logs. A phase failure stops that history. A raw byte difference is recorded after comparing the complete history. Remaining independent histories continue. Discard only your own private directory when finished. Do not publish the temporary Git stores, raw dumps, traces, logs, local trust files or source bytes.

For another authorized set, append the same two arguments to `fetch`, `run` and `report` after the path arguments, for example `"$lab/list.txt" 10`. Provide exactly one public GitHub `owner/name` and a full 40-digit commit ID per line, separated by a single space. The separate [cache diagnostic](CACHE.md) takes only the list argument and uses the length of each measured history. No refs or paths. The last row is the holdout. The CLI uses fresh bare repositories, no credentials, no submodule recursion and no checkout. Alternatively, supply your own trusted offline bare Git stores at `objects/owner/name.git` and skip `fetch`. Include enough first-parent history. Commit identity and ancestry come from local Git objects. We do not authenticate authors or signatures.

## What the two paths execute

1. [Inputs](inputs.cjs) bind the ordered first-parent chain, trees, paths, selected bytes and revisions. The [pinned adapter](../qualification/reference/git-input.cjs) verifies each selected Git blob. An unchanged selection also requires unchanged inventory for a reuse hit. Configuration includes selected package manifests. A rename counts as one addition and one removal. Line counts include tests, declarations and generated code if selected. `projects` counts files named `tsconfig.json`. It does not count constructed compiler programs.
2. [Cold control](oracle.cjs) uses a fresh process for every revision. It calls [full analysis and native admission](../replica/oracle.cjs), including independent TypeScript reproduction, schema, evidence, integrity and ontology checks. It independently computes ordered row digests and serialized bytes from the admitted value. No expected IDs or compact roots enter this process.
3. [Writer](../assembly/trial.cjs) produces a fresh compact archive in a separate process for each trial, then closes it. [Private verification](shadow.cjs) runs independent [replay](../replay-cost/session.cjs) with the original input. It checks all revisions in order. Checks include exact reuse, verification scope, query execution, record and evidence accounting. The runner compares the entire SQLite file digest before and after each verifier. No candidate invokes canonical admission. A rebind must generate zero programs, bodies, events and blocks and must skip validation.
4. After sealing the second trial, export every revision in order, including superseded revisions. Compare the public and assembly IDs and all seven ordered lanes, including every fact and association support. Hash every source span against the selected Git bytes. Compare every retained excerpt byte-for-byte against its original buffer and compare the ordered retention witness against the independent control. Reread the raw stream. [Diagnose](wire.cjs) the known header-order risk separately, without input from the control.
5. [Comparison](verify.cjs) requires agreement across both isolated trials and the control. [Reporting](report.cjs) counts the selected change classes and summarizes the measured stages. Logs and raw inputs stay private. The rejection tests corrupt copies of recorded observations. They test the comparator. They do not prove the analyzers or ontology are bug-free.

## Measurement boundaries

The sample uses one full control process per revision and two independent writer and verifier pairs per history. Every computation is serial. OS caches are uncontrolled. The writer and verifier can reuse state within their own history. Both start fresh for the next trial. The holdout runs last. These are local process timings, with no network service, publish transaction or database rate limit.

- `fullMs` includes extraction and production native admission. `privateMs` adds writer setup, measured assembly including forced collection, and private verification. `secondWithExportMs` adds the seal once on the seed, compatibility export and readback. The independent evidence and byte audits are extra. Git input acquisition, process startup, archive fingerprints, harness setup and the final comparisons are outside these sums. CPU and maximum resident sizes are per Node process, exclude child processes, and cannot be summed as simultaneous memory. The cold memory reading precedes the comparison audit. The wire reading includes that audit and prior verification.
- `exceeds60Seconds` lists counts in full, first private, second private and second with export order. `changed` includes every non-seed transition except exact reuse. `byClass.source` requires at least one source change and may include configuration changes. Configuration-only and inventory-only changes remain separate. `faster` requires both changed totals below cold. It is null if there are no such changes. Latency uses nearest rank within each group. With ten or fewer observations p95 is the maximum.
- SQLite archive bytes include the revision ledger. New payload and block counters exclude the ledger. Scratch values are stage samples. Do not add independent maxima or treat these readings as host peaks. Export bytes are the sum of individual full streams, not historical storage of the current production system. Repeated observations of the same fact across commits count once per revision.
