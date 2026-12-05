# Glossary for Background Work and Events

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 3 proposal. Term IDs are local to this module. Classes, relationships and validation rules follow in later steps.

The vocabulary describes asynchronous behavior that source code can support under stated conditions. Use the same meanings across repositories, schedulers and storage implementations. The [approved questions](development.md#competency-questions), [reuse decision](development.md#step-2--consider-reuse) and [source register](development.md#source-register) supply scope and evidence.

## Worked cases

| Case | What the graph can say | Basis |
|---|---|---|
| Workspace setup admits starting-map work | Successful setup writes the configuration, grant and starting-map work together. The work carries a workspace, repository, selected path and initial revision. The configured analysis worker can claim it. Denied or conflicting setup leaves no newly admitted job on the selected path. | CQ-033. Narys S04–S06. |
| A worker claims or retries analysis | Due queued or retry work and work with an expired running lease can be claimed. A new claim starts another attempt on the same item. The starting-map failure path can reschedule work while the lease is active. Merge analysis uses a capped retry delay. A stale claim cannot authorize completion or publication. | CQ-034. Narys S05–S07, S10–S11. |
| A delivery wakes discovery | A qualifying GitHub delivery can produce a deduplicated receipt. An unprocessed receipt can make an initialized workspace eligible for a scan, subject to the scan's lease and retry conditions. A due scan can also run without an unprocessed receipt. Discovery can record intervals that are separately eligible for analysis. With discovery evidence withheld, the receipt and supported eligibility path remain visible and the interval stays unresolved. | CQ-035. Narys S08–S10. |
| A checked result reaches publication | Starting-map publication and job completion commit together under the active lease, workspace version and revision checks. Merge analysis can commit an inspectable comparison while it schedules a retry or the current map stays at the same revision. Advancing the map requires a complete, continuous result checked against the applicable predecessor. With publication evidence withheld, keep the known attempt and checked output candidate. | CQ-036. Narys S02, S06–S07, S10–S12. |
| A workflow schedules a Temporal activity | The patch-gated PostHog workflow supplies team inputs and retry settings to Temporal. The call names the coded activity, whose entry point awaits cleanup in a worker thread. Temporal manages attempts and retries. The selected source supports a scheduling-to-handler link and its configured policy. The deployed worker identity and an application-owned lease are unnecessary for that claim. If the target binding is withheld, scheduling, inputs and policy remain supported. | Portability comparison for CQ-033 and CQ-034. PostHog S17 and Temporal S18. |

## Term register

| ID | Term | Working meaning | Example or boundary | CQ |
|---|---|---|---|---|
| TERM-001 | Trigger | A request, event or schedule condition that can admit work or make existing work eligible. | Successful setup admits starting-map work. A pending receipt or a due scheduled scan can make branch discovery eligible. S04, S08–S09. | CQ-033, CQ-035 |
| TERM-002 | Event | An occurrence the application can react to, as described by its source-defined event input. | A GitHub push or qualifying pull request event reaches the delivery receiver. The occurrence, the incoming delivery and the durable receipt can have different identifiers and scopes. S08–S09, S14. | CQ-035 |
| TERM-003 | Delivery | One transmission that carries information about an event to a receiver. | Repeated deliveries may refer to the same event. What the receiver deduplicates depends on its configured key. S08–S09, S14–S15. | CQ-035 |
| TERM-004 | Receipt | A record that a receiver accepted a delivery or its signal under the receiver's rules. | Narys stores a qualifying signal with delivery identity and workspace scope. An HTTP acknowledgement describes the receiver's response. Source of the receipt and its use by discovery supports the wake-up claim. S08–S09. | CQ-035 |
| TERM-005 | Work definition | A reusable specification of what a background unit of work is meant to do. | Generate a starting map, analyze an integration, or delete event properties for supplied teams. The definition can be identified before a particular unit of work exists. S05–S07, S10, S17. | CQ-033, CQ-034, CQ-035, CQ-036 |
| TERM-006 | Work item | A logical unit of background work for a particular input scope that can be dispatched and attempted. | A starting-map job for one configured area, one discovered integration interval, or one scheduled activity invocation. A retry can create another attempt on the same item. The implementation determines its carrier and identity. S04–S05, S09–S11, S17–S18. | CQ-033, CQ-034, CQ-035, CQ-036 |
| TERM-007 | Work input scope | The identifiers and values that select what a work item acts on. | Workspace, repository, path and initial revision for starting-map work, tracked branch and frontier for a scan, a before/after interval for merge analysis, or supplied team IDs for the Temporal activity. An analyzed revision is an input value with a different role from the code evidence pin. S04–S05, S07, S09–S10, S12, S17. | CQ-033, CQ-035, CQ-036 |
| TERM-008 | Work admission | The operation that records or schedules a unit of work for possible later execution. | Narys enqueues a concrete job in a transaction. The PostHog workflow schedules an activity with Temporal. A GitHub receipt wakes discovery. Evidence that discovery later records a concrete interval establishes admission of that analysis work. S04, S08–S10, S17. | CQ-033, CQ-035 |
| TERM-009 | Eligibility | The conditions under which work can be taken up at a given point. | Due time, pending signals, an initialized workspace and lease state matter in different Narys paths. Eligibility permits a claim. Further evidence identifies the consumer and the conditions under which a claim succeeds. S05, S09–S11. | CQ-034, CQ-035 |
| TERM-010 | Worker binding | A source-supported association from scheduled or admitted work to code configured to handle it. | The runtime wires the starting-map work store into `AnalysisWorker`. The Temporal dispatch names the coded activity entry. Either association can be represented without identifying a deployed worker instance. If the target is unresolved, retain known scheduling and policy facts. S05, S17. | CQ-033, CQ-034, CQ-035 |
| TERM-011 | Work attempt | One try to carry out a work item, including a try that fails or loses authority to finish. | The job store increments the attempt count on claim. A scan attempt and the later analysis attempt it can lead to handle distinct work. Temporal can start a new activity task execution under a retry policy. S05, S09–S11, S18. | CQ-034, CQ-035, CQ-036 |
| TERM-012 | Claim | The acquisition of authority to begin an attempt at eligible work. | Narys reserves work for an attempt through a conditional store operation. A scheduler may manage dispatch and attempts without exposing an application-level claim operation. S05, S09–S11, S17–S18. | CQ-034, CQ-035 |
| TERM-013 | Execution lease | An optional, time-limited authority associated with an attempt whose continuing validity can govern actions such as completion. | Narys checks the token and expiry before an attempt can record completion or a result. The selected PostHog activity supplies heartbeat configuration and heartbeat behavior. Those spans support heartbeat claims only. S05–S06, S11–S12, S17. | CQ-034, CQ-036 |
| TERM-014 | Retry policy | The rules that determine whether another attempt can run and when it becomes eligible. | Narys can requeue the same item with a next eligible time and cap the delay for merge analysis. The Temporal schedule references a configured retry policy. Repeated delivery establishes a retry only where delivery is tied to another attempt at the same work. S05–S06, S11, S17–S18. | CQ-034 |
| TERM-015 | Attempt outcome | How a particular attempt can end under stated conditions. | A failure can leave the work eligible later. A stale attempt can be refused at the commit boundary. The runner's `processed` result can follow a recorded job failure. The runner result and the job outcome answer different questions. S06, S10–S12. | CQ-034, CQ-036 |
| TERM-016 | Output candidate | A result produced or checked by an attempt for which the publication step can still be unresolved or refused. | A checked comparison has a before/after interval and supporting checks. Whether the writer commits it depends on additional conditions. An interval candidate discovered during a scan similarly needs evidence of the recording step before it establishes admitted analysis work. S07, S09–S10, S12. | CQ-035, CQ-036 |
| TERM-017 | Published effect | A result or state change the code makes available beyond the attempt once the applicable completion and publication conditions hold. | Narys commits a map or comparison under workspace and lease checks. In other systems, a supported publication could be a committed update or an emitted message. An activity may finish without a separate published result. S06, S10, S12, S17. | CQ-035, CQ-036 |

## Aliases and ambiguous wording

| Wording | Preferred term or distinction |
|---|---|
| Job, task, activity, workflow | Identify the referent in context. A job name can identify a **work definition**. A queued job or scheduled activity invocation can identify a **work item**. One execution of that item is a **work attempt**. |
| Received, accepted, acknowledged | Identify the **delivery**, **receipt** or acknowledgement separately. A `202` can acknowledge a receiver response. Discovery, analysis and publication require their own source support. |
| Triggered, woke, enqueued, ran | Use **wakes** for making discovery eligible, **admits** or **schedules** for making a unit of work available, and **claims** for acquiring authority to attempt it. A negative case, such as a denied setup path, needs evidence of the exit and its order. |
| Retry, redelivery, lease expiry | A retry gives the same work another attempt. Redelivery is another transmission. Lease expiry can make work claimable under the applicable conditions. Expiry alone supplies no claim that another attempt started. |
| Worker, heartbeat, owner | A **worker binding** identifies the code that can handle the work. Use **execution lease** only when source supports time-bound execution authority. Heartbeats can affect scheduler eligibility or timeouts in specific implementations. Require evidence for each behavior. |
| Checked, completed, published, advanced | Use **output candidate** for checked data before supported publication. Use **attempt outcome** for what happened to the selected try under its conditions. Use **published effect** for the independently supported commit, send or other availability boundary. Use **advances the current map** for Narys's specific state change following a complete, continuous checked result. |
| Unresolved, refused, inapplicable | An unresolved link lacks decisive evidence, so retain the known ends and omit the unsupported edge. A refused action requires a source-supported guard or exit. A mechanism can be inapplicable to a selected handoff, such as an application-owned lease when validating the Temporal scheduling-to-handler link. Uninspected behavior stays unknown. |

## Reused vocabulary

The shared [backend evidence declarations](../backend/ontology.ttl) supply the same identifiers and meanings for both repository examples. S13.

| Use | Exact approved labels |
|---|---|
| Identify source and its coordinates | `Source revision`, `Source span`, `has repository identifier`, `has revision identifier`, `has source path`, `has start line`, `has end line` |
| Attach a span to a revision and a supported fact | `is at source revision`, `has source evidence` |

Use the owning modules for HTTP registration, call-site resolution, database structure, transactions and credentials when a future composition needs them. A source span can support a possible transition under stated conditions. The source pin identifies where to inspect that behavior. Authored fixture inputs and actual execution observations have different meanings.

## Decisions for later steps

- Step 4 will decide which terms identify classes and which describe roles, conditions or values.
- Step 5 will give admission, eligibility, worker binding, claims, retry and publication precise relationships and evidence requirements.
- Step 6 will define representation and validation of optional, unresolved and inapplicable information.
- Step 7 will test the four Narys questions and the independent PostHog comparison, including the withheld-binding control.
