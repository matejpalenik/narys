import { spawn } from 'node:child_process';
import { lstat, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { ApiProvider, EvaluateTestSuite } from '../../../../vendor/promptfoo/runtime';
import packageInfo from '../../../../vendor/promptfoo/package.json';
import type { EngineReceipt, EngineRow, EvaluationEngine } from '../application/contracts';

/** Owns the project-local Promptfoo database and the supported loopback viewer. */
export class PromptfooLocal {
  public static configure(directory: string): void {
    Object.assign(process.env, {
      PROMPTFOO_CONFIG_DIR: directory,
      PROMPTFOO_DISABLE_TELEMETRY: '1',
      PROMPTFOO_DISABLE_UPDATE: '1',
      PROMPTFOO_DISABLE_REMOTE_GENERATION: 'true',
      PROMPTFOO_DISABLE_SHARING: '1',
      PROMPTFOO_SELF_HOSTED: '1',
      PROMPTFOO_DISABLE_TEMPLATE_ENV_VARS: 'true',
      PROMPTFOO_TRACING_ENABLED: 'false',
    });
  }

  public static async prepare(): Promise<void> {
    const directory = process.env.PROMPTFOO_CONFIG_DIR;
    if (directory === undefined) throw new Error('Promptfoo local storage is not configured.');
    const parent = dirname(directory);
    await mkdir(parent, { recursive: true, mode: 0o700 });
    if (!(await lstat(parent)).isDirectory())
      throw new Error('Promptfoo storage requires a real artifact directory.');
    await mkdir(directory, { recursive: true, mode: 0o700 });
    if (!(await lstat(directory)).isDirectory())
      throw new Error('Promptfoo storage must not be a symbolic link.');
    try {
      const file = await lstat(join(directory, 'promptfoo.db'));
      if (!file.isFile() || file.nlink !== 1)
        throw new Error('Promptfoo database must be a regular local file.');
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    }
  }

  public static async view(args: readonly string[], cwd: string): Promise<number> {
    await this.prepare();
    const preload = new URL('./viewer-loopback.mjs', import.meta.url).href;
    return new Promise((complete, fail) => {
      const environment = Object.fromEntries(
        Object.entries(process.env).filter(([key]) =>
          /^(?:PATH|HOME|USER|SHELL|TERM|TMPDIR|LANG|LC_.*|PROMPTFOO_(?:CONFIG_DIR|DISABLE_.*|SELF_HOSTED|TRACING_ENABLED))$/u.test(
            key,
          ),
        ),
      );
      const child = spawn(
        'pnpm',
        ['exec', 'promptfoo', 'view', '--env-file', '/dev/null', ...args],
        {
          cwd: join(cwd, 'vendor', 'promptfoo'),
          stdio: 'inherit',
          env: { ...environment, NODE_OPTIONS: `--import ${preload}` },
        },
      );
      child.once('error', fail);
      child.once('exit', (code, signal) => complete(signal === null ? (code === 0 ? 0 : 2) : 130));
    });
  }
}

/** Promptfoo schedules the explicit rows and invokes Narys's deterministic assertions. */
export class PromptfooEngine implements EvaluationEngine {
  public readonly version: string = packageInfo.dependencies.promptfoo;

  public async evaluate(
    input: Parameters<EvaluationEngine['evaluate']>[0],
  ): Promise<EngineReceipt> {
    await PromptfooLocal.prepare();
    const { evaluate } = await import('../../../../vendor/promptfoo/runtime');
    const index = new Map(input.rows.map((row) => [row.identity.id, row]));
    const provider: ApiProvider = {
      id: () => 'narys-evaluation',
      callApi: async (id) =>
        index.get(id)?.provide() ?? { error: 'Unexpected execution identity.' },
    };
    const suite: EvaluateTestSuite = {
      description: input.label,
      prompts: ['{{executionId}}'],
      providers: [provider],
      sharing: false,
      writeLatestResults: true,
      tests: input.rows.map((row: EngineRow) => {
        const { id, caseId, variantId, repetition, mode } = row.identity;
        return {
          description: `${caseId} / ${variantId} / ${mode} / ${repetition}`,
          vars: { executionId: id, caseId, variantId, repetition: String(repetition), mode },
          assert: [
            {
              type: 'javascript',
              value: async () => {
                const result = await row.assert();
                return { ...result, score: result.pass ? 1 : 0 };
              },
            },
          ],
        };
      }),
    };
    const record = await evaluate(suite, {
      cache: false,
      maxConcurrency: input.concurrency,
      showProgressBar: false,
      abortSignal: input.signal,
    });
    const summary = await record.toEvaluateSummary();
    if (!record.persisted || record.resultPersistenceFailed)
      throw new Error('Promptfoo did not persist the evaluation for its local viewer.');
    await writeFile(input.outputPath, JSON.stringify(summary), { flag: 'wx', mode: 0o600 });
    return { id: record.id, results: summary.results.length };
  }
}
