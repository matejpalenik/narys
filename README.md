# Narys

Open [TaskBoard · Expand in place](http://127.0.0.1:6006/?path=/story/narys-journeys-taskboard--expand-in-place) and expand **Backend**. The three operations connect to Frontend, Authentication and Database. Follow [Retrieve project tasks](http://127.0.0.1:6006/?path=/story/narys-journeys-taskboard--expand-in-place&args=start:retrieve) from top to bottom. At **Session missing?**, **Yes** goes right to **Return 401 Unauthorized**. **No** continues to the access check. The 403 return also ends the request. Expand **List tasks and return JSON** to see how the query loads and maps tasks.

Select a decision to inspect its condition. Select **Yes** or **No** on the canvas to highlight the path. A chevron on the label opens the different ways to reach the same step. Try **No** on the [save decision](http://127.0.0.1:6006/iframe.html?viewMode=story&id=narys-journeys-taskboard--expand-in-place&args=start:save). Select one path to focus it, or select the label again to collapse the paths. Open **Source** to inspect the destination, or use the file link in the header to inspect the decision. Press Escape to clear the path, then again to close the inspector. Pan to follow a long branch, use **Fit canvas** for orientation or **Reset** for the overview.

Open [TaskBoard · Workflow access](http://127.0.0.1:6006/?path=/story/narys-journeys-taskboard-investigation--workflow-access) and choose **GET**, **POST** or **PATCH**. Select **tasks UPDATE** in PATCH to inspect the save condition, the call that issues the update and the SQL definition. You can also follow **Show callers** from [Change project access](http://127.0.0.1:6006/?path=/story/narys-journeys-taskboard-investigation--change-project-access), open a caller and choose **Show data access**. Try the same investigation in [Warehouse · Workflow](http://127.0.0.1:6006/?path=/story/narys-journeys-sql-access--warehouse-workflow). The [workflow query](packages/projection/README.md#trace-a-workflow-to-its-possible-data-access) shows possible paths. No runtime execution or commit is implied.

Open [TaskBoard · Table access](http://127.0.0.1:6006/?path=/story/narys-journeys-taskboard-investigation--table-access). Select a table in **Database** to see its possible reads and writes. Choose **Show statements**, then select **UPDATE** to inspect the exact SQL. Use **Back to system** to restore the previous selection. The [Warehouse example](http://127.0.0.1:6006/?path=/story/narys-journeys-sql-access--warehouse) uses the same lookup on a separate TypeScript project. It includes a join that the analyser leaves unresolved. Run `pnpm --filter @narys/storybook verify:sql-access` to check the source, projections and inspector. [Supported SQL and limits](packages/projection/README.md#find-possible-reads-and-writes)

The [TaskBoard questions study](http://127.0.0.1:6006/?path=/story/narys-journeys-taskboard-questions--system) uses the same recorded map and a set of authored questions. Follow **Requests** to **Save rule** to see how a dry run skips the save. In [Validation](http://127.0.0.1:6006/?path=/story/narys-journeys-taskboard-questions--validation), follow the supported paths to **Return 400 Bad Request** or creation. Select **Compare earlier analysis** to see the old gap on the same source. Only that comparison offers **Show inferred paths**. Those arrows are illustrative. **Verified excerpt** applies to the selected source bytes. The [Figma study](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=207-7876) shows the same distinction. The study is a Storybook prototype. Its questions and suggested paths are outside the SIR.

In the [PATCH loop](http://127.0.0.1:6006/?path=/story/narys-journeys-taskboard--expand-in-place&args=start:expanded), follow **Continue with next operation** back to the loop header. Expand **Select operation type** to compare the two cases. The projection includes an unmatched case. The HTTP handler accepts only `COMPLETE` and `REOPEN`. When the loop ends, the service saves changes only if it processed at least one operation and the command is not a dry run. Both paths lead to the result.

The [fixture](apps/storybook/fixtures/taskboard/map.generated.ts) combines recorded projection scopes from one pinned SIR. Solid arrows show projected steps and branches. Dashed arrows inside the loop show repetition and the unmatched case. The [POST handler](http://127.0.0.1:6006/?path=/story/narys-journeys-taskboard--expand-in-place&args=start:create) and both access helpers now use projected transitions. Each body retains the complete transition inventory for its scene. **Exceptions hidden** identifies a simplified view. **Partial flow** marks an analysis limitation, for example iterator cleanup in the service. An operation dependency or a possible write alone cannot establish that a transaction committed.

Connections between components summarize requests, call sites or dependencies at the nearest visible nodes. The storage labels describe possible repository calls. The source does not establish that a database operation ran. The inspector checks the scene, result and selected record before it shows source. The [original Figma exploration](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=188-931) shows the earlier interaction.

**Understand the software your agents build.**

Narys is an open-source architectural intelligence platform designed to reduce cognitive and intent debt in AI-driven software development.

It builds a living representation of your software from repository evidence, follows architectural changes as they merge, and helps you understand what changed, how the system works, and why decisions were made.

Narys is designed for individual developers and engineering teams working with coding agents, whether those agents operate locally, alongside developers, or autonomously in the cloud.

[Product vision](#why-narys) · [How it works](#how-narys-works) · [Getting started](#getting-started) · [Architecture](ARCHITECTURE.md) · [Contributing](#contributing)

> **Development status**
> The [private workspace](docs/extraction/architecture-overview.md#open-the-signed-in-workspace) supports GitHub selection, background analysis and architecture browsing with the scoped PostgreSQL reader. Storybook uses the same overview canvas with local snapshot exports.

## Why Narys?

AI coding agents are changing the economics of software development.

Developers can delegate implementation, run multiple agents in parallel, and deliver increasingly complex software with less manual effort. But the ability to produce software faster does not necessarily mean that humans understand it better.

As agents introduce new components, move responsibilities, change dependencies, and make implementation decisions, the developer's mental model can become increasingly disconnected from the software itself.

This creates two problems.

### Cognitive debt

Cognitive debt is the growing gap between what software actually does and what the people responsible for it understand.

It manifests when:

- Developers struggle to explain how their own software works.
- Architectural changes accumulate faster than documentation can be maintained.
- Engineers repeatedly investigate the same code to recover lost context.
- Teams become uncertain about the consequences of modifying an existing component.
- Agent-generated implementations are merged without a shared understanding of their architectural effects.

### Intent debt

Intent debt accumulates when the goals, constraints, and reasons behind software decisions become missing, stale, or disconnected from the implementation.

Code can explain how something was implemented. It does not always explain why that implementation was chosen.

Important decisions may be distributed across GitHub issues, pull requests, architecture decision records, agent conversations, and informal discussions.

As software evolves, recovering that context becomes increasingly expensive.

### The Narys approach

Narys aims to keep human understanding connected to the software as it changes.

Instead of requiring developers to manually maintain architectural diagrams or repeatedly ask coding agents to explain their codebase, Narys maintains a repository-derived architectural representation with traceable evidence.

**The objective is not to generate more documentation. It is to help developers maintain an accurate, usable mental model of their software.**

## What Narys is building

The Narys experience is organized around four fundamental developer questions.

| Question | Capability |
| --- | --- |
| What have we built? | Explore the current architecture of the software. |
| What has changed? | Inspect architectural changes between repository revisions. |
| How does it work? | Explore components, implementation relationships, and execution flows. |
| Why was it built this way? | Recover recorded rationale, decisions, and supporting evidence. |

These capabilities converge in a single architectural workspace.

### Living architecture

Narys generates an architectural map of a selected repository area and keeps it updated as architectural changes are merged.

The map represents components, responsibilities, interfaces, dependencies, and relevant interactions.

Each published revision remains associated with the repository evidence that supports it.

### Architectural change intelligence

A traditional code diff shows which lines changed.

Narys aims to explain what those changes mean for the architecture.

For example, a pull request might:

- Introduce a new application component.
- Move a responsibility between existing components.
- Change an interface or dependency.
- Introduce an asynchronous processing path.
- Replace an implementation behind an existing abstraction.

Narys identifies supported architectural changes and presents them in the context of the surrounding software.

### Progressive architectural exploration

The architectural explorer is being designed around the principles of the [C4 model](https://c4model.com/).

Developers should be able to move from a high-level understanding of the system towards the implementation details relevant to their current question.

```mermaid
flowchart TD
    A["System context<br/>Users, systems and boundaries"]
    B["Containers<br/>Applications, services and data stores"]
    C["Components<br/>Responsibilities and dependencies"]
    D["Implementation<br/>Classes, interfaces and functions"]
    E["Source evidence<br/>Repository files and revisions"]

    A --> B
    B --> C
    C --> D
    D --> E
```

Not every system requires every level of abstraction. The goal is to reveal complexity progressively rather than expose the entire codebase as a single dependency graph.

Detailed architectural drill-down is a proposed V1 experience. The [Projection Engine](packages/projection/README.md) provides the views for the next implementation.

### Execution flows

Narys is exploring animated architectural flows that help developers understand how software behaves.

An execution flow may illustrate a request moving through an API, a message being consumed by a worker, or data being retrieved from a database.

Animations communicate behaviour supported by the available source evidence. They do not represent live execution unless independently sourced runtime evidence is available.

### Intent and evidence

Architectural observations should be traceable to their source.

Narys connects changes to relevant evidence, including:

- Repository files at identifiable revisions.
- Pull requests and commit records.
- GitHub issues.
- Available architecture decision records and documented rationale.
- Deployment records, when available.

When the available evidence does not establish a claim, Narys makes that uncertainty visible.

## An example

Consider a payment system where the Checkout application initially retries failed payment requests directly.

An agent introduces a change that moves payment retry handling into a background worker.

The resulting architecture might look like this:

```mermaid
flowchart LR
    Checkout["Checkout"]
    API["Payments API"]
    Queue["Payment jobs"]
    Worker["Payments Worker"]

    Checkout -->|Authorize payment| API
    Checkout -.->|Queue failed attempt| Queue
    Queue -.->|Payment retry job| Worker
    Worker -->|Retry payment| API

    classDef changed fill:#e8f0ff,stroke:#0f62fe,color:#161616
    class Worker changed
```

Instead of reconstructing the architectural consequences from the entire pull request, a developer should be able to open Narys and understand:

| Observation | Explanation |
| --- | --- |
| Architectural change | Payments Worker now handles queued payment retries. |
| Affected behaviour | Checkout can queue failed payment attempts for background processing. |
| Recorded intent | Move retry processing away from the original request path. |
| Source evidence | Worker registration, retry handler, and queue publication at the merged revision. |
| Unconfirmed behaviour | Whether Checkout can still retry directly. |
| Deployment | Unconfirmed unless independently established. |

The developer can compare the previous and current architecture, inspect the affected components, and follow the evidence back to the source code.

This is a synthetic example used in the Narys design prototypes.

## How Narys works

The planned V1 workflow consists of five steps.

```mermaid
flowchart TD
    A["Connect a GitHub repository"]
    B["Select an area of the software"]
    C["Generate the initial architecture"]
    D["Observe merged pull requests"]
    E["Analyze architecture changes"]
    F["Publish supported observations"]
    G["Explore architecture, changes and evidence"]

    A --> B --> C --> D --> E --> F --> G
    F --> D
```

### 1. Connect a repository

A maintainer connects an existing GitHub repository and selects the branch to track.

### 2. Select an area

The maintainer selects a file, folder, or describes the part of the software they want to understand.

Narys follows relevant source relationships beyond the initial selection when necessary.

### 3. Establish the starting architecture

Narys analyzes repository evidence at an identified commit and automatically publishes the starting map.

The developer does not need to construct or maintain the diagram manually.

### 4. Follow architectural changes

When a pull request merges, Narys analyzes the relevant repository changes and evaluates their architectural consequences.

The workspace publishes supported observations and retains earlier revisions for comparison.

### 5. Explore and understand

Developers inspect the architecture, review recent changes, recover recorded rationale, and examine the evidence supporting individual claims.

The analysis continues independently of whether the developer has the workspace open.

## Designed for AI-driven software development

Narys is independent of specific coding-agent providers and development environments.

| Development model | How Narys fits |
| --- | --- |
| Individual developer with a local coding agent | Understand the architecture as delegated changes accumulate. |
| Developer running multiple agents | Recover a coherent view of changes introduced across parallel work. |
| Engineering team using coding agents | Maintain shared architectural understanding across contributors. |
| Autonomous software factory | Inspect architectural consequences as independently executed work is integrated. |
| Conventional software development | Follow architectural changes introduced by human contributors. |

For V1, GitHub is the common integration boundary.

Narys follows architecture-changing merges regardless of whether the work was performed by a person or an agent.

Direct integration with coding-agent sessions and execution environments is a longer-term opportunity, not a prerequisite for the initial product.

## How we represent uncertainty

Software architecture cannot always be established conclusively from repository evidence.

Narys is designed to preserve these distinctions rather than present every generated observation as an established fact.

| Evidence state | Meaning |
| --- | --- |
| Supported by source | Available source evidence supports the architectural claim at an identified revision. |
| Unconfirmed | Available evidence is insufficient to establish the claim. |
| Possible divergence | Repository evidence conflicts with a stated architectural change. |
| Documented intent | A recorded source explains the reason for a decision or change. |
| Missing rationale | The available records do not explain why a change was made. |
| Confirmed deployment | Separate evidence establishes deployment of a relevant revision to an identified environment. |

A merged pull request does not establish deployment.

A source-code relationship does not establish runtime execution.

A documented performance objective does not establish improved performance.

These distinctions are fundamental to the Narys design.

## V1 scope

The initial release focuses on one recurring problem: helping developers keep up with architectural changes as software evolves.

| Capability | V1 scope |
| --- | --- |
| Repository integration | GitHub |
| Analysis scope | One selected area of one repository per pilot |
| Starting architecture | Automatically generated |
| Change detection | Architecture-changing merged pull requests |
| Merge coverage | Human and agent contributions |
| Architectural comparison | Before and after repository revisions |
| Source evidence | Revision-pinned repository references |
| Intent | Existing rationale records and explicit missing-rationale states |
| Deployment | Independently sourced deployment evidence |
| Hosting | Self-hosted |
| Model providers | Team-configured hosted or local models |
| Workspace publication | Opt-in public, read-only access for eligible public repositories |

Progressive architectural navigation, implementation visualization, and illustrative execution flows are being explored as part of the V1 experience design.

The first release does not aim to provide exhaustive repository-wide analysis, live agent monitoring, agent orchestration, runtime observability, or automated architecture enforcement.

Standalone behaviour changes that do not affect the architecture are outside the initial change-tracking scope.

Approved engineering issues define requirements for new changes. The [archived V1 specification](https://github.com/matejpalenik/narys/blob/f3d9f34d5fd19379c7978f4c8a8857849a4cc5e9/SPEC.md) records the earlier release baseline and its conformance cases.

## Architecture

Narys is designed as a self-hosted application with a small operational footprint.

The V1 deployment builds the Next.js app and the Node.js analysis worker as separate images from the same TypeScript monorepo. They share one PostgreSQL database and a repository artifact directory. The worker submits source investigations to managed Codex and checks the findings locally before publishing the canonical software model. [Worker setup](apps/worker/README.md)

```mermaid
flowchart LR
    Engineer["Developer"]

    subgraph Narys["Narys installation"]
        Web["Web application<br/>Next.js + React"]
        Worker["Analysis worker<br/>Node.js, Git, and Apache Jena"]
        Store[("Architecture and evidence<br/>PostgreSQL 19 + pgvector")]

        Web --> Store
        Worker --> Store
    end

    GitHub["GitHub"]
    Model["Managed Codex"]

    Engineer --> Web
    GitHub -->|Merge and branch events| Web
    Worker -->|Repository evidence| GitHub
    Worker -->|Bounded analysis request| Model
```

| Layer | Technology |
| --- | --- |
| Application | TypeScript, Next.js |
| Frontend | Next.js, React, shadcn/ui and UI SDK Lyra |
| Design system | Narys Design System, shadcn/ui with UI SDK Lyra, Storybook |
| Background analysis | Node.js |
| Persistence | PostgreSQL 19, pgvector 0.8.7, Drizzle ORM, `pg`, Drizzle Kit migrations |
| Inference | Managed Codex sessions via the OpenAI SDK |
| Authentication | Better Auth on Next.js with its Drizzle adapter |
| Validation | Zod at application boundaries |
| Tests | Vitest and Playwright Test |
| Deployment | Docker Compose |

The architecture is deliberately constrained for V1. Additional infrastructure should be introduced only when justified by demonstrated requirements.

See [ARCHITECTURE.md](ARCHITECTURE.md) and the [architecture decision records](docs/adr/) for the system design and its rationale.

## Data ownership and privacy

Narys is designed to operate within the team's own environment.

The planned V1 data boundary includes:

- Repository-scoped, read-only GitHub App access.
- Operator-controlled model selection.
- Support for team-hosted local inference through Ollama.
- No automatic fallback from a configured local inference route to a hosted model.
- Private workspaces by default.
- Explicit authorization for public workspace publication.

Repository evidence is sent to the configured analysis destination. Teams choosing a hosted model provider should consider the provider's data-handling terms.

See [ADR-0021](docs/adr/adr-0021-direct-model-inference.md), [ADR-0012](docs/adr/adr-0012-github-repository-access.md), and [ADR-0017](docs/adr/adr-0017-workspace-publication.md) for the corresponding design decisions.

## Getting started

### Run the application starter

Use Docker Compose, Node.js from [`.node-version`](.node-version), and the pnpm version in [`package.json`](package.json).

```bash
pnpm install --frozen-lockfile
cp apps/narys/.env.example apps/narys/.env.local
docker compose up -d --wait db
```

Set `DATABASE_URL` in `apps/narys/.env.local` to the `narys` database on `127.0.0.1` and the published Compose port. Use the local role and development password from [Compose](compose.yaml). Set `NARYS_POSTGRES_PORT` before starting Compose if the default port `5432` is in use.

Fill in `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` for your GitHub App. Give the app read-only access to email addresses and register `http://localhost:3000/api/auth/callback/github` as its user authorization callback. Generate `BETTER_AUTH_SECRET` with `openssl rand -base64 32`. Set `BETTER_AUTH_URL` to the origin you will open in the browser.

```bash
pnpm db:migrate
pnpm dev
```

Open [Narys on localhost](http://localhost:3000). Next.js loads the local dotenv files and checks PostgreSQL before serving requests. With scoped reads off, the shell supports sign-in and sign-out. To enable the picker and map, follow the [private workspace instructions](docs/extraction/architecture-overview.md#open-the-signed-in-workspace). Before switching an existing installation, use the [database operations and cutover guide](docs/how-to/postgresql.md).

Create the test database once on your local Compose cluster.

```bash
docker compose exec -T db createdb -U narys narys_test
```

Set `NARYS_TEST_DATABASE_URL` in the shell to the `narys_test` database on `127.0.0.1` and the explicit published port. Use the same local role. The integration and browser suites generate separate databases for their own fixtures.

| Root command | What it runs |
| --- | --- |
| `pnpm test` | Vitest unit tests |
| `pnpm test:integration` | Vitest tests against isolated PostgreSQL databases with pgvector and Better Auth |
| `pnpm eval:self-test` | Run the extraction evaluation harness offline |
| `pnpm eval:validate` | Validate evaluation case registration |
| `pnpm test:browser:install` | Install Chromium for Playwright |
| `pnpm test:browser` | Build and exercise the starter in Chromium with isolated PostgreSQL and a GitHub authorization fixture |
| `pnpm build` | Next.js production build |
| `pnpm lint`, `pnpm typecheck`, `pnpm check:boundaries`, `pnpm format:check` | Source quality checks used by CI |

Use the [evaluation harness guide](apps/evals/README.md) to plan extraction evaluations, replay saved results, and compare variants.

The authentication starter exercises GitHub sign-in initiation and session storage. Workspace authorization and analysis are covered by the first operational slice. [Epic #1](https://github.com/matejpalenik/narys/issues/1)

The [verify workflow](.github/workflows/verify.yml) runs on pull requests targeting `main` and pushes to `main`. It uses read-only permissions and test fixtures. The future public workspace processes verified merges to `main` through the GitHub App and worker, with inference credentials available only to that worker.

### Run the worker for configured repositories

Grant the GitHub App installation read access to Contents for the repositories you want to analyze. Set the worker values in the environment template, then start the app and run `pnpm worker` in a separate terminal. The worker loads `apps/narys/.env.local` when present. [Environment template](apps/narys/.env.example) · [Worker setup](apps/worker/README.md)

Sign in as an eligible maintainer, choose a repository and branch and select **Build architecture map**. Once the worker publishes a verified snapshot, the workspace opens the map. **Modules** shows indexed source when higher-level boundaries are unknown. The [browser suite](apps/narys/tests/browser) covers the picker, background work, overview navigation and access checks with an isolated GitHub service.

#### Export an ingested revision

The worker publishes the model to PostgreSQL. Check the jobs for the commit you selected. With the local Compose database, run this from the repository root.

```sh
docker compose exec -T db psql -U narys -d narys \
  -c "SELECT revision_identifier, state, failure, snapshot_id FROM sir_worker_job ORDER BY created_at DESC;"
```

Once that revision is `complete`, set `REVISION` to its full commit SHA and run the export. An existing output file is preserved.

```sh
pnpm --filter @narys/app sir:export --revision "$REVISION" --output "$PWD/narys.sir.json"
```

The command uses the configured database and workspace from `apps/narys/.env.local`. It reads the exact sealed snapshot and checks its schema and digest. The JSON contains the canonical records, associations, evidence references, coverage and provenance. Account data and source artifacts stay in their configured stores.

#### Configure analysis scope

Commit `narys.toml` at the repository root to select project folders. Each folder is searched recursively. For example, this configuration searches for supported projects under `apps/`.

```toml
projects = ["apps/"]
```

Omit `projects` to discover projects across the repository. An empty list selects no projects. Required first-party dependencies outside the selected folders can provide local compiler context. Hosted extraction receives the source selected for the pinned analysis.

Commit a `.narysignore` file at the repository root to exclude paths from analysis using `.gitignore` patterns. Its exclusions apply to configured projects and compiler context. Narys selects `apps/narys`, `apps/worker`, `packages/projection`, `packages/shared`, `packages/semantic-model`, and `packages/ui`. Its exclusions cover Storybook and the projection and semantic-model reference fixtures.

```gitignore
/apps/storybook/
```

The worker reads both policy files from the exact revision it analyzes. It verifies source against that revision before publishing a canonical snapshot.

### Run the UI catalog

```bash
pnpm install --frozen-lockfile
pnpm --filter @narys/storybook dev
```

Open [http://localhost:6006](http://localhost:6006) in your browser.

The [catalog](apps/storybook/.storybook/main.ts) includes the design foundations, shared controls, canvas components and patterns, Better Auth UI, sidebar-07 and the app shell. Better Auth examples use local fixtures. Their presence does not enable these features in the app. The [design index](http://127.0.0.1:6006/?path=/story/narys-foundations--design-index) links the catalog to the corresponding Figma designs.

Use **Figma ↗** in the Storybook toolbar to open a matching design. The [Figma overview](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=110-27) and review boards link back to local stories. Update the [node inventory](apps/storybook/.storybook/figma.json) whenever a visible story changes. The static build checks the story IDs against that file. Check the target nodes in Figma after design edits.

Open the [architecture node](http://127.0.0.1:6006/?path=/story/narys-components-architecture-node--default) or compare [both themes in Figma](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=117-536). Use Tab to focus the node and Space or Enter to select it. Compare **Default** and **Scope Reference** to see how the same Frontend record appears in two scopes. The examples use one revision, so they show no change indicators.

Open [Architecture Edge](http://127.0.0.1:6006/?path=/story/narys-components-architecture-edge--dependency) or [compare the eight examples in Figma](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=134-1008). The arrow points to the target. Click the path or its label, or use Tab and Enter to select it. Press Escape while the edge has focus to clear the selection. The handles are read-only. In **Dense Exception**, selection reveals the label. In **Aggregate**, the count refers to distinct call sites in the source. It cannot tell you how often the calls ran.

Open [Inline Expansion](http://127.0.0.1:6006/?path=/story/narys-components-architecture-group--inline-expansion) or [compare the groups in Figma](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=141-1013). Expand **Request task operations** and then **Await application service**. The nested invocation is the call site. Following its target would open a separate scope. Select the call site, then collapse the inner group. Selection returns to the enclosing action. In [Siblings](http://127.0.0.1:6006/?path=/story/narys-components-architecture-group--siblings), all three members have the same parent. Their order on screen does not imply execution order.

Open [Viewport Controls](http://127.0.0.1:6006/?path=/story/narys-components-viewport-controls--nested-group) or [compare the five examples in Figma](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=147-61). Drag the background to pan, then use **Zoom in** and **Fit canvas**. The selected invocation stays selected. Tab into the toolbar, use Left and Right to move between actions, and press Enter or Space to activate one. The percentage follows the current React Flow zoom.

Open [Source Evidence](http://127.0.0.1:6006/?path=/story/narys-components-source-evidence--invocation) or [compare the seven examples in Figma](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=154-173). **Details** shows the fixture revision and the file digest. The GitHub action opens a separate, pinned copy of the file at line 88. Verification confirms the excerpt. The saved analysis found a declaration and could not establish which implementation the call uses or whether it ran.

Open [Contextual Inspection](http://127.0.0.1:6006/?path=/story/narys-patterns-contextual-inspection--selected) or [compare the six states in Figma](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=165-499). Choose **Inspect source** to see line 88. Select **Continue with next operation** to switch to line 71. Press Escape inside the inspector to close it and keep your selection and zoom. Both nodes come from one TaskBoard scene. Three additional Projection Engine reads supply the second node’s inspection. The loading and retry stories simulate a delay and a failed request.

Open [Architecture Exploration](http://127.0.0.1:6006/?path=/story/narys-journeys-architecture-exploration--task-update) or [review the four starting points in Figma](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=177-2188). Choose **Open Backend operations** and follow **Apply task operations** to the PATCH handler. Inspect its source, then open the body. Expand the two enclosing actions and follow the service call. Expand **Changes to persist?**, **Persist changed tasks** and **Await persistence** to inspect **Save changed tasks** at line 88. The source shows a call to a declared method. It cannot establish that the call ran or that the data changed.

Use **Back** for one step or choose a scope in the path above the canvas. Select an expanded group to collapse it. The node count shows how much of the current projected view is visible. The **start** control opens TaskBoard, the PATCH handler, the service call or the save call directly.

Run `pnpm --filter @narys/storybook verify:taskboard` to replay the [pinned SIR and expected results](apps/storybook/fixtures/taskboard) through the Projection Engine. The [journey generator](apps/storybook/scripts/generate-scoped-taskboard-journey.mts) checks four example nodes, seven connections, four group views and three verified source spans. It resolves both endpoints of each edge in the same scene and checks each inline action against a recorded destination. The [ten-step exploration](apps/storybook/fixtures/taskboard/exploration.generated.ts) uses three additional projections and three additional reads to inspect the save call in its own scene. Verification also covers missing and mismatched source bytes. The [size-limit example](apps/storybook/scripts/source-examples.mts) uses a separate synthetic module because all TaskBoard excerpts fit the response limit. Storybook needs no external database. Verification runs the real handlers against isolated in-memory SQLite. It also replays the [archived snapshot](apps/storybook/fixtures/taskboard/taskboard.missing-flow.sir.json.gz) under its own identity and checks the original journey digest. To reproduce the current fixture, set `NARYS_JENA_BIN` to the installed Jena bin directory. From the root run `pnpm --filter @narys/app exec node --import tsx ../storybook/scripts/generate-taskboard.mts --check` and `pnpm --filter @narys/app exec node --import tsx ../storybook/scripts/generate-scoped-taskboard-journey.mts --check`. The latter also accepts `--historical --check` for the archived comparison.

Compare [Added](http://127.0.0.1:6006/?path=/story/narys-components-revision-marker--added) with [Undetermined](http://127.0.0.1:6006/?path=/story/narys-components-revision-marker--undetermined) or [review all seven markers in Figma](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=125-690). These stories use a separate pair of synthetic revisions. The fixture checks the complete module inventory, so the absence of `cache.ts` from the baseline establishes that it was added. Callable coverage is partial, so the comparison cannot establish whether `readCache` is new.

Open [Revision Comparison](http://127.0.0.1:6006/?path=/story/narys-patterns-revision-comparison--overview) or [compare the seven states in Figma](https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=170-1533). Choose **Full IDs** to see both snapshot identifiers. Select **readCache** to inspect the coverage gap, then choose **Next** and select **heading.ts** to see the verified move. The preview omits two unchanged subjects. Its ten results include three undetermined outcomes. The unchanged, incompatible and work-limit stories show why an empty result needs an explanation.

Run `pnpm --filter @narys/storybook verify:revisions` to repeat extraction, comparison and projection. The [generator](apps/storybook/scripts/generate-revision-nodes.mts) checks the marker examples, projected subjects and comparison outcomes. It exercises the work limit directly at the comparison boundary with a synthetic inventory. The [fixture adapter](apps/storybook/fixtures/projection/node-revision.ts) matches each primary node to its comparison side and snapshot before rendering. Pass that result to `ArchitectureNode` through the optional `revision` prop. An omitted result leaves the node unmarked.

New shadcn components live in `packages/ui/src/components` and use the UI SDK Lyra preset `b3lCH1tM8`. Both apps import them through `@narys/ui/components/...` and load `@narys/ui/globals.css`. [shadcn monorepo guide](https://ui.shadcn.com/docs/monorepo)

Run the shadcn CLI from the repository root to preview a new component in the shared package.

```bash
pnpm --filter @narys/ui exec shadcn add separator --cwd ../../apps/narys --dry-run
```

### Verify the catalog

```bash
pnpm --filter @narys/storybook exec playwright install chromium
pnpm --filter @narys/storybook typecheck
pnpm --filter @narys/storybook test:storybook
pnpm --filter @narys/storybook build
```

## Building Narys in public

Narys is intended to be its own first real-world use case.

The first operational release will include a public, read-only workspace showing the architecture of Narys itself and how it changes as pull requests merge.

This allows developers to explore the product using real repository evidence and observe how its architecture evolves during development.

The objective is to demonstrate Narys through actual use rather than rely exclusively on curated demonstration data.

## Roadmap

### Current: Product design and validation

- Define the product requirements and architectural baseline.
- Establish the visual language and canvas interaction model.
- Prototype architectural change review.
- Explore progressive architectural navigation.
- Establish real repository reference cases.

### V1: Living architecture

- GitHub repository integration.
- Automatic starting-map generation.
- Architecture-changing merge detection and analysis.
- Revision comparisons and evidence inspection.
- Recorded rationale and uncertainty.
- Separate deployment evidence.
- Self-hosted installation.
- Public Narys dogfood workspace.

### Beyond V1

Potential future directions include:

- Broader repository and system coverage.
- Deeper implementation and dependency exploration.
- Integration with coding-agent execution traces.
- Live software factory activity.
- Conversational architecture exploration.
- Intent capture during agent-led development.
- Architectural drift detection.

Future capabilities will be informed by the results of the initial pilot.

## How we measure success

Narys should be evaluated by its effect on developer understanding, not the number of diagrams it generates.

The initial product evaluation will compare Narys with an engineer's normal GitHub review and handoff workflow.

We want to understand whether developers can:

- Explain an architectural change more quickly.
- Correctly identify affected responsibilities and relationships.
- Predict relevant consequences of subsequent changes.
- Recover recorded rationale.
- Recognize gaps in the available evidence.
- Maintain their understanding without manually updating architectural documentation.

These outcomes are product hypotheses to validate through real use.

## Documentation

| Document | Purpose |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System architecture and technical decisions |
| [Archived V1 specification](https://github.com/matejpalenik/narys/blob/f3d9f34d5fd19379c7978f4c8a8857849a4cc5e9/SPEC.md) | Historical release requirements and conformance cases |
| [Architecture decisions](docs/adr/) | Architectural decisions and their rationale |
| [Ontology federation](packages/ontology/README.md) | Authored modules and release validation |
| [SIR contract](packages/semantic-model/executable/README.md) | Canonical schemas, types, and reference tests |
| [Projection package](packages/projection/README.md) | SIR-to-canvas engine, inspector schemas, and verification |
| [AGENTS.md](AGENTS.md) | Engineering and agent contribution conventions |
| [REVIEW.md](REVIEW.md) | Verification and review requirements |

Use approved issues and applicable architecture decisions for new work. Follow later approved amendments where they supersede the archived baseline.

## Contributing

Narys is open source and welcomes feedback from developers, engineering teams, and researchers interested in AI-driven software development.

Particularly valuable contributions include:

- Real examples of architectural changes introduced by coding agents.
- Experiences with cognitive and intent debt in software development.
- Repository analysis and architecture visualization research.
- Feedback on the architectural workspace and interaction design.
- Reproducible examples of incomplete or contradictory architectural evidence.

Use [GitHub Issues](https://github.com/matejpalenik/narys/issues) to report problems, share examples, or discuss proposed improvements.

For implementation contributions, read [AGENTS.md](AGENTS.md) and the relevant requirements before submitting substantial changes.

Please avoid including confidential repository contents, credentials, or private agent conversations in public issues.

## License

Narys is licensed under the [Apache License 2.0](LICENSE).
