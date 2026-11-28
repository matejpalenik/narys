# Run the private starting-map pilot

Narys runs the web application and analysis worker from one image. A migration service applies the checked-in SQLite migrations to a local volume before the application and worker start.

## Configure one repository

1. Register a private GitHub App with read-only **Contents**, **Pull requests**, and **Email addresses**. Register `http://localhost:3000/api/auth/callback/github` for local sign-in. Leave webhook delivery disabled for the starting map.
2. Install the GitHub App on the selected repository. Record the app ID, installation ID, client ID, and client secret. Generate an app private key for unattended reads.
3. Copy [the app environment example](../../apps/narys/.env.example) to `apps/narys/.env.local`. Supply the GitHub App values and a generated `BETTER_AUTH_SECRET`. Set `NARYS_REPOSITORY_ID` to the repository in `owner/name` form.
4. Set `NARYS_BOOTSTRAP_GITHUB_IDS` to the GitHub account IDs allowed to configure the first map. Select one provider and one model with `NARYS_MODEL_PROVIDER` and `NARYS_MODEL_NAME`. Use public or otherwise permitted source when you select a hosted route. For local inference, set `OLLAMA_BASE_URL` to the operator-controlled Ollama origin reachable from the worker container and use an installed local model.

## Start the services

From the repository root, run:

```bash
docker compose --env-file apps/narys/.env.local up --build
```

Open [Narys](http://localhost:3000), sign in, and select a file or folder in the repository. The worker continues after you close the browser. Reopen the workspace to inspect the revision, source-supported relationships, and unconfirmed observations.

Use `docker compose --env-file apps/narys/.env.local logs worker` to check whether the worker is running. Keep the local SQLite volume when restarting the services.

## Assign workspace access

After the map is configured, ask a teammate to sign in once with GitHub. Record their numeric GitHub account ID. They must also have GitHub access to the connected repository.

From the repository root, assign the viewer role with the actual account ID:

```bash
docker compose --env-file apps/narys/.env.local exec web pnpm --filter @narys/app workspace:role viewer 12345
```

Use `maintainer` to grant that role or `none` to withdraw the role. A signed-in user can reload after a role changes.
