import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SirReferenceFiles } from '../../reference-sir-files.ts';

const contract = fileURLToPath(new URL('../', import.meta.url));
const projection = resolve(contract, '..');
await SirReferenceFiles.prepare();
const workspace = mkdtempSync(join(tmpdir(), 'narys-projection-contract-'));

try {
  // The published policy pins the generator bytes. Give that generator its reviewed input layout.
  const stagedProjection = join(workspace, 'docs/design/projection');
  const stagedContract = join(stagedProjection, 'contract');
  const stagedExecutable = join(workspace, 'docs/sir/executable');
  mkdirSync(join(stagedContract, 'src'), { recursive: true });
  mkdirSync(join(stagedExecutable, 'inputs'), { recursive: true });
  symlinkSync(SirReferenceFiles.path('generated'), join(stagedExecutable, 'generated'), 'dir');
  for (const path of SirReferenceFiles.workspaceInputs.keys()) {
    symlinkSync(SirReferenceFiles.path(path), join(stagedExecutable, path), 'file');
  }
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
