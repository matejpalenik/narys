import { z } from 'zod';
import { databaseUrl } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-settings';
import { ManagedExtractionLimitCentsSchema } from '@narys/shared/architecture/infrastructure/configuration/managed-extraction.schema';

const workerEnvironmentSchema = z
  .object({
    DATABASE_URL: databaseUrl,
    NARYS_REPOSITORY_ARTIFACTS_DIR: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.string().trim().min(1).default('.data/repository-artifacts'),
    ),
    NARYS_WORKSPACE_ID: z.string().trim().min(1),
    NARYS_SIR_ASSEMBLY_CACHE: z.enum(['on', 'off']).optional(),
    NARYS_MANAGED_EXTRACTION_LIMIT_CENTS: ManagedExtractionLimitCentsSchema,
    NARYS_MANAGED_EXTRACTION_ROOT: z.string().startsWith('/'),
    NARYS_JENA_BIN: z.string().startsWith('/'),
    GITHUB_APP_ID: z.string().trim().min(1),
    GITHUB_INSTALLATION_ID: z.string().trim().min(1),
    GITHUB_APP_PRIVATE_KEY: z.string().trim().min(1),
    NARYS_MODEL_NAME: z.string().trim().min(1),
    OPENAI_API_KEY: z.string().trim().min(1),
  })
  .readonly();

export type WorkerEnvironment = z.infer<typeof workerEnvironmentSchema>;

/** Validates canonical worker settings and reports field names without credential values. */
export class WorkerEnvironmentParser {
  public static parse(input: unknown): WorkerEnvironment {
    const parsed = workerEnvironmentSchema.safeParse(input);
    if (!parsed.success) {
      const names = new Set(parsed.error.issues.map((issue) => issue.path.join('.')));
      throw new Error(`Missing or invalid Narys worker settings: ${[...names].join(', ')}`);
    }
    return parsed.data;
  }
}
