# Representative instances for the standalone backend module

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 7 release candidate. [Domain ontology](ontology.ttl) · [Approved constraints](validation-reports/run-rOKlF2/approved-constraints.txt) · [Validation manifest](validation.json) · [Pinned source index](fixtures/representative/source-evidence.json).

The examples are authored Flask and Fastify applications. Their graphs were populated from the pinned fixture source. Runtime checks exercise the complete fixtures separately. The graphs describe the code paths supported by the selected source. They contain no runtime observations.

| Graph | What it exercises |
|---|---|
| [Flask](fixtures/representative/flask.ttl) | One blueprint declares GET and POST at `/files`. The application registers it under `/api` and `/v2`. On the accepted POST path the handler calls `insert_file` directly. |
| [Flask with files withheld](fixtures/representative/flask-partial.ttl) | Withhold `app.py` and `storage.py`. Keep the two route declarations, local `/files` fragments, local handler bindings, missing-filename branch, and `insert_file` call site. The mounted operations and concrete storage binding are unresolved. |
| [Fastify](fixtures/representative/fastify.ttl) | The same route plugin serves two application contexts at `/api`. Both handlers call `service.create`, which calls `this.repository.save`. The storage implementation writes data. The implementation in `logging-repository.mjs` has the same `FileRepository.save` name and logs the request. |
| [Fastify with the storage file withheld](fixtures/representative/fastify-partial.ttl) | Withhold `repository.mjs`. Retain both applications, their mounted routes, the service binding, the written call to `this.repository.save`, and the separately supported logger binding. The storage-side implementation and handoff remain unresolved. |

The [source evidence index](fixtures/representative/source-evidence.json) pins eight files by SHA-256. A revision digest hashes their sorted `SHA-256`, two spaces, relative filename, and newline records. Graph evidence IRIs identify one-based inclusive file spans and their pinned revision. The index also records the exact text at each span and the withheld files for each partial graph. Partial graphs reuse the full source revision and retain only supported facts, with separate unresolved-detail annotations.

## Competency question answers

| Question | Flask | Fastify |
|---|---|---|
| [CQ-013](queries/cq-013-operations.rq) · Which operations and handlers are registered? | Exactly `GET` and `POST` at both `/api/files` and `/v2/files` in the fixture application. GET binds `list_files`. POST binds `create_file`. The two registrations point to the same blueprint declarations. | Exactly `GET` and `POST` at `/api/files` in each of two independently identified applications. GET binds `listFiles`. POST binds `createFile`. The registration evidence distinguishes the two application contexts. |
| [CQ-014](queries/cq-014-guards.rq) · What determines the outcome? | The body supplies `filename`. `not filename` being true leads to `400` without a creation call. The other branch can call storage and reach `201`. | `!filename` being true leads to `400` without calling the service. The other branch goes through the service and can reach `201`. Both complete Fastify contexts declare that response. |
| [CQ-015](queries/cq-015-call-traces.rq) · Where is the data-access handoff? | On the accepted path, `insert_file` is the first relevant call. Its binding points to `storage.py`, where the callable writes data. The GET path is response-only. | The ordered calls are `service.create` then `this.repository.save`. The storage context has a handoff at the second call. The logging context resolves the same written call to a different source identity and has no supported handoff. |
| [CQ-016](queries/cq-016-unresolved.rq) · What stays visible with incomplete evidence? | Withheld application source leaves both `/files` declarations but zero mounted operation links. Withheld storage source leaves the call site and `insert_file` text, with no concrete binding or handoff. | Withheld repository source leaves mounted operations, the service binding and the `this.repository.save` call. Only the storage-side binding and handoff are withheld. The independent logging call still resolves. |

The [exact expected results](fixtures/representative/expected-answers.json) include registration and handler identities, input and response spans, immediate call continuations, implementation bindings, and the complete unresolved result sets. They also pin the reviewed source spans for the important bindings and handoffs. The fixture scope includes explicitly declared GET and POST operations. Flask's automatic HEAD and OPTIONS handling and static-file routes are outside that answer set.

## Reproduce the verification

From the repository root, put the pinned Jena, ROBOT, HermiT, Node, and Java tools from the [development record](development.md#local-verification-tools) on the command path.

```bash
node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts \
  --manifest packages/ontology/backend/validation.json --stage 7
node packages/ontology/backend/fixtures/representative/verify-instances.mjs
```

The manifest checks all four representative graphs and retains the resolved, legal partial, and intentionally invalid Stage 6 probes. The supplemental verifier checks all four exact result sets on each representative graph, including empty sets, and executes the relationship integrity query. It checks the source bytes and spans, the withheld-evidence subsets, and mutations that alter a mount or invent a persistence handoff. Explicit HermiT probes test non-entailment of the omitted links, with contradiction of a supported handoff as a control.

For runtime checks, install the two framework versions in a temporary directory. Node 26 supplies `node:sqlite` and Python 3.14 supplies `sqlite3`. The test client and injected requests exercise the routes without opening an HTTP listener. The fixture source and project dependencies remain separate. [Flask 3.1.2](https://pypi.org/project/Flask/3.1.2/) · [Fastify 5.6.2](https://github.com/fastify/fastify/releases/tag/v5.6.2)

```bash
backend_deps=$(mktemp -d)
python3 -m pip install --only-binary=:all: --target "$backend_deps/python" Flask==3.1.2
npm install --prefix "$backend_deps" --ignore-scripts --no-audit --no-fund --save-exact fastify@5.6.2
BACKEND_FIXTURE_DEPS="$backend_deps" bash packages/ontology/backend/fixtures/representative/verify-frameworks.sh
```

## Release candidate review

| Criterion | Review finding |
|---|---|
| Clarity | Route identity, handler choice, call site, target binding, and supported persistence remain separately inspectable. |
| Coherence | The complete graphs distinguish mutually exclusive guard branches. The partial graphs keep only the source claims in scope and leave unsupported edges absent. |
| Extendibility | The same behavior relationships describe a direct Flask call, a Fastify service, and a logging delegate. Future protocol work can test whether it can reuse those relationships. |
| Minimal encoding bias | The entry points use a common vocabulary for Flask decorators and Fastify route registrations. Pinned file spans preserve each framework's source syntax. |
| Minimal ontological commitment | The examples retain the approved class, relationship, and shape semantics. Their names and control-flow structure establish facts in these fixtures. SQL table identity and architectural pattern classification remain separate. |

The release candidate retains module IRI `urn:uuid:afe383bb-3b53-454b-b858-20fa1ce43349`, version IRI `urn:uuid:bff25178-6e00-4c49-a245-523dd5ba2ec5`, and the approved `0.1.0-draft.2` ontology bytes. The two apps exercise the standalone model. Automatic source extraction, production integration, larger codebases, and other protocols require separate validation.
