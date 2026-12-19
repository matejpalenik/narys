# Cross-repository replay qualification

**Keep the compact architecture in shadow mode.** All 50 historical snapshots reproduced the full deterministic analysis, including public identities and retained source evidence. All 50 failed the original byte comparison. The shadow saved work on unchanged inputs. On the 16 edits that actually changed selected source code, total elapsed time increased in both trials.

[Protocol](PLAN.md) · [Reproduction](REPRODUCE.md) · [Machine-readable results](results/summary.json) · [Failure tests](harness.test.cjs) · [Remaining production gates](../replay-cost/READINESS.md)

## Sample

Ten consecutive first-parent commits per [pinned public history](targets.txt), oldest first. All 50 passed the separate full control and completed both compact trials. No substitutions, blocked commits, timeouts or cold fallback after the five seeds. The runner used the same selection, worker and budgets for every project. Source lines, modules and configuration counts are for the tip. Commit classes exclude the first revision. A source change can also touch configuration.

| History and evidence                       | Selected source lines | Source files | Source modules | Package manifests | Source edits | Config only | Inventory only | Unchanged |
| ------------------------------------------ | --------------------: | -----------: | -------------: | ----------------: | -----------: | ----------: | -------------: | --------: |
| [Redux](results/0/inputs.jsonl)            |                 5,271 |           53 |             51 |                14 |            2 |           1 |              1 |         5 |
| [Zustand](results/1/inputs.jsonl)          |                 8,164 |           33 |             32 |                 3 |            6 |           2 |              0 |         1 |
| [Zod](results/2/inputs.jsonl)              |                31,581 |          169 |             85 |                 1 |            1 |           1 |              1 |         6 |
| [Changesets](results/3/inputs.jsonl)       |                19,278 |          102 |            101 |                24 |            5 |           2 |              0 |         2 |
| [NestJS RealWorld](results/4/inputs.jsonl) |                 1,191 |           35 |             34 |                 1 |            2 |           4 |              0 |         3 |

Redux supplies multiple compiler configurations. Zustand includes 12 TSX files. Zod tests a larger single project. Changesets has many packages under one selected compiler project. The small server application ran last as the holdout. Selected files can fall outside the producer's admitted module inventory. For example, Zod had 169 selected files and 85 source modules. Equivalence is scoped to what the existing producer represents.

## What matched and what failed

The cold process independently produced and admitted each snapshot. A separate process verified the closed compact archive twice, once per fresh generation. We reopened all ten revisions of the second generation after all appends. The comparison matched the exact assembly and snapshot IDs, all seven ordered lanes, their provenance and every retained source excerpt.

| Observations across the 50 revisions                   |      Count |
| ------------------------------------------------------ | ---------: |
| Records                                                |  1,963,738 |
| Associations with corresponding provenance             |     69,232 |
| Coverage assessments                                   |     65,150 |
| Fact provenance entries                                | 11,562,199 |
| Source spans compared with the selected Git bytes      |    629,821 |
| Retained excerpts matched in order, identity and bytes |    407,466 |
| Analysis gap records preserved                         |     44,735 |

These counts include repeated observations across revisions. The controls cover a single deterministic TypeScript producer, no additional contexts and no supplied dependency origins. No result established extraction completeness for unsupported syntax, frameworks, model-generated claims or external dependencies.

**Original wire criterion failed on 50 of 50.** The producer writes `sourceRevisionId` second. The frozen exporter writes it fourth. The [predeclared diagnostic](WIRE.md) moved just this field and copied every subsequent byte unchanged. The resulting SHA-256 matched the full serialization on all 50. The header order affects the original JSON digest even when public snapshot identity is equal. The runner returns failure for the original comparison and retains both hashes. See a [cold control](results/0/cold.jsonl) and its [historical exports](results/0/wire.jsonl). No production serializer or predecessor changed.

## Performance

Seconds summed across the indicated inputs. Full includes independent reproduction and native admission. Each private trial charges the writer and the independent verifier. The last column also charges the second trial for sealing, full compatibility export and readback. The independent evidence audit is outside those times. [Measurement boundaries](REPRODUCE.md#measurement-boundaries) include exclusions and how to interpret the per-process data.

| Input class        | Revisions |    Full | Private 1 | Private 2 | Private 2 with export |
| ------------------ | --------: | ------: | --------: | --------: | --------------------: |
| Initial snapshot   |         5 |   109.5 |     329.9 |     347.8 |                 421.8 |
| Source changed     |        16 |   429.6 |     443.6 |     445.2 |                 663.2 |
| Configuration only |        10 |   241.1 |     185.6 |     168.5 |                 292.6 |
| Inventory only     |         2 |    93.3 |      43.0 |      53.3 |                 123.2 |
| Unchanged inputs   |        17 |   506.8 |       8.2 |      12.9 |                 390.5 |
| All revisions      |        50 | 1,380.2 |   1,010.2 |   1,027.8 |               1,891.3 |

The frozen speed check covers **all 28 changed inputs**. It requires both private trials to beat the full total per repository. Three histories met it. Only Zustand met that test when narrowed to source edits alone. Requiring a full export on every change erased the aggregate private savings.

| Changed inputs   | Count |  Full | Private 1 | Private 2 | Private 2 with export | Both private trials faster |
| ---------------- | ----: | ----: | --------: | --------: | --------------------: | -------------------------- |
| Redux            |     4 |  45.8 |      63.8 |      59.9 |                  84.1 | No                         |
| Zustand          |     8 | 203.3 |     159.2 |     163.3 |                 259.5 | Yes                        |
| Zod              |     3 | 180.9 |     143.5 |     250.8 |                 403.4 | No                         |
| Changesets       |     7 | 260.8 |     236.3 |     128.0 |                 252.8 | Yes                        |
| NestJS RealWorld |     6 |  73.1 |      69.4 |      65.1 |                  79.1 | Yes                        |
| Total            |    28 | 763.9 |     672.2 |     667.0 |               1,078.9 |                            |

- All 17 unchanged transitions skipped body analysis and semantic revalidation. They wrote zero new content or index blocks. Input acquisition, planning, binding and the revision ledger still have costs.
- The 16 source edits required 28,194 body analyses across both full passes. The second compact writer built 2,265 and the verifier independently built 2,265. Both approaches still constructed 56 compiler programs in total. Of 445.2 seconds in the second private trial, verification used 354.1 seconds, including 164.8 seconds for ontology checks and 109.5 seconds for replay. A smaller output alone cannot remove those costs.
- One source edit exceeded the 60-second screen in both trials. Zod `1dd44a0d` took 72.4 and 151.0 seconds against 47.5 seconds for full analysis. The machine was shared. Even fresh controls for unchanged Zod inputs ranged from 35.0 to 80.8 seconds. These are directional observations with one cold control per pin. They cannot establish production latency percentiles or a causal speedup.
- The [follow-up](CACHE.md) located one changed revision with every visited body rebuilt. In Changesets `a971652e` the TypeScript configuration selected Node module resolution. The diagnostic [observed](results/cache.jsonl) a change in implied module format in all 85 files with bodies. All 1,000 bodies had unchanged source digests. Both draft identities still matched on the adjacent pair. The [file key](../../../apps/worker/src/feature/semantic-model/infrastructure/analysis/typescript-body-cache.ts) includes that format. Only two file groups changed in storage. Preserve the compiler guard.

## Resource limits and next decision

The five SQLite archives grew from 17,858,560 bytes after the seeds to 24,264,704 bytes after ten commits each. The 50 independent full serializations totaled 6,485,657,093 bytes. They are interchange streams, not a production database baseline. The largest observed Node peak was 1,269 MiB on the full control and 911 MiB in a shadow process. The largest recorded verification and export scratch samples were 28.6 MB and 350.8 MB. These exclude aggregate JVM and host memory, PostgreSQL, WAL, backup and recovery costs.

Measured 19 December 2026 on a shared macOS arm64 host with 10 logical CPUs and 24 GiB RAM. Node 26.14.0, Git 2.53.0, TypeScript 5.9.3, the pinned ontology and the local Jena installation were used. The runtime and reference implementation digest was `4e81ba24259f60d52e4caa1d5799610b54224fabcd460886f8f2900797024fa1`. Development controls ran first, followed by both trials per history and then the untouched holdout. The CLI packages this order. The original measurements used the same phase functions and a separate serial launcher for the development controls. Their ten-minute per-process timeout covered each cold invocation.

As a separate CLI check, we requested an unavailable offline history before two real two-commit ranges. The failed repository received a private failure record. Replaying the final two commits of Redux and the NestJS application from fresh seeds reproduced the corresponding original public and assembly IDs, evidence, raw hashes and producer-order hashes. These four extra snapshots are excluded from all totals.

Keep the primary authoritative. Next qualify an exact producer-order exporter and measure compiler construction, replay and ontology checks on a controlled host with interleaved controls. Preserve the independent verifier. The largest repository here had 31,581 selected lines. This study leaves multi-worker capacity, 10 million lines, mixed producers, authenticated frontend reads, publication and recovery open. Stopping this experiment needs no migration or rollback of production data.
