# Relationship contract: illustrative software effects

Status: synthetic draft. Canonical vocabulary in `ontology.ttl`.

| Claim | Source role | Target role | Meaning | Required evidence | Missing evidence |
|---|---|---|---|---|---|
| Insert claim | Operation | Table | Source-described possible insertion; no commit assertion | Operation and target-binding roles, recorded source spans, mechanism/condition if known | Incomplete observation, no resolved target |
| Create-table claim | Operation | Table | Source-described creation; no deployment assertion | Independent DDL operation and binding evidence | Incomplete observation, no resolved target |

This simple fixture demonstrates qualified claim nodes. A production extraction contract must also verify actual source bytes, exact repository and revision, table identity and guard/transaction evidence. The graph alone cannot establish those facts. The display edge is a projection of a qualified claim, not a new unqualified fact.
