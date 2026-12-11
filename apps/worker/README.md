# Narys analysis worker

The worker claims durable jobs, acquires the pinned source, runs managed Codex extraction, binds the returned findings to the local structural model, and publishes admitted SIR. The web app enqueues jobs and reads the sealed snapshots. Both use `@narys/shared` for repository contracts and PostgreSQL storage and `@narys/semantic-model` for snapshot contracts and validation. [Source-first extraction](../../docs/extraction/README.md)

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
