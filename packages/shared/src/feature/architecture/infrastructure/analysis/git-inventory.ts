import { z } from 'zod';
import { RepositoryInventory } from '../../application/pinned-repository-source';
import type { AnalysisRunReference } from '../../application/repository-analysis-contract';

/** Identifies the complete tracked tree for one authorized workspace and accepted commit. */
export interface GitInventoryOrigin {
  readonly workspaceId: string;
  readonly repositoryId: string;
  readonly commit: string;
}

const storedInventory = z.object({
  pathEncoding: z.literal(1).optional(),
  runId: z.string(),
  workspaceId: z.string(),
  repositoryId: z.string(),
  commit: z.string(),
  entries: z.array(
    z.object({
      path: z.string(),
      mode: z.enum(['040000', '100644', '100755', '120000', '160000']),
      objectId: z.string(),
    }),
  ),
});

/** Decodes the same verified inventory for extraction and Files browsing. */
export class GitInventory {
  public static origin(run: AnalysisRunReference): GitInventoryOrigin {
    return {
      workspaceId: run.workspaceId,
      repositoryId: run.source.sourceCodeRepository.id,
      commit: run.source.commit,
    };
  }

  public static read(
    bytes: Uint8Array,
    origin: GitInventoryOrigin,
  ): z.output<typeof storedInventory> {
    const parsed = storedInventory.parse(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)),
    );
    if (
      parsed.workspaceId !== origin.workspaceId ||
      parsed.repositoryId !== origin.repositoryId ||
      parsed.commit !== origin.commit
    )
      throw new Error('The inventory does not belong to the accepted revision.');
    const entries =
      parsed.pathEncoding === 1
        ? parsed.entries
        : parsed.entries.map((entry) => ({ ...entry, path: entry.path.replaceAll('%', '%25') }));
    RepositoryInventory.verify(entries);
    return { ...parsed, entries };
  }
}
