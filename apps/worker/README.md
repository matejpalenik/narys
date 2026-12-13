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
