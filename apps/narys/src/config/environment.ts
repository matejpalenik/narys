import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { databaseUrl } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-settings';

const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

const environmentSchema = z
  .object({
    BETTER_AUTH_URL: z.url({ protocol: /^https?$/ }).refine((value) => {
      const url = new URL(value);
      return (
        (url.protocol === 'https:' || loopbackHosts.has(url.hostname)) &&
        url.pathname === '/' &&
        !url.search &&
        !url.hash &&
        !url.username &&
        !url.password
      );
    }, 'Use an HTTPS origin or a loopback HTTP origin.'),
    BETTER_AUTH_SECRET: z.string().trim().min(32),
    GITHUB_CLIENT_ID: z.string().trim().min(1),
    GITHUB_CLIENT_SECRET: z.string().trim().min(1),
    DATABASE_URL: databaseUrl,
    NARYS_SCOPED_STRUCTURE_READS: z.enum(['off', 'pilot']).default('off'),
    NARYS_REPOSITORY_ARTIFACTS_DIR: z.string().trim().min(1).default('.data/repository-artifacts'),
    NARYS_WORKSPACE_ID: z.string().trim().min(1).optional(),
    NARYS_REPOSITORY_ID: z
      .string()
      .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/)
      .optional(),
    NARYS_REPOSITORY_BRANCH: z.string().min(1).max(255).optional(),
    GITHUB_APP_ID: z.string().trim().min(1).optional(),
    GITHUB_INSTALLATION_ID: z.string().trim().min(1).optional(),
    GITHUB_APP_PRIVATE_KEY: z.string().trim().min(1).optional(),
    GITHUB_WEBHOOK_SECRET: z.string().min(1).optional(),
    NARYS_BOOTSTRAP_GITHUB_IDS: z.string().optional(),
  })
  .readonly();

const optionalSettings = [
  'NARYS_SCOPED_STRUCTURE_READS',
  'NARYS_REPOSITORY_ARTIFACTS_DIR',
  'NARYS_WORKSPACE_ID',
  'NARYS_REPOSITORY_ID',
  'NARYS_REPOSITORY_BRANCH',
  'GITHUB_APP_ID',
  'GITHUB_INSTALLATION_ID',
  'GITHUB_APP_PRIVATE_KEY',
  'GITHUB_WEBHOOK_SECRET',
  'NARYS_BOOTSTRAP_GITHUB_IDS',
] as const;
const environmentInputSchema = z.preprocess((input: unknown) => {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return input;
  const normalized: Record<string, unknown> = { ...input };
  for (const key of optionalSettings) {
    if (normalized[key] === '') normalized[key] = undefined;
  }
  return normalized;
}, environmentSchema);

/** Validated server settings for the authentication starter and its PostgreSQL database. */
export type AppEnvironment = z.infer<typeof environmentSchema>;

/** Validates runtime settings without including their values in errors. */
export class Environment {
  /** Requires a local environment file for interactive development. */
  public static requireDevelopmentFile(appDirectory: string): void {
    const files = ['.env.local', '.env'];
    if (!files.some((file) => existsSync(join(appDirectory, file)))) {
      throw new Error(
        'Missing apps/narys/.env.local or .env. Copy apps/narys/.env.example to get started.',
      );
    }
  }

  /** Reads settings after the host has loaded its environment. */
  public static parse(input: unknown): AppEnvironment {
    const result = environmentInputSchema.safeParse(input);
    if (!result.success) {
      const names = new Set(result.error.issues.map((issue) => issue.path.join('.')));
      throw new Error(`Missing or invalid Narys environment settings: ${[...names].join(', ')}`);
    }
    return result.data;
  }
}
