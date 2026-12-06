import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const contract = fileURLToPath(new URL('../', import.meta.url));
const projection = resolve(contract, '..');
const sir = resolve(projection, '../sir/executable');
const workspace = mkdtempSync(join(tmpdir(), 'narys-projection-contract-'));

try {
  // The published policy pins the generator bytes. Give that generator its reviewed input layout.
  const stagedProjection = join(workspace, 'docs/design/projection');
  const stagedContract = join(stagedProjection, 'contract');
  const stagedSir = join(workspace, 'docs/sir');
  mkdirSync(join(stagedContract, 'src'), { recursive: true });
  mkdirSync(stagedSir, { recursive: true });
  symlinkSync(sir, join(stagedSir, 'executable'), 'dir');
  for (const path of [
    'mapping-registry.json',
    'navigation/README.md',
    'relationships/edge-policy.json',
  ]) {
    mkdirSync(resolve(stagedProjection, path, '..'), { recursive: true });
    copyFileSync(join(projection, path), join(stagedProjection, path));
  }
  const generator = join(stagedContract, 'src/generate.ts');
  copyFileSync(join(contract, 'src/generate.ts'), generator);
  execFileSync(process.execPath, ['--experimental-strip-types', generator], { stdio: 'inherit' });
  cpSync(join(stagedContract, 'generated'), join(contract, 'generated'), { recursive: true });
} finally {
  rmSync(workspace, { recursive: true, force: true });
}
