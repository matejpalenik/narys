# Batched reads over delayed PostgreSQL connections

**Use the evidence-aware candidate for further shadow work. Keep the primary authoritative.** On the same [50 public commits](../cross-repository/targets.txt), grouping independent block reads and the evidence referenced by each record reduced PostgreSQL requests by 55.9% and p95 by 79.1% at 2 ms added delay. The measured p99 missed the provisional target. See the [four remaining promotion decisions](READINESS.md).

## Paired results

The [initial plan](PLAN.md) and [follow-up](FOLLOWUP.md) freeze two experiments. Each has its own scalar control and fresh database. Each arm ran 1,257 original requests and 50 additional first caller windows at 2 ms. The same 10 unpaged callers hit the original limits in every arm. All 1,297 remaining responses matched, including unavailable evidence states. The table includes the initial overview on each fresh client.

| 2 ms added delay, matched requests | SQL calls | p95 calls per request | p50 ms | p95 ms | p99 ms |
| ---------------------------------- | --------: | --------------------: | -----: | -----: | -----: |
| First scalar control               |   109,103 |                   283 | 149.32 | 786.41 | 897.06 |
| Outer record groups                |    77,933 |                   217 | 111.56 | 582.04 | 678.05 |
| Fresh scalar control               |   109,103 |                   283 | 150.20 | 817.16 | 896.17 |
| Outer groups and evidence          |    48,065 |                    56 | 109.38 | 170.51 | 521.33 |

[First measurements](results/batch-network.json) · [Fresh measurements](results/evidence-network.json) · [Request pairs](results/evidence-requests.jsonl) · [Connection and calibration samples](results/evidence-timers.json)

- The planned paired improvement passed. The separate 200 ms p95 and 500 ms p99 screen **failed**. Including all 1,307 attempts gives 174.24 ms p95 and 1,011.06 ms p99. The five first overviews took up to 1,312.88 ms, in addition to connection setup. Unpaged callers that succeeded took 552.14 ms at p95. The first caller window took 143.23 ms at p95, down from 301.94 ms.
- A diagnostic mix that replaces all unpaged caller requests with their **first** page gives 158.27 ms p95 and 197.29 ms p99 over 1,257 requests. That measures time to the first results. Use the separate local replay for completeness. The original gate still fails.
- Measured database response payload rose from 114,299,363 to 116,877,151 bytes. Grouped results carry keys, and planning can read additional blocks. The reader decoded 99,392 blocks versus 99,144. The payload metric counts compressed values, returned keys and JSON-encoded metadata rows. It excludes wire framing, requests, authentication packets and TLS.
- The [same stored payload](results/evidence-local.json) occupied 37,277,087 logical bytes, including 17,236,268 native, 19,917,697 compatibility and 123,122 manifest bytes. PostgreSQL table sizes including indexes totaled 49,512,448 bytes in the audited schema. Publication recorded 45,764,304 WAL bytes on this run. WAL, retained logical payload and live table footprint measure different costs.

### Sensitivity to placement

The additional tests used the overview, first module page and first and resumed caller windows at the first and last revision per history, twice. Each row represents 76 pairs. Short histories without a second caller page contribute only the first one. Do not compare these percentiles directly with the full mix.

| Added RTT | Median probe, scalar / candidate |  Scalar p95 | Candidate p95 | Repeated candidate p95 |
| --------- | -------------------------------: | ----------: | ------------: | ---------------------: |
| 2 ms      |                   2.76 / 2.76 ms |   811.84 ms |     145.50 ms |              145.70 ms |
| 8 ms      |                  10.06 / 9.45 ms | 3,041.83 ms |   1,021.33 ms |              473.49 ms |
| 25 ms     |                 26.36 / 26.83 ms | 8,015.55 ms |   1,555.62 ms |            1,440.74 ms |

A separate worker delayed the ordered server byte stream on real loopback PostgreSQL connections. It applied backpressure and scheduled each chunk relative to arrival. Each fresh application client measured nine `select 1` queries on its metadata connection before and after the workload. The block bridge used the same relay. A maximum of five histories ran concurrently in each network trial, one client per history. Arm order alternated by history and delay. The local exhaustive trials and other host work overlapped some measurements. A fresh process and connection do not imply an empty PostgreSQL or operating system cache.

At 2 ms the repeated subset follows the main journey. At 8 and 25 ms the first subset includes cold overview startup. The latencies include the application or Projection Engine operation, checks, database calls and response digest. Setup and total process durations are separate. The browser test used local PostgreSQL without injected delay. This model cannot establish hosted database throughput, cold compute wake time, TLS overhead, browser latency or 10M-line capacity.

## Evidence and limits

The [outer-only replay](results/batch-local.json) used prior verified worker inputs. The [evidence replay](results/evidence-local.json) rebuilt twice from local Git mirrors and reran independent producer controls on every commit. Each publication restarted before two reader sessions. The independent database controls and exact limits are unchanged.

- The original JSON and its readback matched all 6,485,657,093 exported bytes across the 50 pins. This is interchange volume. The original [semantic commitments](../callers/results/pins.jsonl), 629,821 verified spans and 407,466 retained excerpts matched. All five compact SQLite block archives matched byte for byte.
- All 50 signed headers verified. The new validation authority reissued 28 partial proof commitments. [Attestation](attest.cjs) checked the common proof fields, verified the receipt and reproduced each prior header digest using only the previous receipt in a diagnostic copy. The signed database rows stayed unchanged. [Basis commitments](results/basis.jsonl) allow reproduction without prior private credentials.
- Each fresh session matched 1,247 original responses with the ten historical refusals intact. Reconstructing the caller answers from 1,268 private pages per session matched all 1,257 questions. Each session preserved all 6,323 callers, 10,003 sites, contributions, bindings and citations, plus 70 qualifiers. Ordered [page digests](results/evidence-pages.jsonl) match across both sessions and both publications. Every delayed window matched the corresponding local digest. Only opaque, session-specific cursors are normalized to their presence on caller pages.
- Both sessions rejected 45 stale module cursors and 36 stale caller continuations each. The 200 endpoint checks and five browser journeys passed. Source inspection retained 22 verified and 28 unavailable responses. Interruption, concurrent publication, corruption, stale ownership, revocation during reads, resumed access and restoration checks ran on private PostgreSQL tables. No production service was changed.
- This remains a deterministic, contextless TypeScript trial. The tested histories contain no operation aliases. The older [versioned navigation experiment](../independent/RERUN.md) remains separate. These network timings cover the compatibility reader and the shadow caller protocol.

## How it works

Authorization and exact signed snapshot checks remain in the [isolated store](../independent/store.cjs). [Discovery](plan.cjs) follows only the authorized lookup arguments and verified block addresses, gathering independent misses at each depth. It deduplicates separately by lane. [SQL](batches.cjs) requests at most 32 distinct keys with workspace membership, historical bounds and the remaining byte budget. The reader rejects missing, duplicate, foreign, corrupt or incorrectly typed blocks. SQL order cannot change logical order. Only the canonical reader resolves identity collisions, constructs records and supplies answers.

A single analysis gap referenced 84 other file shards. The first strategy left 85 scalar file and 85 scalar member reads for a bounded module page. The second follows the evidence on the actual selected record before decoding. The diagnostic fell to two of each with the same 272 decoded blocks. No name or repository test selects this behavior.

Planning handles at most 128 positions per list, 16 discovery rounds and 4,096 attempts in one read. Ordinary metered reads handle remaining references. No evidence is truncated. For independent groups of size `kᵢ`, the grouped portion issues `Σ ceil(kᵢ / 32)` statements plus serial lookups, authorization and pin checks. The cost of returning a large proof still grows with its contents. Batching adds no persisted index. The synchronous bridge and test adapters remain private.

## Reproduction

Run `bash experiments/sir-shadow/network/check.sh` from the repository root for offline verification. This checks recorded summaries, ordering and witnesses against the previous 50-pin controls. It also runs the independent, caller and batch tests.

For a new measurement, use the [independent prerequisites](../independent/README.md) with Node 26, pnpm dependencies, PostgreSQL binaries in `PGBIN`, the configured `NARYS_JENA_BIN` and local Chromium and Playwright CLI. Set `input` to a private run with the pinned mirrors in its `repos` directory. Keep all scratch paths inside `experiments/sir-shadow/private`. Use the printed private run paths for `fresh`, `outer`, `delayedOuter` and `delayedFresh` in order. The two independent commands return a nonzero exit on unpaged refusals. Check that the only failures are the known ten and that the caller reports are complete. Abort on any other failure.

```sh
x=experiments/sir-shadow
bash "$x/independent/run.sh" run "$input" --evidence-batch
bash "$x/independent/run.sh" replay "$fresh" --batch
bash "$x/network/measure.sh" "$fresh" batch
bash "$x/network/measure.sh" "$fresh" evidence
```

Run the following checks after the clusters have stopped. Use a new private output directory. Both publications can use the same fresh verifier in a reproduction. The original first trial used the previous verifier and needed no replacement receipt for that comparison.

```sh
out=$(mktemp -d "$PWD/$x/private/pairs.XXXXXXXX")
attest_run() (
  set -e
  bash "$x/independent/database.sh" "$1" start
  trap 'bash "$x/independent/database.sh" "$1" stop' EXIT
  node "$x/network/attest.cjs" "$1" > "$out/$2.receipts"
)
attest_run "$outer" batch
attest_run "$fresh" evidence
node "$x/network/report.cjs" "$outer" "$delayedOuter" batch "$out" "$out/batch.receipts"
node "$x/network/report.cjs" "$fresh" "$delayedFresh" evidence "$out" "$out/evidence.receipts"
node "$x/network/verify.cjs" "$out"
```

An early outer-only database runner was edited while active. It attempted to create a caller file twice. Exclusive creation rejected the duplicate. That local run was discarded and repeated with a fresh cluster. The first delay wrapper also reported a shell parsing warning after all 30 client processes had completed successfully. Its retained traces passed the full paired checks and shutdown was confirmed. The second candidate and its scalar control ran with a fixed wrapper and completed cleanly.
