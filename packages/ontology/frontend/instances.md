# Representative instances for the standalone web frontend module

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 7 release candidate. [OWL ontology](ontology.ttl) · [Approved constraints](validation-reports/run-lE3seS/approved-constraints.txt) · [Validation manifest](validation.json) · [Pinned source index](fixtures/representative/source-evidence.json)

The graphs describe what the selected browser behavior can do. Each source span gives one-based inclusive lines at a pinned revision. The fixtures are populated manually from the checked source.

| Graph | Source and scope |
|---|---|
| [Narys workspace setup](fixtures/representative/narys.ttl) | Three files at Git commit `f262cd016389982f9e8426c2d16a8650f1e5fce7`. The path starts at the **Generate starting map** control when the setup form is available. The control, handler and request are exact to this revision. |
| [Native DOM setup](fixtures/representative/native-dom.ttl) | An independently authored [HTML form](fixtures/representative/source/native-dom/index.html), [native submit handler](fixtures/representative/source/native-dom/setup.mjs) and [configuration module](fixtures/representative/source/native-dom/config.mjs). The fixture revision hashes the path-sorted manifest. Each manifest line contains a file's SHA-256 digest, two spaces, and its relative path. |
| [Native DOM with destination withheld](fixtures/representative/native-dom-unresolved.ttl) | The same pinned revision and request IRI. Withhold `config.mjs` from the analysis and remove the resolved target and its evidence. The graph retains the handler, guard, invocation, method, written destination expression, and input. |

## Competency question answers

| Question | Narys | Native DOM |
|---|---|---|
| [CQ-017](queries/cq-017-interaction.rq) · What starts the browser path? | **Generate starting map** offers submission. The form receives `submit` and binds `(event) => configureArea(event, setup)`. The helper cancels default submission and tests that the input is a string with a non-empty trimmed value. The graph cites the button, binding and guard. | **Save project path** offers submission. The form's native `submit` listener binds `handleSetupSubmit`. That handler cancels default submission and tests the string and trimmed value. Both destination views return the same interaction and guard rows. |
| [CQ-018](queries/cq-018-requests.rq) · What can the browser send? | The accepted path follows `setup.onSubmit(input.trim())` into the mutation's `WorkspaceViewClient.setup(workspaceId, path)` call and reaches `fetch`. It can send `POST /api/workspaces/{workspaceId}/setup`, with the encoded workspace ID in the URL path and the trimmed repository path in JSON `path`. The false guard branch skips this request. | The accepted branch reaches the handler's `fetch(config.setupUrl, …)`. With the configuration present, the target is `POST /api/setup`. The JSON body uses `path: input.trim()`. The false guard branch skips this request. |
| [CQ-019](queries/cq-019-destination.rq) · What survives an unresolved target? | The pinned source establishes a root-relative pattern and its variable segment. An absolute host remains open. | With the configuration withheld, the **same request** retains its action, accepted path, `fetch` call site, `POST`, `config.setupUrl` expression, source revision and body input. Its state is `unresolved` and its resolved-destination edge is absent. |

For Narys, the false branch describes what happens when the form's application handler runs and the predicate fails. Availability rules and browser form validation can prevent the handler from running. The example covers the outbound request. Determining the receiving operation requires a later frontend–backend bridge.

## Reproduce the verification

Put the pinned Jena, ROBOT, HermiT, Node, and Java tools from the [existing offline toolchain](../sql_database/development.md#local-verification-tools) on the command path. Run from the repository root.

```bash
node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts \
  --manifest packages/ontology/frontend/validation.json --stage 7
node packages/ontology/frontend/fixtures/representative/verify-instances.mjs
```

The manifest checks all representative graphs and retains the Step 6 probes. The supplemental verifier checks nine exact [answer sets](fixtures/representative/expected-answers.json), the Narys continuation order, file and span digests, graph evidence coordinates, and the precise change when destination evidence is withheld. It syntax-checks the native JavaScript modules. HermiT checks non-entailment of the candidate destination edge in the partial graph by adding an explicit negative assertion. The same negative assertion contradicts the resolved graph and serves as a positive control.

## Release candidate review

| Criterion | Finding |
|---|---|
| Clarity | The control offering submission, the form that receives the event, and the bound callable are individually identifiable. |
| Coherence | The accepted and stopped paths use opposite guard values on distinct segments. The resolved and unresolved comparisons use the same request identity. |
| Extendibility | The same properties represent a framework callback and a native listener. A future adapter can supply evidence for other supported patterns. |
| Minimal encoding bias | The graph uses the same event, control flow and request concepts in both implementations. The source spans preserve the framework and language syntax. |
| Minimal commitment | The candidate uses the approved OWL and SHACL semantics. It leaves absolute host, receiving operation, execution and deployment behavior open where the source does not establish them. |

The ontology retains module IRI `urn:uuid:bf0a7a31-16f9-445d-bcf6-b2090557c9ce` and version IRI `urn:uuid:00f35e94-60ed-4e6b-bfcc-a5a8debde21b` (`0.1.0-draft.2`). The examples verify the approved model's ability to describe these paths. Automatic extraction, runtime behavior and coverage across other frontends require separate evidence.
