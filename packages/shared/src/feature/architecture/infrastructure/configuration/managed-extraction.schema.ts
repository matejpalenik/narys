import { z } from 'zod';

/** Parses a positive whole number of cents from an environment variable. */
export const ManagedExtractionLimitCentsSchema = z
  .string()
  .trim()
  .regex(/^[0-9]+$/)
  .transform(Number)
  .pipe(z.int().positive());
