import { Environment } from '@/config/environment';
import { GitHubDeliveryReceiver } from '@/feature/architecture/api/github-webhook';
import { PostgresIntegrationDiscoveryStore } from '@narys/shared/architecture/infrastructure/stores/integration-discovery-postgres';
import { PostgresWorkspaceConfiguration } from '@/feature/architecture/infrastructure/repositories/workspace-configuration-postgres';
import { appDatabase } from '@/feature/architecture/infrastructure/runtime/app-database';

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

  const { db } = appDatabase(environment.DATABASE_URL);
  const workspaces = new PostgresWorkspaceConfiguration(db);
  const deliveries = new PostgresIntegrationDiscoveryStore(db);
  const handler = new GitHubDeliveryReceiver(
    async () => {
      const target = await workspaces.load(workspaceId);
      return target === undefined
        ? undefined
        : {
            repositoryId: target.repositoryId,
            installationId,
            workspaceId,
            ...(target.trackedBranch === undefined ? {} : { trackedBranch: target.trackedBranch }),
          };
    },
    secret,
    (signal) => deliveries.recordDelivery(signal, Date.now()),
  );
  return new Response(null, {
    status: await handler.receive(request),
    headers: { 'Cache-Control': 'no-store' },
  });
}
