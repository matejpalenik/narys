import { setTimeout as sleep } from 'node:timers/promises';

import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';

import { WorkerEnvironmentParser } from './config/worker-environment';
import { WorkspaceWorker } from './feature/architecture/infrastructure/runtime/analysis-worker-runtime';
import { LocalWorkerEnvironment } from './local-environment';

class WorkspaceWorkerProcess {
  private constructor() {}

  public static async run(args: readonly string[], signal: AbortSignal): Promise<void> {
    if (args.includes('--local')) LocalWorkerEnvironment.load();

    const watch = args.includes('--watch');
    const pollArgument = args.find((argument) => argument.startsWith('--poll-ms='));
    const pollMs =
      pollArgument === undefined ? 2_000 : Number(pollArgument.slice('--poll-ms='.length));
    if (!Number.isSafeInteger(pollMs) || pollMs < 250 || pollMs > 60_000) {
      throw new Error('Worker poll interval must be between 250 and 60000 milliseconds.');
    }

    const environment = WorkerEnvironmentParser.parse(process.env);
    const database = PostgresDatabase.open(environment.DATABASE_URL);
    let worker: WorkspaceWorker | undefined;
    try {
      await database.verify();
      worker = new WorkspaceWorker(environment, database.db);
      do {
        try {
          const result = await worker.runOnce(signal);
          if (!watch) {
            process.stdout.write(`${result.kind}\n`);
            break;
          }
          if (result.kind === 'idle') await WorkspaceWorkerProcess.#wait(pollMs, signal);
        } catch {
          process.stderr.write('Worker cycle failed; queued work remains available for retry.\n');
          if (!watch) {
            process.exitCode = 1;
            break;
          }
          await WorkspaceWorkerProcess.#wait(pollMs, signal);
        }
      } while (watch && !signal.aborted);
    } finally {
      worker?.close();
      await database.close();
    }
  }

  static async #wait(milliseconds: number, signal: AbortSignal): Promise<void> {
    try {
      await sleep(milliseconds, undefined, { signal });
    } catch (error: unknown) {
      if (!signal.aborted) throw error;
    }
  }
}

const controller = new AbortController();
const stop = () => controller.abort();
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
try {
  await WorkspaceWorkerProcess.run(process.argv, controller.signal);
} finally {
  process.removeListener('SIGTERM', stop);
  process.removeListener('SIGINT', stop);
}
