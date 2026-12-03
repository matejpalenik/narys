import ignore from 'ignore';
import type { PinnedSourceCodeRepositorySource } from '../../application/repository-analysis';
import type { TrackedRepositoryEntry } from '../../domain/repository-analysis';

/** Loads analysis exclusions from the root policy in the sealed source inventory. */
export async function readRepositoryIgnore(
  entries: readonly TrackedRepositoryEntry[],
  readFile: PinnedSourceCodeRepositorySource['readFile'],
  input: Omit<Parameters<PinnedSourceCodeRepositorySource['readFile']>[0], 'path'>,
): Promise<(path: string) => boolean> {
  const policy = entries.find(({ path }) => path === '.narysignore');
  if (!policy || (policy.mode !== '100644' && policy.mode !== '100755')) return () => false;
  const bytes = await readFile({ ...input, path: { kind: 'text', value: '.narysignore' } });
  if (!bytes) throw new Error('The pinned .narysignore could not be read.');
  const rules = ignore({ ignorecase: false }).add(new TextDecoder().decode(bytes));
  return (path) => ignore.isPathValid(path) && rules.ignores(path);
}
