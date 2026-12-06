import { runWorkspaceWorkerOnce } from './feature/architecture/infrastructure/runtime/analysis-worker-runtime';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { WorkerEnvironmentParser } from './config/worker-environment';
import { useLocalNarysEnvironment } from './local-environment';

if (process.argv.includes('--local')) useLocalNarysEnvironment();

const watch = process.argv.includes('--watch');
const pollArgument = process.argv.find((argument) => argument.startsWith('--poll-ms='));
const pollMs = pollArgument === undefined ? 2_000 : Number(pollArgument.slice('--poll-ms='.length));
if (!Number.isSafeInteger(pollMs) || pollMs < 250 || pollMs > 60_000) {
  throw new Error('Worker poll interval must be between 250 and 60000 milliseconds.');
}

const controller = new AbortController();
const stop = () => controller.abort();
process.once('SIGTERM', stop);
process.once('SIGINT', stop);

async function wait(milliseconds: number): Promise<void> {
  await new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      controller.signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, milliseconds);
    if (controller.signal.aborted) finish();
    else controller.signal.addEventListener('abort', finish, { once: true });
  });
}

const environment = WorkerEnvironmentParser.parse(process.env);
const database = PostgresDatabase.open(environment.DATABASE_URL);
try {
  await database.verify();
  do {
    try {
      const result = await runWorkspaceWorkerOnce({
        environment,
        database,
        signal: controller.signal,
      });
      if (!watch) {
        process.stdout.write(`${result.kind}\n`);
        break;
      }
      if (result.kind === 'idle') await wait(pollMs);
    } catch {
      process.stderr.write('Worker cycle failed; queued work remains available for retry.\n');
      if (!watch) process.exitCode = 1;
      if (!watch) break;
      await wait(pollMs);
    }
  } while (watch && !controller.signal.aborted);
} finally {
  await database.close();
  process.removeListener('SIGTERM', stop);
  process.removeListener('SIGINT', stop);
}
