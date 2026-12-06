import { resolve } from 'node:path';
import { Environment } from '@/config/environment';
import { GitHubDeliveryReceiver } from '@/feature/architecture/api/github-webhook';
import { SqliteDatabase } from '@narys/workspace/architecture/infrastructure/adapters/sqlite/database-sqlite';
import { SqliteIntegrationDiscoveryStore } from '@narys/workspace/architecture/infrastructure/stores/integration-discovery-sqlite';
import { SqliteWorkspaceConfiguration } from '@/feature/architecture/infrastructure/repositories/workspace-configuration-sqlite';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Accepts signed pull request and tracked-branch push deliveries for the installed GitHub App. */
export async function POST(request: Request): Promise<Response> {
  const environment = Environment.parse(process.env);
  const installationId = environment.GITHUB_INSTALLATION_ID;
  const workspaceId = environment.NARYS_WORKSPACE_ID;
  const secret = environment.GITHUB_WEBHOOK_SECRET;
  if (installationId === undefined || workspaceId === undefined || secret === undefined)
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });

  const handler = new GitHubDeliveryReceiver(
    () => {
      const database = SqliteDatabase.open(resolve(process.cwd(), environment.DATABASE_PATH));
      try {
        const target = new SqliteWorkspaceConfiguration(database.db).load(workspaceId);
        return target === undefined
          ? undefined
          : {
              repositoryId: target.repositoryId,
              installationId,
              workspaceId,
              ...(target.trackedBranch === undefined
                ? {}
                : { trackedBranch: target.trackedBranch }),
            };
      } finally {
        database.close();
      }
    },
    secret,
    (signal) => {
      const database = SqliteDatabase.open(resolve(process.cwd(), environment.DATABASE_PATH));
      try {
        new SqliteIntegrationDiscoveryStore(database.db).recordDelivery(signal, Date.now());
      } finally {
        database.close();
      }
    },
  );
  return new Response(null, {
    status: await handler.receive(request),
    headers: { 'Cache-Control': 'no-store' },
  });
}
