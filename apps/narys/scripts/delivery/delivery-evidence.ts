import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readFile, writeFile } from 'node:fs/promises';
import { platform, version } from 'node:process';
import { z } from 'zod';

const schemaVersion = z.literal(1);
export const commitSha = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);
export const evidenceId = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/);
export const commandArgs = z.tuple([z.string().min(1)]).rest(z.string().min(1));

export const revisionBinding = z.strictObject({
  candidate: commitSha,
  testedBase: commitSha,
  testedRevision: commitSha,
});

export const commandReceipt = z.strictObject({
  schemaVersion,
  revision: revisionBinding,
  id: evidenceId,
  argv: commandArgs,
  exitCode: z.int().nonnegative().nullable(),
  environment: z.strictObject({ node: z.string().min(1), platform: z.string().min(1) }),
});

export const demonstrationReceipt = z.strictObject({
  schemaVersion,
  revision: revisionBinding,
  project: z.string().min(1),
  scenario: z.string().min(1),
  environment: z.string().min(1),
  data: z.literal('synthetic'),
  externalServices: z.string().min(1),
  limitations: z.array(z.string().min(1)),
  recordings: z
    .array(
      z.strictObject({
        file: z.string().regex(/^journey-[1-9][0-9]*\.webm$/),
        sha256: z.string().regex(/^[a-f0-9]{64}$/),
        bytes: z.int().positive(),
        durationMs: z.int().positive(),
        width: z.int().positive(),
        height: z.int().positive(),
      }),
    )
    .nonempty(),
});

export type DeliveryRevision = z.infer<typeof revisionBinding>;
export type DemonstrationReceipt = z.infer<typeof demonstrationReceipt>;

const pullRequestEvent = z.object({
  pull_request: z.object({
    head: z.object({ sha: commitSha }),
    base: z.object({ sha: commitSha }),
  }),
});

export class DeliveryEvidence {
  public static repository(): string {
    return this.#git('rev-parse', '--show-toplevel');
  }

  public static async bind(base: string): Promise<DeliveryRevision> {
    if (this.#git('status', '--porcelain', '--untracked-files=normal') !== '') {
      throw new Error('Use a clean checkout to record evidence for an exact commit.');
    }

    const testedBase = commitSha.parse(base);
    const testedRevision = commitSha.parse(this.#git('rev-parse', 'HEAD'));
    if (process.env.GITHUB_ACTIONS === 'true' && process.env.GITHUB_EVENT_NAME === 'pull_request') {
      const eventPath = z.string().min(1).parse(process.env.GITHUB_EVENT_PATH);
      const event = pullRequestEvent.parse(await this.json(eventPath));
      const { head, base } = event.pull_request;
      const parents = this.#git('cat-file', 'commit', testedRevision)
        .split('\n\n', 1)[0]
        ?.split('\n')
        .filter((line) => line.startsWith('parent '))
        .map((line) => line.slice(7));
      if (
        process.env.GITHUB_SHA !== testedRevision ||
        base.sha !== testedBase ||
        parents?.length !== 2 ||
        parents[0] !== testedBase ||
        parents[1] !== head.sha
      ) {
        throw new Error('The checkout does not match the recorded pull request merge candidate.');
      }

      return { candidate: head.sha, testedBase, testedRevision };
    }

    this.#git('merge-base', '--is-ancestor', testedBase, testedRevision);
    return { candidate: testedRevision, testedBase, testedRevision };
  }

  public static matches(expected: DeliveryRevision, observed: DeliveryRevision): boolean {
    return (
      expected.candidate === observed.candidate &&
      expected.testedBase === observed.testedBase &&
      expected.testedRevision === observed.testedRevision
    );
  }

  public static async json(path: string): Promise<unknown> {
    const content = await readFile(path, 'utf8');
    const data: unknown = JSON.parse(content);
    return data;
  }

  public static async write(path: string, value: unknown): Promise<void> {
    await writeFile(path, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
  }

  public static async file(path: string): Promise<{ bytes: number; sha256: string }> {
    const stat = await lstat(path);
    if (!stat.isFile() || stat.size === 0) throw new Error('Expected a nonempty regular file.');

    const digest = createHash('sha256');
    for await (const chunk of createReadStream(path)) {
      if (!Buffer.isBuffer(chunk)) throw new Error('Expected recording bytes.');
      digest.update(chunk);
    }
    return { bytes: stat.size, sha256: digest.digest('hex') };
  }

  public static environment(): { node: string; platform: string } {
    return { node: version, platform };
  }

  static #git(...args: readonly string[]): string {
    return execFileSync('git', args, { encoding: 'utf8' }).trim();
  }
}
