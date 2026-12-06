import nextEnv from '@next/env';
import { z } from 'zod';
import { Environment } from '../src/config/environment';
import { WorkspaceRole } from '@narys/shared/architecture/application/workspace-access';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresWorkspaceRoles } from '../src/feature/architecture/infrastructure/stores/workspace-role-store-postgres';

const command = z
  .tuple([
    z.enum([WorkspaceRole.viewer, WorkspaceRole.maintainer, 'none']),
    z.string().regex(/^\d+$/),
  ])
  .safeParse(process.argv.slice(2));
if (!command.success)
  throw new Error('Usage: pnpm workspace:role <viewer|maintainer|none> <GitHub account ID>.');
const [role, githubAccountId] = command.data;

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production');
const environment = Environment.parse(process.env);
if (environment.NARYS_WORKSPACE_ID === undefined)
  throw new Error('Set NARYS_WORKSPACE_ID before updating a role.');
const database = PostgresDatabase.open(environment.DATABASE_URL);
try {
  await database.verify();
  const result = await new PostgresWorkspaceRoles(database.db).change({
    workspaceId: environment.NARYS_WORKSPACE_ID,
    githubAccountId,
    role,
  });
  if (result === 'unknown-account') throw new Error('Ask the named GitHub user to sign in first.');
  if (result === 'unknown-workspace')
    throw new Error('Configure the Architecture Workspace first.');
  process.stdout.write('Workspace role updated.\n');
} finally {
  await database.close();
}
