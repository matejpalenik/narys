import { randomUUID } from 'node:crypto';
import { lstat, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { Fingerprint } from '../domain/fingerprint';
import type { RunStore, RunWriter } from '../application/run-store';
import { digest, resultSchema, RunStatus, type ExecutionResult } from '../domain/model';
import {
  manifestSchema,
  type RecordedRun,
  type RunDescriptor,
  type RunManifest,
} from '../domain/run-manifest';
import { SafeFiles } from '../../../infrastructure/safe-files';
import type { Secrets } from '../../../infrastructure/secrets';

/** Stores each run under a unique, project-local directory and commits its terminal manifest last. */
export class FileRunStore implements RunStore {
  readonly #root: string;
  readonly #secrets: Secrets;

  public constructor(root: string, secrets: Secrets) {
    this.#root = root;
    this.#secrets = secrets;
  }

  public redact(value: string): string {
    return this.#secrets.text(value);
  }

  public async start(descriptor: RunDescriptor): Promise<RunWriter> {
    await mkdir(this.#root, { recursive: true, mode: 0o700 });
    if (!(await lstat(this.#root)).isDirectory())
      throw new Error('Artifact root must be a real directory.');
    const runs = join(this.#root, 'runs');
    await mkdir(runs, { recursive: true, mode: 0o700 });
    await SafeFiles.directory(this.#root, 'runs');
    const id = randomUUID();
    const directory = join(runs, id);
    const redacted = this.#secrets.json(descriptor);
    if (redacted === null || typeof redacted !== 'object' || Array.isArray(redacted))
      throw new Error('Run descriptor must be a JSON object.');
    const manifest = manifestSchema.parse({
      ...redacted,
      version: 1,
      id,
      status: RunStatus.Running,
      startedAt: new Date().toISOString(),
    });
    await mkdir(directory, { mode: 0o700 });
    await mkdir(join(directory, 'cases'), { mode: 0o700 });
    const writer = new FileRunWriter(directory, manifest, this.#secrets);
    await writer.initialize();
    return writer;
  }

  public async load(id: string): Promise<RecordedRun> {
    const directory = await this.#directory(id);
    const manifest = manifestSchema.parse(await SafeFiles.json(directory, 'manifest.json'));
    if (
      manifest.id !== id ||
      new Set(manifest.executions.map((entry) => entry.id)).size !== manifest.executions.length
    )
      throw new Error('Recorded run manifest identity is invalid.');
    const results: ExecutionResult[] = [];
    for (const execution of manifest.executions) {
      try {
        const saved = resultSchema.parse(
          await SafeFiles.json(directory, `cases/${execution.id}/result.json`),
        );
        if (Fingerprint.json(saved.identity) !== Fingerprint.json(execution))
          throw new Error('Recorded execution identity does not match the manifest.');
        results.push(saved);
      } catch (error) {
        if (!FileRunStore.#absent(error)) throw error;
      }
    }
    if (manifest.status === RunStatus.Complete && results.length !== manifest.executions.length)
      throw new Error('Completed run has missing results.');
    return { manifest, results };
  }

  public async output(runId: string, executionId: string, expected: string): Promise<unknown> {
    const directory = await this.#directory(runId);
    const bytes = await SafeFiles.read(
      directory,
      `cases/${digest.parse(executionId)}/provider-output.json`,
    );
    if (Fingerprint.bytes(bytes) !== expected)
      throw new Error('Recorded provider artifact changed.');
    return JSON.parse(bytes.toString('utf8'));
  }

  async #directory(id: string): Promise<string> {
    if (!(await lstat(this.#root)).isDirectory())
      throw new Error('Artifact root must be a real directory.');
    return SafeFiles.directory(this.#root, `runs/${z.uuid().parse(id)}`);
  }

  static #absent(error: unknown): boolean {
    return (
      typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
    );
  }
}

class FileRunWriter implements RunWriter {
  #terminal: boolean = false;
  public readonly engineOutputPath: string;
  readonly #allowed: ReadonlySet<string>;
  readonly #directory: string;
  readonly #secrets: Secrets;

  public constructor(
    directory: string,
    readonly manifest: RunManifest,
    secrets: Secrets,
  ) {
    this.#directory = directory;
    this.#secrets = secrets;

    this.engineOutputPath = join(directory, 'promptfoo-results.json');
    this.#allowed = new Set(manifest.executions.map(({ id }) => id));
  }

  public async initialize(): Promise<void> {
    await this.#atomic(join(this.#directory, 'manifest.json'), JSON.stringify(this.manifest));
  }

  public async artifact(
    executionId: string,
    value: unknown,
  ): Promise<{ digest: string; output: z.core.util.JSONType }> {
    const dir = await this.#case(executionId);
    const output = this.#secrets.json(value);
    const encoded = JSON.stringify(output);
    await this.#atomic(join(dir, 'provider-output.json'), encoded);
    return { digest: Fingerprint.bytes(encoded), output };
  }

  public async result(result: ExecutionResult): Promise<void> {
    const dir = await this.#case(result.identity.id);
    await this.#atomic(
      join(dir, 'result.json'),
      JSON.stringify(resultSchema.parse(this.#secrets.json(result))),
    );
  }

  public async finish(
    status: RunManifest['status'],
    summary: unknown,
    engineResult?: string,
    failure?: string,
  ): Promise<RunManifest> {
    if (this.#terminal || status === RunStatus.Running) throw new Error('Invalid run transition.');
    this.#terminal = true;
    const result = manifestSchema.parse(
      this.#secrets.json({
        ...this.manifest,
        status,
        completedAt: new Date().toISOString(),
        engineResult,
        failure,
      }),
    );
    await this.#atomic(
      join(this.#directory, 'summary.json'),
      JSON.stringify(this.#secrets.json(summary)),
    );
    await this.#atomic(join(this.#directory, 'manifest.json'), JSON.stringify(result));
    return result;
  }

  async #case(executionId: string): Promise<string> {
    if (this.#terminal || !this.#allowed.has(digest.parse(executionId)))
      throw new Error('Unknown or closed execution.');
    const relative = `cases/${executionId}`;
    const path = join(this.#directory, relative);
    await mkdir(path, { recursive: true, mode: 0o700 });
    return SafeFiles.directory(this.#directory, relative);
  }

  async #atomic(target: string, content: string): Promise<void> {
    const staging = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(staging, content, { flag: 'wx', mode: 0o600 });
      await rename(staging, target);
    } finally {
      await rm(staging, { force: true });
    }
  }
}
