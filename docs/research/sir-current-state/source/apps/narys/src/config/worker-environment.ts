import { z } from 'zod';

const workerEnvironmentSchema = z
  .object({
    DATABASE_PATH: z.string().trim().min(1),
    NARYS_WORKSPACE_ID: z.string().trim().min(1),
    NARYS_REPOSITORY_ID: z
      .string()
      .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/)
      .optional(),
    NARYS_REPOSITORY_BRANCH: z.string().min(1).max(255).optional(),
    NARYS_MANAGED_EXTRACTION_LIMIT_CENTS: z.coerce.number().int().positive().optional(),
    NARYS_MANAGED_EXTRACTION_ROOT: z.string().startsWith('/').optional(),
    NARYS_SCIP_NODE: z.string().startsWith('/').optional(),
    NARYS_SCIP_TOOL_DIRECTORY: z.string().startsWith('/').optional(),
    GITHUB_APP_ID: z.string().trim().min(1),
    GITHUB_INSTALLATION_ID: z.string().trim().min(1),
    GITHUB_APP_PRIVATE_KEY: z.string().trim().min(1),
    NARYS_MODEL_PROVIDER: z.enum(['openai', 'anthropic', 'ollama']).optional(),
    NARYS_MODEL_NAME: z.string().trim().min(1).optional(),
    OPENAI_API_KEY: z.string().trim().min(1).optional(),
    ANTHROPIC_API_KEY: z.string().trim().min(1).optional(),
    OLLAMA_BASE_URL: z.url().optional(),
  })
  .superRefine((environment, context) => {
    if (
      environment.NARYS_REPOSITORY_ID === undefined ||
      environment.NARYS_REPOSITORY_BRANCH !== undefined ||
      environment.NARYS_MANAGED_EXTRACTION_LIMIT_CENTS !== undefined
    ) {
      if (environment.NARYS_MANAGED_EXTRACTION_LIMIT_CENTS !== undefined) {
        for (const key of [
          'OPENAI_API_KEY',
          'NARYS_MODEL_NAME',
          'NARYS_MANAGED_EXTRACTION_ROOT',
        ] as const) {
          if (environment[key] === undefined)
            context.addIssue({
              code: 'custom',
              path: [key],
              message: 'A configured managed extraction worker is required.',
            });
        }
      }
      return;
    }
    for (const key of ['NARYS_MODEL_PROVIDER', 'NARYS_MODEL_NAME'] as const) {
      if (environment[key] === undefined)
        context.addIssue({
          code: 'custom',
          path: [key],
          message: 'A configured model is required.',
        });
    }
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
  for (const key of [
    'NARYS_MODEL_PROVIDER',
    'NARYS_MODEL_NAME',
    'OPENAI_API_KEY',
    'ANTHROPIC_API_KEY',
    'OLLAMA_BASE_URL',
    'NARYS_REPOSITORY_ID',
    'NARYS_REPOSITORY_BRANCH',
    'NARYS_MANAGED_EXTRACTION_ROOT',
    'NARYS_MANAGED_EXTRACTION_LIMIT_CENTS',
    'NARYS_SCIP_NODE',
    'NARYS_SCIP_TOOL_DIRECTORY',
  ]) {
    if (normalized[key] === '') normalized[key] = undefined;
  }
  return normalized;
}
