import { z } from 'zod';

/** One authorized directory or search page for the complete tracked inventory. */
export const RepositoryFilesPageSchema = z.object({
  entries: z
    .array(
      z.object({
        id: z.uuid(),
        path: z.string(),
        sourcePath: z.string().regex(/^(?:[a-zA-Z0-9._~!'()*\/-]|%[0-9A-F]{2})+$/),
        mode: z.enum(['040000', '100644', '100755', '120000', '160000']),
      }),
    )
    .readonly(),
  nextCursor: z.uuid().nullable(),
});
export type RepositoryFilesPage = z.infer<typeof RepositoryFilesPageSchema>;

/** Files browser input for the selected semantic snapshot or accepted initial revision. */
export const PinnedFilesRequestSchema = z.strictObject({
  snapshotId: z
    .string()
    .regex(/^urn:narys:sir:snapshot:[a-f0-9]{64}$/)
    .optional(),
  directory: z.uuid().optional(),
  search: z.string().trim().min(1).max(256).optional(),
  cursor: z.uuid().optional(),
});
export type PinnedFilesRequest = z.infer<typeof PinnedFilesRequestSchema>;

/** Echoes the immutable Git commit represented by a verified inventory page. */
export const PinnedFilesPageSchema = RepositoryFilesPageSchema.extend({
  revision: z.string().regex(/^[a-f0-9]{40}$/),
  inventoryId: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
});
export type PinnedFilesPage = z.infer<typeof PinnedFilesPageSchema>;
