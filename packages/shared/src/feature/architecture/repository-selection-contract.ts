import { z } from 'zod';

export const repositorySelectionId = z
  .string()
  .max(256)
  .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/)
  .refine((value) => value.split('/').every((part) => part !== '.' && part !== '..'))
  .transform((value) => value.toLowerCase());

export const RepositoryChoiceSchema = z
  .object({
    repositoryId: repositorySelectionId,
    fullName: z.string().min(1),
    defaultBranch: z.string().min(1).max(255),
  })
  .readonly();

/** A repository accessible to the signed-in user through the configured installation. */
export type RepositoryChoice = z.infer<typeof RepositoryChoiceSchema>;

export const RepositorySetupSelectionSchema = z
  .object({ repositoryId: repositorySelectionId, branch: z.string().min(1).max(255) })
  .strict();

/** The exact repository and branch the maintainer wants the workspace to track. */
export type RepositorySetupSelection = z.infer<typeof RepositorySetupSelectionSchema>;
