# Pinned examples for the auth–backend bridge

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 7 release candidate for CQ-030 through CQ-032. The authored facts describe what the pinned code can do. The decision scenarios illustrate source conditions. [Source evidence index](fixtures/representative/source-evidence.json) · [Approved questions](development.md#competency-questions)

## Narys workspace setup

The [complete graph](fixtures/representative/narys.ttl) pins the `@narys/app` setup `POST /api/workspaces/{workspaceId}/setup` to commit `f262cd016389982f9e8426c2d16a8650f1e5fce7`. The admitted route passes request headers into the session lookup. Its command invocation passes the session ID or null, workspace ID and configured repository ID. The command requests `configure` from the injected `WorkspaceAccess.authorize` implementation. The graph records one session handoff and one permission handoff on that selected path. [Route and early return](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/app/api/workspaces/%5BworkspaceId%5D/setup/route.ts#L11-L26) · [Source index](fixtures/representative/source-evidence.json)

The origin-rejected trace can reach the same lookup site and return HTTP `403` before invoking the configure command. The permission handoff on the admitted trace has one assessed invocation and four conditional auth records.

| Scenario | What the source prescribes |
|---|---|
| Missing or expired session | Deny for the session condition. |
| Active session, effective viewer role | Deny the `configure` request for the role condition. |
| Active session, assigned maintainer role | Allow when verification for the selected repository is fresh or succeeds when due. |
| Active session, bootstrap-eligible maintainer | Allow with the same repository verification requirement when no local role exists, the workspace is absent, and the linked GitHub account is eligible for bootstrap. |

The command requires an allow with the maintainer role before it can continue. The fixture records no actual login, grant, execution or setup result.

## Comparison cases

- The [withheld-binding graph](fixtures/representative/narys-unresolved.ttl) omits the concrete access implementation wiring span and the selected implementation binding from the command trace. It retains the operation, handler, session lookup, known arguments and unresolved permission call. The auth policy records stay independently inspectable.
- The [two-application graph](fixtures/representative/narys-two-app.ttl) adds an [authored comparison](fixtures/representative/source/other-setup.ts) with the same method, path and fixture revision as Narys. Its separately registered handler returns `204` in the selected path. The source index labels this control as authored and checks its file separately from the pinned Git content. The Narys gate stays attached to the Narys path alone.

## Expected answers

| Question | Exact acceptance boundary |
|---|---|
| CQ-030 | Return the Narys registration, `POST` handler and precisely the admitted lookup and permission assessments. Verify their call sites, target identities, forwarded context and complete asserted evidence roles. |
| CQ-031 | The origin-rejected path has precisely the lookup assessment and the guarded `403`. The admitted permission assessment links the four selected conditional records with the exact outcomes and conditions above. |
| CQ-032 | The withheld graph retains the same operation, handler, lookup and permission call site with an unresolved assessment and zero gate links. In the two-app graph, the investigated gate remains attached to the verified Narys path. The second app owns a separately navigable operation and trace. |

## Reproduce verification

Run from the repository root with the approved ROBOT, HermiT, Jena and Node toolchain on the command path. The manifest checks the composed ontology, SHACL, three representative graphs, the synthetic controls and six competency ASK tests. The supplemental verifier checks exact assessments, decisions and evidence, zero join findings, scoped standalone shape and integrity checks, and retained release answers from both owners. It also checks that the unresolved graph is logically consistent with an explicit negative gate relation, and that the same negative relation contradicts the resolved graph. A wrong-app mutation passes the local bridge shapes and fails the operation-context join.

```bash
node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts \
  --manifest packages/ontology/auth_backend_bridge/validation.json --stage 7
node packages/ontology/auth_backend_bridge/fixtures/representative/verify-instances.mjs
```

The evidence index checks exact file bytes and claim markers. Human source review determines whether these ranges support control flow, call binding and data flow. Automatic extraction and production integration are outside this release candidate.
