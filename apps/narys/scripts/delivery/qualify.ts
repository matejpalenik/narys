import { resolve } from 'node:path';
import { DeliveryEvidence } from './delivery-evidence';
import { DeliveryQualification } from './delivery-qualification';

try {
  const [plan, directory, ...extra] = process.argv.slice(2);
  if (plan === undefined || directory === undefined || extra.length > 0) {
    throw new Error('Usage: pnpm delivery:qualify PLAN EVIDENCE_DIRECTORY');
  }

  const cwd = DeliveryEvidence.repository();
  const result = await DeliveryQualification.assess(
    await DeliveryEvidence.json(resolve(cwd, plan)),
    resolve(cwd, directory),
  );
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  process.exitCode = result.qualified ? 0 : 1;
} catch (error) {
  process.stderr.write(String(error) + '\n');
  process.exitCode = 2;
}
