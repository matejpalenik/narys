import type { AppEnvironment } from '@/config/environment';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { betterAuth } from 'better-auth';
import { and, eq } from 'drizzle-orm';
import type {
  NarysDatabase,
  NarysTransaction,
} from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import * as schema from '@narys/shared/architecture/infrastructure/access/schema-auth-postgres';

/** Supplies the validated GitHub App credentials and an already-open authentication store. */
export interface CreateGitHubAuth {
  readonly environment: AppEnvironment;
  readonly database: NarysDatabase | NarysTransaction;
}

/** Creates the Better Auth starter with GitHub OAuth and PostgreSQL-backed sessions. */
export class GitHubAuth {
  /** The starter establishes identity. Workspace access is checked separately by Narys. */
  public static create({ environment, database }: CreateGitHubAuth) {
    return betterAuth({
      appName: 'Narys',
      baseURL: environment.BETTER_AUTH_URL,
      secret: environment.BETTER_AUTH_SECRET,
      database: drizzleAdapter(database, { provider: 'pg', schema }),
      socialProviders: {
        github: {
          clientId: environment.GITHUB_CLIENT_ID,
          clientSecret: environment.GITHUB_CLIENT_SECRET,
          disableDefaultScope: true,
        },
      },
      disabledPaths: ['/get-access-token', '/refresh-token'],
      account: {
        encryptOAuthTokens: true,
        accountLinking: { enabled: false },
      },
      advanced: { disableOriginCheck: false, disableCSRFCheck: false },
      session: { expiresIn: 8 * 60 * 60, disableSessionRefresh: true },
      databaseHooks: {
        session: {
          create: {
            before: async (session) => {
              const [account] = await database
                .select({ expiresAt: schema.account.accessTokenExpiresAt })
                .from(schema.account)
                .where(
                  and(
                    eq(schema.account.userId, session.userId),
                    eq(schema.account.providerId, 'github'),
                  ),
                )
                .limit(1);
              const expiresAt = account?.expiresAt;
              if (expiresAt === undefined || expiresAt === null || expiresAt >= session.expiresAt) {
                return;
              }
              return { data: { expiresAt } };
            },
          },
        },
      },
    });
  }
}

export type GitHubAuthInstance = ReturnType<typeof GitHubAuth.create>;
