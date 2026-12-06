import { isAbsolute } from 'node:path';
import { z } from 'zod';

const settings = z.object({
  NARYS_EVAL_ALLOW_LIVE: z.enum(['0', '1']).default('0'),
  NARYS_MODEL_NAME: z.string().trim().min(1).optional(),
  NARYS_MANAGED_EXTRACTION_LIMIT_CENTS: z.coerce.number().int().positive().optional(),
  OPENAI_API_KEY: z.string().trim().min(1).optional(),
  NARYS_JENA_BIN: z.string().refine(isAbsolute).optional(),
  NARYS_EVAL_GITHUB_TOKEN: z.string().trim().min(1).optional(),
});

/** Reads only worker settings relevant to extraction, with live execution opt-in. */
export class EvaluationEnvironment {
  static read(environment: NodeJS.ProcessEnv) {
    const parsed = settings.safeParse(environment);
    if (!parsed.success)
      throw new Error(
        `Invalid evaluation settings: ${parsed.error.issues.map(({ path }) => path.join('.')).join(', ')}.`,
      );
    const value = parsed.data;
    return {
      allowLive: value.NARYS_EVAL_ALLOW_LIVE === '1',
      defaults: {
        ...(value.NARYS_MODEL_NAME === undefined ? {} : { model: value.NARYS_MODEL_NAME }),
        ...(value.NARYS_MANAGED_EXTRACTION_LIMIT_CENTS === undefined
          ? {}
          : { spendLimitCents: value.NARYS_MANAGED_EXTRACTION_LIMIT_CENTS }),
      },
      live: {
        ...(value.OPENAI_API_KEY === undefined ? {} : { apiKey: value.OPENAI_API_KEY }),
        ...(value.NARYS_JENA_BIN === undefined ? {} : { jena: value.NARYS_JENA_BIN }),
        ...(value.NARYS_EVAL_GITHUB_TOKEN === undefined
          ? {}
          : { githubToken: value.NARYS_EVAL_GITHUB_TOKEN }),
      },
    };
  }
}
