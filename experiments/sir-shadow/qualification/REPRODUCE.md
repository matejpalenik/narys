# Reproduce the qualification

[Decision](REPORT.md) · [Design](DESIGN.md) · [Operations](OPERATIONS.md) · [Proposed gates](PLAN.md)

## Check the archived measurements offline

Unpack the ZIP. From its top level run the commands below. The checker uses only Node built-ins, shasum and cmp. It checks identifiers, ordered digests, controls, resource failures and numerical summaries. It expects known counterexamples, including an incomplete release in the first test publisher. A clean check means the evidence is consistent. It confers no release authority.

```sh
bash prototype/run.sh verify
node prototype/verify.cjs
node prototype/capacity.cjs
shasum -a 256 -c controls/{plan,reference,pool,extensions,probes,sql-read}.sha256
```

The last command uses Bash or zsh. The plan was frozen first. POOL, EXTENSIONS, PROBES and SQL-READ cover later questions and alternate designs. The recorded hashes detect local drift. They do not authenticate the experimenter or timestamp the archive independently. Arrays of four numbers for time distributions are sample count, median, p95 and p99 using nearest rank. Read per-run records for preparation, maximum time and error details.

## Rerun the experiments

Point `Q` at the absolute unpacked directory. Run from the matching Narys workspace, with its packages installed from the frozen lock and the existing generated artifacts. Node 26.14.0, macOS arm64, OpenJDK 25.0.2, Apache Jena 6.3.0 and local PostgreSQL 19.0 with pgvector 0.8.7 were used. Use the same implementation bytes. HEAD alone is insufficient. Verify against `controls/checkout.json` and the following component manifests first.

```sh
for name in producer projection implementation
do
  shasum -a 256 -c "$Q/controls/$name.sha256" >/dev/null || exit 1
done
bash "$Q/prototype/run.sh" smoke
bash "$Q/prototype/run.sh" navigation
```

The runner uses a new private subdirectory for each invocation. It prints the directory path. Retain the output separately from the original evidence. Configure `NARYS_JENA_BIN` as the absolute Jena bin directory. The harness requires an existing workspace. No remote model key is needed. Use a disposable environment. Keep the limits in PLAN, monitor local memory and scratch, and stop if a case would exceed them. The runner does not enforce a host-wide quota. Individual modes have separate result names. The archived verifier targets the original combined evidence, including intermediate failed builds.

| Mode passed to `bash "$Q/prototype/run.sh"` | What runs |
|---|---|
| `smoke` | 435-module pages and real reconciliation controls |
| `navigation` | Seven module populations and historical indexes. Includes initial preparation and expected failures |
| `semantic` | Compiler-context test, generated edits, differential admission, Jena rule change, reconciliation, queue and worker fault probes |
| `sql` | Positive SQL control, rejected original writer, isolated tuple alternative and the expected arithmetic failure |
| `scale` | Small compiler shapes, 100k shape probes and the 500k and 1M writer. Large single owner is expected to fail |
| `pool` | Two passes at four thread counts on identical independent inputs |
| `ladder` | Five size points to 10M in the metadata model only |
| `external` | Three public tar files, local static source reads only |
| `history` | Two new four-revision staging passes checked against retained full-control roots |
| `requests` | Reopen signed native pins, compare direct requests and inspections, build both alternative indexes, repeat full TypeScript extraction in fresh processes for additional queries |
| `db original`, `db pg` | Incomplete release demonstration, then the membership-digest variant with failure and retention tests |
| `db app`, `db ui`, `db metered`, `db ordered` | Existing app checks, baseline UI bridge, real-charge failure and public-order alternative |

For `external`, set `ARCHIVES` to a directory with the following GitHub codeload archives. Use `https://codeload.github.com/OWNER/REPOSITORY/tar.gz/refs/tags/TAG`. Compare the SHA-256 and embedded commit in [external.jsonl](evidence/external.jsonl) before using any timings. Do not execute code from the archives.

| Repository | Tag | Filename |
|---|---|---|
| reduxjs/redux | v5.0.1 | full-redux-v5.0.1.tar.gz |
| pmndrs/zustand | v5.0.5 | full-zustand-v5.0.5.tar.gz |
| colinhacks/zod | v3.24.2 | full-zod-v3.24.2.tar.gz |

Historical runs require the original authorized analysis inputs. Set `NATIVE_CONTROL` to the retained native-admission-shadow study, and `PIN` to the matching manifest and inventory artifact directory. Keep the four Git objects listed in `controls/revisions` available. The runner verifies the retained implementation controls and input selection. The reference uses previously signed blocks, the original private trust files and request cases. These and the source archives, transient databases, scratch files, application copy and credentials are excluded from the ZIP. To regenerate the aggregate crosswalk, run `prototype/control.cjs` with `NE` pointing to the signed evidence, `P` to the earlier directories/proof and `OUT` to a fresh directory. The original full historical Jena gates and main publications are retained measurements. Fresh query oracles do not repeat those gates.

Database modes require `PGBIN` pointing to local PostgreSQL binaries and permission for ephemeral loopback sockets. Except for `db app`, they also need the historical inputs. UI modes and `db app` need `ISOLATED_APP` pointing to a separate disposable copy of the workspace including dependencies, local compiled package outputs, migrations, ontology files, selection files, browser dependencies and a matching built Next.js app. Exclude live credentials and production data. The script starts its own SCRAM cluster, generates a one-time password and stops it on exit. The app mode generates semantic fixtures inside the copy and runs the repository commands in [db.sh](prototype/db.sh). Run `db ordered` twice on fresh clusters. Compare statuses, public selection, physical work, pagination and revocation. No domain outside the test transport is authorized by this harness.

For the additional worker baseline, from the disposable copy run

```sh
export NARYS_SIR_ONTOLOGY_DIR="$PWD/packages/ontology"
pnpm --filter @narys/worker exec vitest run --maxWorkers=1 tests/unit/sir-{incremental-validation,incremental-assembly,incremental,native-admission,shacl-dependencies,jena-serialization,ontology-selection,reconciliation,semantic-binding,semantic-findings,typescript-workspace}.test.ts
```

A fresh [runner repeat](evidence/rerun/) reproduced the 111 admission verdicts, ten writer terminations, 15 generated semantic comparisons, the conservative context fallback and both SQL outcomes. The offline verifier compares those results with the original measurements. Both database UI runs are also checked. The larger matrix was not repeated during packaging.

## Failures and interpretation

- The first replay attempt lost a body-local span. The next missed a written call span. The candidate now looks up local entries before the global reader. The original failed runs are in `b-no-local-span` and `b-missing-call`. The two-context reuse failure remains in `context-first`. The conservative fallback is measured separately.
- The initial mutation used a return expression with partial flow and changed no transition. The harness caught this in `c-no-mutation`. The new specimen establishes the transition and requires changed bytes. The counterexample for the arithmetic update is an expected failed positive assertion. The separate parameterized update has both a read and a write. Neither reader can establish the arithmetic write in the original case.
- Sixteen initial response byte hashes differed on one pin. The full oracle supplied request fields in a different JavaScript enumeration order. The rerun checks structural equality across orders, reproduces the earlier hash with the earlier order and compares raw hashes with identical request field order on each pin.
- Acquisition initially used a 15 MB transfer cap and a tar pipe that stalled. Bounded local archive downloads with a 65 MB cap were used instead. No reader or semantic resource cap changed. Some temporary runs also failed during SQL placeholder and shell argument setup. Missing generated fixtures and selection files in the copied workspace caused the initial app and worker test failures. The copy was corrected before the final test runs.
- The initial browser bridge lost an issued locator. The initial storage budget omitted physical calls. The first public-order bootstrap opened the wrong manifest handle through a shared module cache. A separate PostgreSQL-backed empty reader handle resolved it. See `ui-no-locators`, `pg-metered` and `pg-ordered-bootstrap`. The original count-only activation failure remains independently visible in `pg-original`.
- Timing isolation was imperfect. Some stress tests overlapped app and database work, early validation overlapped an edit repeat, acquisition overlapped a browser attempt and an extra full oracle overlapped supplementary checks. The latency series and the two pool passes were collected separately. No statistical speedup claim follows. The archive records adverse outcomes as well as successful runs. Early debug versions are represented by their surviving outputs and descriptions. The runner contains the final candidate and explicit negative controls.
- No production release gate, full repository CI, independent reviewer, paid model call or multi-host trial was performed. Archived local results cannot certify a deployment.
