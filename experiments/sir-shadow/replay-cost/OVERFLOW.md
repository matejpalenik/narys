# Follow-up to the overflow regression

The [pressure probe](PRESSURE.md) found more queries than the original SQL table during insertion at 8× and reinsertion at 2× and 8×. At 8× capacity, 32,768 initial insertions required 53,249 statements. The candidate performed a membership lookup before an insert that already enforced uniqueness.

Freeze the follow-up before trying the alternative. Keep all timed replay code and observations unchanged. Reuse the same pressure workload, record-by-record comparisons, two passes, in-memory database and budget. Require at most one SQL statement per operation in every stage. An insert into memory must still check both stores. An insert into overflow can check the resident chain and rely on SQLite's unique key to reject duplicate entries on disk. Check duplicate attempts with and without a free resident slot and compare rows after removal. Reject a lost value or a duplicate accepted anywhere.

This is an isolated table experiment. Report its statement counts separately. It supplies no end-to-end timings or qualification for a repository that spills.
