import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { commandArgs, commandReceipt, DeliveryEvidence, evidenceId } from './delivery-evidence';

class RecordVerification {
  public static async run(args: readonly string[]): Promise<number> {
    const [base, id, output, ...input] = args;
    if (base === undefined || id === undefined || output === undefined || input.length === 0) {
      throw new Error('Usage: pnpm delivery:record BASE ID RECEIPT EXECUTABLE [ARG ...]');
    }

    const [command, ...argv] = commandArgs.parse(input);
    const check = evidenceId.parse(id);
    const revision = await DeliveryEvidence.bind(base);
    const repository = DeliveryEvidence.repository();
    const result = spawnSync(command, argv, { cwd: repository, stdio: 'inherit' });
    const after = await DeliveryEvidence.bind(base);
    if (!DeliveryEvidence.matches(revision, after)) {
      throw new Error('The checkout changed while verification ran.');
    }

    const receipt = commandReceipt.parse({
      schemaVersion: 1,
      revision,
      id: check,
      argv: [command, ...argv],
      exitCode: result.status,
      environment: DeliveryEvidence.environment(),
    });
    await DeliveryEvidence.write(resolve(repository, output), receipt);
    if (result.error !== undefined) process.stderr.write(result.error.message + '\n');
    return result.status ?? 2;
  }
}

try {
  process.exitCode = await RecordVerification.run(process.argv.slice(2));
} catch (error) {
  process.stderr.write(String(error) + '\n');
  process.exitCode = 2;
}
