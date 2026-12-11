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
import { SafeFiles } from './safe-files';
import type { Secrets } from './secrets';

function absent(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

/** Stores each run under a unique, project-local directory and commits its terminal manifest last. */
export class FileRunStore implements RunStore {
  constructor(
    private readonly root: string,
    private readonly secrets: Secrets,
  ) {}

  redact(value: string): string {
    return this.secrets.text(value);
  }

  async start(descriptor: RunDescriptor): Promise<RunWriter> {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    if (!(await lstat(this.root)).isDirectory())
      throw new Error('Artifact root must be a real directory.');
    const runs = join(this.root, 'runs');
    await mkdir(runs, { recursive: true, mode: 0o700 });
    await SafeFiles.directory(this.root, 'runs');
    const id = randomUUID();
    const directory = join(runs, id);
    await mkdir(directory, { mode: 0o700 });
    await mkdir(join(directory, 'cases'), { mode: 0o700 });
    const manifest = manifestSchema.parse({
      ...(this.secrets.json(descriptor) as object),
      version: 1,
      id,
      status: RunStatus.Running,
      startedAt: new Date().toISOString(),
    });
    const writer = new FileRunWriter(directory, manifest, this.secrets);
    await writer.initialize();
    return writer;
  }

  async load(id: string): Promise<RecordedRun> {
    const directory = await this.directory(id);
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
        if (!absent(error)) throw error;
      }
    }
    if (manifest.status === RunStatus.Complete && results.length !== manifest.executions.length)
      throw new Error('Completed run has missing results.');
    return { manifest, results };
  }

  async output(runId: string, executionId: string, expected: string): Promise<unknown> {
    const directory = await this.directory(runId);
    const bytes = await SafeFiles.read(
      directory,
      `cases/${digest.parse(executionId)}/provider-output.json`,
    );
    if (Fingerprint.bytes(bytes) !== expected)
      throw new Error('Recorded provider artifact changed.');
    return JSON.parse(bytes.toString('utf8'));
  }

  private async directory(id: string): Promise<string> {
    if (!(await lstat(this.root)).isDirectory())
      throw new Error('Artifact root must be a real directory.');
    return SafeFiles.directory(this.root, `runs/${z.uuid().parse(id)}`);
  }
}

class FileRunWriter implements RunWriter {
  private terminal = false;
  readonly engineOutputPath: string;
  private readonly allowed: ReadonlySet<string>;

  constructor(
    private readonly directory: string,
    readonly manifest: RunManifest,
    private readonly secrets: Secrets,
  ) {
    this.engineOutputPath = join(directory, 'promptfoo-results.json');
    this.allowed = new Set(manifest.executions.map(({ id }) => id));
  }

  async initialize(): Promise<void> {
    await this.atomic(join(this.directory, 'manifest.json'), JSON.stringify(this.manifest));
  }

  async artifact(executionId: string, value: unknown) {
    const dir = await this.case(executionId);
    const output = this.secrets.json(value);
    const encoded = JSON.stringify(output);
    await this.atomic(join(dir, 'provider-output.json'), encoded);
    return { digest: Fingerprint.bytes(encoded), output };
  }

  async result(result: ExecutionResult): Promise<void> {
    const dir = await this.case(result.identity.id);
    await this.atomic(
      join(dir, 'result.json'),
      JSON.stringify(resultSchema.parse(this.secrets.json(result))),
    );
  }

  async finish(
    status: RunManifest['status'],
    summary: unknown,
    engineResult?: string,
    failure?: string,
  ): Promise<RunManifest> {
    if (this.terminal || status === RunStatus.Running) throw new Error('Invalid run transition.');
    this.terminal = true;
    const result = manifestSchema.parse(
      this.secrets.json({
        ...this.manifest,
        status,
        completedAt: new Date().toISOString(),
        engineResult,
        failure,
      }),
    );
    await this.atomic(
      join(this.directory, 'summary.json'),
      JSON.stringify(this.secrets.json(summary)),
    );
    await this.atomic(join(this.directory, 'manifest.json'), JSON.stringify(result));
    return result;
  }

  private async case(executionId: string): Promise<string> {
    if (this.terminal || !this.allowed.has(digest.parse(executionId)))
      throw new Error('Unknown or closed execution.');
    const relative = `cases/${executionId}`;
    const path = join(this.directory, relative);
    await mkdir(path, { recursive: true, mode: 0o700 });
    return SafeFiles.directory(this.directory, relative);
  }

  private async atomic(target: string, content: string): Promise<void> {
    const staging = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(staging, content, { flag: 'wx', mode: 0o600 });
      await rename(staging, target);
    } finally {
      await rm(staging, { force: true });
    }
  }
}
