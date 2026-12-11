import { constants, type Dirent } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';

/** Resolves files below a trusted directory and rejects links before reading data. */
export class SafeFiles {
  public static segments(path: string): string[] {
    const parts = path.split('/');
    if (
      isAbsolute(path) ||
      /[\\:\p{Cc}]/u.test(path) ||
      parts.some((part) => part === '' || part === '.' || part === '..')
    )
      throw new Error('Expected a safe relative path.');
    return parts;
  }

  public static async directory(root: string, path: string): Promise<string> {
    let directory = root;
    for (const part of this.segments(path)) {
      directory = join(directory, part);
      if (!(await lstat(directory)).isDirectory()) throw new Error('Expected a real directory.');
    }
    await SafeFiles.#inside(root, directory);
    return directory;
  }

  public static async read(root: string, path: string): Promise<Buffer> {
    const trusted = await realpath(root);
    const parts = this.segments(path);
    const parent = parts.slice(0, -1).join('/');
    const directory = parent === '' ? root : await this.directory(root, parent);
    const file = join(directory, parts.at(-1) ?? '');
    await SafeFiles.#inside(root, directory);
    const handle = await open(
      file,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const mode = await handle.stat();
      const resolved = await realpath(file);
      await SafeFiles.#inside(trusted, resolved);
      const declared = await lstat(resolved);
      if (
        !mode.isFile() ||
        mode.nlink !== 1 ||
        mode.dev !== declared.dev ||
        mode.ino !== declared.ino
      )
        throw new Error('Expected a regular file without links inside the evaluation directory.');
      return await handle.readFile();
    } finally {
      await handle.close();
    }
  }

  public static async json(root: string, path: string): Promise<unknown> {
    return JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(await this.read(root, path)),
    );
  }

  public static async entries(directory: string): Promise<Dirent[]> {
    return (await readdir(directory, { withFileTypes: true })).sort((left, right) =>
      left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
    );
  }

  static async #inside(root: string, path: string): Promise<void> {
    const within = relative(await realpath(root), await realpath(path));
    if (isAbsolute(within) || within.split(sep)[0] === '..')
      throw new Error('Path escaped the evaluation directory.');
  }
}
