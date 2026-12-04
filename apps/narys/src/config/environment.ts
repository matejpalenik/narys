import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { OnboardingMode } from '../feature/architecture/domain/repository-analysis';

const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

const environmentSchema = z.object({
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
  DATABASE_PATH: z.string().trim().min(1),
  NARYS_WORKSPACE_ID: z.string().trim().min(1).optional(),
  NARYS_ONBOARDING_MODE: z.enum(OnboardingMode).optional(),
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
  NARYS_MODEL_PROVIDER: z.enum(['openai', 'anthropic', 'ollama']).optional(),
  NARYS_MODEL_NAME: z.string().trim().min(1).optional(),
  OPENAI_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  OLLAMA_BASE_URL: z.url().optional(),
});

const optionalSettings = [
  'NARYS_WORKSPACE_ID',
  'NARYS_ONBOARDING_MODE',
  'NARYS_REPOSITORY_ID',
  'NARYS_REPOSITORY_BRANCH',
  'GITHUB_APP_ID',
  'GITHUB_INSTALLATION_ID',
  'GITHUB_APP_PRIVATE_KEY',
  'GITHUB_WEBHOOK_SECRET',
  'NARYS_BOOTSTRAP_GITHUB_IDS',
  'NARYS_MODEL_PROVIDER',
  'NARYS_MODEL_NAME',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'OLLAMA_BASE_URL',
] as const;
const environmentInputSchema = z.preprocess((input: unknown) => {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return input;
  const normalized = { ...input } as Record<string, unknown>;
  for (const key of optionalSettings) {
    if (normalized[key] === '') normalized[key] = undefined;
  }
  return normalized;
}, environmentSchema);

/** Validated server settings for the authentication starter and its SQLite database. */
export type AppEnvironment = z.infer<typeof environmentSchema>;

/** Validates runtime settings without including their values in errors. */
export class Environment {
  /** Requires a local environment file for interactive development. */
  static requireDevelopmentFile(appDirectory: string): void {
    const files = ['.env.local', '.env'];
    if (!files.some((file) => existsSync(join(appDirectory, file)))) {
      throw new Error(
        'Missing apps/narys/.env.local or .env. Copy apps/narys/.env.example to get started.',
      );
    }
  }

  /** Reads settings after the host has loaded its environment. */
  static parse(input: unknown): AppEnvironment {
    const result = environmentInputSchema.safeParse(input);
    if (!result.success) {
      const names = new Set(result.error.issues.map((issue) => issue.path.join('.')));
      throw new Error(`Missing or invalid Narys environment settings: ${[...names].join(', ')}`);
    }
    return result.data;
  }
}
