import { z } from 'zod';

const workerEnvironmentSchema = z
  .object({
    DATABASE_PATH: z.string().trim().min(1),
    NARYS_WORKSPACE_ID: z.string().trim().min(1),
    NARYS_REPOSITORY_ID: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/),
    GITHUB_APP_ID: z.string().trim().min(1),
    GITHUB_INSTALLATION_ID: z.string().trim().min(1),
    GITHUB_APP_PRIVATE_KEY: z.string().trim().min(1),
    NARYS_MODEL_PROVIDER: z.enum(['openai', 'anthropic', 'ollama']),
    NARYS_MODEL_NAME: z.string().trim().min(1),
    OPENAI_API_KEY: z.string().trim().min(1).optional(),
    ANTHROPIC_API_KEY: z.string().trim().min(1).optional(),
    OLLAMA_BASE_URL: z.url().optional(),
  })
  .superRefine((environment, context) => {
    if (environment.NARYS_MODEL_PROVIDER === 'openai' && environment.OPENAI_API_KEY === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['OPENAI_API_KEY'],
        message: 'OpenAI model credential is required.',
      });
    }
    if (
      environment.NARYS_MODEL_PROVIDER === 'anthropic' &&
      environment.ANTHROPIC_API_KEY === undefined
    ) {
      context.addIssue({
        code: 'custom',
        path: ['ANTHROPIC_API_KEY'],
        message: 'Anthropic model credential is required.',
      });
    }
    if (
      environment.NARYS_MODEL_PROVIDER === 'ollama' &&
      environment.OLLAMA_BASE_URL === undefined
    ) {
      context.addIssue({
        code: 'custom',
        path: ['OLLAMA_BASE_URL'],
        message: 'Ollama base URL is required.',
      });
    }
  });

export type WorkerEnvironment = z.infer<typeof workerEnvironmentSchema>;

/** Validates the private worker's minimal environment and reports names without values. */
export class WorkerEnvironmentParser {
  static parse(input: unknown): WorkerEnvironment {
    const normalized = optionalBlankValues(input);
    const parsed = workerEnvironmentSchema.safeParse(normalized);
    if (!parsed.success) {
      const names = new Set(parsed.error.issues.map((issue) => issue.path.join('.')));
      throw new Error(`Missing or invalid Narys worker settings: ${[...names].join(', ')}`);
    }
    return parsed.data;
  }
}

function optionalBlankValues(input: unknown): unknown {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return input;
  const normalized = { ...input } as Record<string, unknown>;
  for (const key of ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'OLLAMA_BASE_URL']) {
    if (normalized[key] === '') normalized[key] = undefined;
  }
  return normalized;
}
