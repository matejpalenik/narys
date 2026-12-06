import { isAbsolute } from 'node:path';
import { parseArgs } from 'node:util';
import { DatabaseSettings } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-settings';
import { SqliteCutover, SqliteCutoverError } from './import-snapshot';

const { values } = parseArgs({ options: { source: { type: 'string' } } });
if (!values.source || !isAbsolute(values.source)) {
  throw new Error('Use --source <absolute path to a consistent SQLite backup>.');
}
const destination = DatabaseSettings.url(process.env.DIRECT_DATABASE_URL, 'DIRECT_DATABASE_URL');
try {
  const result = await SqliteCutover.import(values.source, destination);
  for (const [table, count] of result.tables) process.stdout.write(`${table}\t${count}\n`);
  process.stdout.write(`Verified sealed snapshots\t${result.sealedSnapshots}\n`);
} catch (error) {
  const message =
    error instanceof SqliteCutoverError
      ? error.message
      : 'The SQLite import failed. Review backup integrity, current migrations, and destination privileges.';
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
}
