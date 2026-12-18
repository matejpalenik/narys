# Narys analysis worker

The worker claims durable jobs, acquires the pinned source, runs managed Codex extraction, binds the returned findings to the local structural model, and publishes admitted SIR. The web app enqueues jobs and reads the sealed snapshots. Both use `@narys/shared` for repository contracts and PostgreSQL storage and `@narys/semantic-model` for snapshot contracts and validation. [Source-first extraction](../../docs/extraction/README.md)

## Semantic capability admission

The worker can admit a proposed capability when a pinned entry has an executable body or a unique static path to a concrete implementation. Source analysis verifies the call targets and checks each citation against the specific relationship. The inspector shows the short source excerpts for each admitted implementation, and any unconfirmed parts appear as analysis gaps. The capability name and purpose supplied by Codex remain AI interpretations.

The search examines up to 16 call steps and 2,048 call sites for an entry and implementation pair. A citation must overlap code the callable can execute. A branch, case selector or operand that cannot execute provides no support. The worker follows supported aliases, directly observed arguments and simple local factory returns. It checks method declarations for overrides and follows writes through local object and array storage when it can establish their origins. Conflicting compiler contexts, replaced methods and unresolved inputs can leave the affected relationship unconfirmed.

Calling a generator creates an iterator. The worker looks for a direct `.next()` call, a `for…of` loop or a synchronous spread before it follows calls inside the generator. If a single step could stop at an earlier `yield`, the worker leaves that path unconfirmed. The inspector includes the source that establishes iteration or the receiver when required. This evidence describes a static source relationship.

Snapshots record the source binding policy as the `narys-source-binding` producer version. Version 2 uses these source checks. Version 1 identifies earlier admission, and the inspector reports an unrecorded or unavailable policy when applicable. Previously published snapshots retain their original contents and policy. Architecture comparisons across different analysis versions report incompatible inputs.

## Run locally

Set the worker values in `apps/narys/.env.local` and run the migrations from the repository root. Set `NARYS_MANAGED_EXTRACTION_ROOT` to the absolute path of the trusted Narys checkout and `NARYS_JENA_BIN` to the absolute path of the Apache Jena `bin` directory. [Environment template](../narys/.env.example) · [Application setup](../../README.md#run-the-application-starter)

```sh
pnpm db:migrate
pnpm worker
```

Run one cycle with `pnpm --filter @narys/worker once --local`.

### Incremental TypeScript analysis

A worker running in watch mode can reuse [body fragments](../../GLOSSARY.md#semantic-model-and-projection) from its last assembled structural draft for the same repository. The first cycle after a restart and each `once` process start with an empty cache. Workers do not exchange fragments. A missing or ineligible fragment runs through the ordinary analyzer.

For example, adding a file can resolve an import in an unchanged caller. The worker reuses the caller's local control flow only after it checks the file and local symbol dependencies. It resolves the call again in the new program. It also recomputes SQL effects, application contexts and gaps. Editing a file invalidates all its bodies. The [materialization design](../../docs/design/sir-materialization.md#incremental-materialization-with-draft4) describes retention and fallback.

The worker [admits the v1 assembly root and draft.4 export](../../docs/design/sir-materialization.md#native-admission-and-local-validation) as a pair. It checks structural assertions during the graph pass. During reconciliation it can reuse an unchanged subject's local validation only if the input record, facts and producer match the checked base and neither snapshot adds incoming statements for that subject. Source verification and producer reproduction run on every candidate. See the [schema and ontology checks](../../docs/design/sir-materialization.md#incremental-schema-and-ontology-validation) for the scope of validation reuse. The public store uses the draft.4 identity.

The worker applies the optimized Ajv plan to frozen drafts by default. It reuses identical support groups during a pass. Reusing the same term objects across revisions requires the assembly cache. Decoding and database reads use the original schema. The worker always stages the pinned ontology. It can reuse local [SHACL checks](../../docs/design/sir-materialization.md#shacl-focus-nodes) after a successful admission check in the same worker and repository. Jena sees the complete data graph and all global targets. The worker reports local shape and focus counts separately from the SPARQL query roster. A new worker, repository, ontology selection or toolchain invalidates prior results. A custom Jena installation can still run the full checks when its identity cannot be established. Use a JDK with the Java compiler module (Java 21 or later) and the standard Jena distribution for [graph reuse](../../docs/design/sir-materialization.md#reuse-the-validation-graph). The image includes the JDK. A JRE without the compiler module uses the separate Jena commands.

SHACL and all required queries share a private Java process. A worker can keep one graph for ten minutes between admissions. A different scope or validation policy requires a fresh graph. Budget for the Java heap alongside Node and PostgreSQL. Temporary disk must hold the name table and the changed triples. The first run writes every triple. The CLI fallback also writes a complete merged graph. The worker removes the temporary files after each attempt.

The optional [assembly cache](../../docs/design/sir-materialization.md#versioned-assembly) defaults to `off`. Set `NARYS_SIR_ASSEMBLY_CACHE=on` and restart the watch worker to also retain one bounded generation of local terms and pages across revisions. Body reuse works in either mode. A worker rechecks new references, evidence and contexts on every build. The cache confers no read or publication authority.

Each job still needs its own authorized inputs, findings, complete draft.4 assembly, validation and publication. Reuse does not change model spend limits, the worker lease or the evidence checks.

### Large initial analyses

The compiler and the admission checks work with the analysis graph in memory. Size the Node heap for the eligible source and allow separate memory for Jena and PostgreSQL. If Node reports a heap limit, set `NODE_OPTIONS=--max-old-space-size=<MiB>` in the worker process environment before startup. Check the available memory first. The ontology writer streams complete N-Triples in chunks, so the graph can exceed the size of one JavaScript string.

A job has a ten-minute lease. The worker renews its claim after structural analysis, after it reconciles findings with source evidence and before it publishes the admitted snapshot. For a new seal it renews after writing the canonical rows, then after writing indexes and retained excerpts before full readback. Both renewals use the transaction holding the job lock. A failed verification or completion rolls them back. Each renewal checks the workspace, revision, attempt, current token, queued state and expiry. A stopped worker leaves the job available after expiry. A worker that loses the lease cannot renew it or publish. If a single stage takes longer than the lease, investigate that stage before retrying. The next worker recovers the recorded session. Reopening the browser does not submit another analysis.

## Test the worker

Run `pnpm --filter @narys/worker test` from the repository root to run the worker unit tests. Root `pnpm test` also runs the Narys unit suite.

## Run in a container

Build the image from the repository root. It includes Node.js, Git, and Apache Jena.

```sh
docker build -f apps/worker/Dockerfile -t narys-worker:local .
```

Compose starts the worker after migrations and gives it the same `DATABASE_URL` and artifact volume as the web app. Configure the workspace, GitHub App installation, OpenAI model and API key, and managed extraction limit. The image sets the trusted release and Jena paths. [Compose services](../../compose.yaml)

## Cloudflare Workflows

A future Workflows entry point can coordinate retries and long-running steps. The current analysis needs Git subprocesses, Java for Jena, and a PostgreSQL connection. The analysis can run in a Linux container invoked by the workflow. Share the artifact store and PostgreSQL connection with the web process. [Cloudflare Workflows](https://developers.cloudflare.com/workflows/) · [Node.js compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/#non-functional-stub-modules) · [Cloudflare Containers](https://developers.cloudflare.com/containers/)
