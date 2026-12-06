# Development record and checkpoints

Use `packages/ontology/<module>/development.md` for the module's record, alongside its manifest and artifacts. Start from [template](../assets/templates/development.md). Keep a short current-state section, then seven step sections. The record is not a second ontology; reference IRIs and canonical files rather than copy definitions already finalized there. Retain the interview history within the corresponding step and a compact change log. Summarize irrelevant exchanges out; preserve actual material questions and user answers. Use an append-only decision history (corrections may add entries, not erase history). Status rows are current projections of that history.

## Identifiers and states

Use CQ-001 for competency questions, TERM-001 for draft terms, Q-001 for material interview questions, DEC-001 for decisions and CHECK-001 for recorded validation runs. IDs remain stable. Formal entities use stable IRIs; the draft term register maps to them when selected. Keep the ID series independent and do not recycle identifiers. Link to requirements or ADRs where relevant, without duplicating their contents.

Each step has `pending`, `in-progress`, `awaiting-approval`, `approved`, `stale` or `blocked` status. Only a clear, explicit approval by the human after reviewing the checkpoint permits `approved`. Record approver, date (if available), reviewed artifact digest or Git revision and the relevant decisions. The agent must not invent identity or timestamps. A new approved step may incorporate earlier approved decisions but cannot override them without a change request.

Each material question record contains: ID, question, examples/alternatives considered, answer (verbatim or faithful summary, marked), decision IDs or unresolved status, and source references. For sources use title, author or owner, URL/path, version/revision, relevant section or source span, and limitations. Distinguish observed from reported and inferred facts. Keep records free of credentials, proprietary data not authorized for retention, and hidden reasoning.

## Relocate an existing module

When the user authorizes relocation, move the record and working artifacts together. Update active links and manifest paths. Preserve ontology IRIs, approval snapshot bytes and historical reports. Record the old and new paths, preserve any approved file that needs a path edit, and rerun the applicable checks from the new location.

## Resume and change control

1. Read the current state and every relevant approved decision, not just chat context.
2. Inspect referenced files and compare actual revisions/digests with recorded approval. Missing or changed inputs make affected approvals stale until reviewed. No assumption of approval from file presence.
3. For an edit, record the old meaning, proposed meaning, affected CQs/IRIs/artifacts and earliest affected step. Retain old versions in Git; do not reuse an IRI for a different referent. For breaking changes choose explicit deprecation or new identifiers with migration mapping.
4. Reopen the earliest affected gate. Mark dependent approvals and checks stale; preserve unaffected approvals only with documented impact reasoning. Resolve, check and reapprove affected steps in sequence. Re-run regression suite on the complete candidate before release.
5. The final gate identifies the release version, ontology IRI and version IRI, source revisions, approved artifact hashes, verification report and limitations. Do not tag/publish/merge unless authorized.

The validation script verifies artifacts, not human authority. It does not record approval, determine whether a human answered a question, or make a GitHub status trusted by itself. Use the existing factory baseline/approval mechanism when adopted.
