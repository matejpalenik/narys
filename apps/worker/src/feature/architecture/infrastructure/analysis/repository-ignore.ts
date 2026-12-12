import ignore from 'ignore';

/** Matches repository-relative paths with the root policy's case-sensitive Git rules. */
export class RepositoryIgnore {
  private constructor() {}

  public static compile(content: string): (path: string) => boolean {
    const rules = ignore({ ignorecase: false }).add(content);
    return (path) => ignore.isPathValid(path) && rules.ignores(path);
  }
}
