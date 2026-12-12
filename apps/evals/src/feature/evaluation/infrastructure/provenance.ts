import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Fingerprint } from '../domain/fingerprint';
import { SafeFiles } from '../../../infrastructure/safe-files';

const exec = promisify(execFile);

/** Captures effective code bytes even when local changes differ from the current revision. */
export class Provenance {
  readonly #root: string;
  readonly #scorerRoots: readonly string[];

  public constructor(root: string, scorerRoots: readonly string[]) {
    this.#root = root;
    this.#scorerRoots = scorerRoots;
  }

  public async capture(): Promise<{
    repositoryRevision: string | null;
    implementation: string;
    scorer: string;
    node: string;
  }> {
    const [repositoryRevision, implementation, scorer] = await Promise.all([
      this.#revision(),
      this.#files([
        'apps/evals/src',
        'apps/evals/package.json',
        'apps/evals/vendor/promptfoo/package.json',
        'apps/evals/vendor/promptfoo/pnpm-lock.yaml',
        'apps/evals/vendor/promptfoo/runtime.ts',
        'apps/worker/src',
        'apps/worker/package.json',
        'packages/shared/src',
        'packages/semantic-model/src',
        'packages/semantic-model/executable/generated/snapshot.schema.json',
        'packages/semantic-model/executable/generated/model.ts',
        'packages/semantic-model/executable/generated/vocabulary.ts',
        'packages/semantic-model/ontology-mapping.json',
        'packages/semantic-model/extension-registry.json',
        'packages/ontology/federation.json',
        'pnpm-lock.yaml',
      ]),
      this.#files([
        'apps/evals/src/feature/evaluation/domain',
        'apps/evals/src/feature/evaluation/application',
        ...this.#scorerRoots,
      ]),
    ]);
    return { repositoryRevision, implementation, scorer, node: process.version };
  }

  async #revision(): Promise<string | null> {
    try {
      const { stdout } = await exec('git', ['rev-parse', 'HEAD'], {
        cwd: this.#root,
        timeout: 5_000,
      });
      const revision = stdout.trim();
      return /^[0-9a-f]{40,64}$/u.test(revision) ? revision : null;
    } catch {
      return null;
    }
  }

  async #files(paths: readonly string[]): Promise<string> {
    const { lstat } = await import('node:fs/promises');
    const contents: [string, string][] = [];
    for (const relative of [...paths].sort()) {
      if ((await lstat(join(this.#root, relative))).isDirectory())
        await this.#directory(relative, contents);
      else contents.push([relative, Fingerprint.bytes(await SafeFiles.read(this.#root, relative))]);
    }
    return Fingerprint.json(contents);
  }

  async #directory(relative: string, contents: [string, string][]): Promise<void> {
    const directory = await SafeFiles.directory(this.#root, relative);
    for (const entry of await SafeFiles.entries(directory)) {
      const path = `${relative}/${entry.name}`;
      if (entry.isDirectory()) await this.#directory(path, contents);
      else contents.push([path, Fingerprint.bytes(await SafeFiles.read(this.#root, path))]);
    }
  }
}
