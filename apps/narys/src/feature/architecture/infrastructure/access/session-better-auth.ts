import type { AppEnvironment } from '@/config/environment';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { betterAuth } from 'better-auth';
import { and, eq } from 'drizzle-orm';
import type { NarysDatabase } from '@narys/workspace/architecture/infrastructure/adapters/sqlite/database-sqlite';
import * as schema from '@narys/workspace/architecture/infrastructure/access/schema-auth-sqlite';

/** Supplies the validated GitHub App credentials and an already-open authentication store. */
export interface CreateGitHubAuth {
  readonly environment: AppEnvironment;
  readonly database: NarysDatabase;
}

/** Creates the Better Auth starter with GitHub OAuth and SQLite-backed sessions. */
export class GitHubAuth {
  /** The starter establishes identity. Workspace access is checked separately by Narys. */
  static create({ environment, database }: CreateGitHubAuth) {
    return betterAuth({
      appName: 'Narys',
      baseURL: environment.BETTER_AUTH_URL,
      secret: environment.BETTER_AUTH_SECRET,
      database: drizzleAdapter(database, { provider: 'sqlite', schema }),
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
            before: (session) => {
              const account = database
                .select({ expiresAt: schema.account.accessTokenExpiresAt })
                .from(schema.account)
                .where(
                  and(
                    eq(schema.account.userId, session.userId),
                    eq(schema.account.providerId, 'github'),
                  ),
                )
                .get();
              const expiresAt = account?.expiresAt;
              if (expiresAt === undefined || expiresAt === null || expiresAt >= session.expiresAt) {
                return Promise.resolve();
              }
              return Promise.resolve({ data: { expiresAt } });
            },
          },
        },
      },
    });
  }
}

export type GitHubAuthInstance = ReturnType<typeof GitHubAuth.create>;
