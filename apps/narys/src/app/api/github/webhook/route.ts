import { resolve } from 'node:path';
import { Environment } from '@/config/environment';
import { GitHubDeliveryReceiver } from '@/feature/architecture/api/github-webhook';
import { SqliteDatabase } from '@/feature/architecture/infrastructure/adapters/sqlite/database-sqlite';
import { SqliteMergeStore } from '@/feature/architecture/infrastructure/stores/merge-store-sqlite';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Accepts signed pull request and tracked-branch push deliveries for the installed GitHub App. */
export async function POST(request: Request): Promise<Response> {
  const environment = Environment.parse(process.env);
  const repositoryId = environment.NARYS_REPOSITORY_ID?.toLowerCase();
  const installationId = environment.GITHUB_INSTALLATION_ID;
  const workspaceId = environment.NARYS_WORKSPACE_ID;
  const secret = environment.GITHUB_WEBHOOK_SECRET;
  if (
    repositoryId === undefined ||
    installationId === undefined ||
    workspaceId === undefined ||
    secret === undefined
  )
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });

  const handler = new GitHubDeliveryReceiver(
    { repositoryId, installationId, workspaceId },
    secret,
    (signal) => {
      const database = SqliteDatabase.open(resolve(process.cwd(), environment.DATABASE_PATH));
      try {
        new SqliteMergeStore(database.db).recordDelivery(signal, Date.now());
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
