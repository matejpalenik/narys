# Record position pressure check

Additional falsification test. Freeze after starting the four-commit run and before the pressure probe. No change to either timed arm or its success criteria.

**Question.** Does putting a bounded cache in front of SQLite always reduce SQL statements? Registration can require both a membership check and an insert for a spilled key. Measure that cost separately from reads and removals.

Use the actual position implementation and an independent SQLite scratch table. Use separate, empty in-memory databases, 4,096 resident slots and a uniform deterministic key stream at 1×, 2× and 8× capacity. Group the unique records in 64 owners. Insert all keys, read each position, delete every second owner, verify absences, reinsert the removed keys at new ordinals and check all positions. Reset per-stage counters. Repeat once and require identical results. Limit each run to the existing Node budget, with at most 32,768 records in each table. This is a work-count probe. Exclude its elapsed time from the historical measures.

Fail on any position disagreement, missing removal, lost key or miscounted inventory. Report a counterexample whenever the implementation executes more SQL statements than the reference for a stage. The reference executes one prepared statement per request. A regression disqualifies an unconditional reduction claim. It does not imply a measured latency regression. The smaller capacity forces pressure and says nothing about actual record distributions in a 10M-line workload.
