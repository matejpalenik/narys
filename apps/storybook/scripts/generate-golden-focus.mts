import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ProjectionReference, type PolicyPins } from '@narys/projection/reference';
import type { ProjectionScene } from '@narys/projection/model';
import type { Snapshot } from '@narys/semantic-model';
import { BankAccountFixture } from '@narys/semantic-model/reference/bank-account-fixture';

const journey = new URL(import.meta.resolve('@narys/projection/fixtures/golden-journey.json'));
const projection = new URL('../', journey);

function read<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, projection), 'utf8')) as T;
}

BankAccountFixture.writeGeneratedFiles();
const manifest = read<{ scenes: Record<string, { file: string }> }>('golden/journey.json');
const projector = new ProjectionReference(
  read<Snapshot>(import.meta.resolve('@narys/semantic-model/fixtures/bank-account.sir.json')),
  read<ConstructorParameters<typeof ProjectionReference>[1]>('mapping-registry.json'),
  read<PolicyPins>('contract/generated/policy-pins.json'),
);

const focusGroups = [
  ['exception-detailed', ['Handle failure']],
  ['switch-detailed', ['DEPOSIT', 'FREEZE', 'UNFREEZE']],
  ['persistence-decision', ['No operations processed']],
  ['dry-run-decision', ['Dry run']],
  ['skip-decision', ['Evaluate withdrawal and account status']],
] as const;

const output = focusGroups.flatMap(([from, labels]) => {
  const descriptor = manifest.scenes[from];
  assert(descriptor);
  const scene = read<ProjectionScene>(`golden/${descriptor.file}`);
  assert.equal(scene.kind, 'graph');
  assert(scene.kind === 'graph');
  return labels.map((label) => {
    const node = scene.nodes.find((item) => item.label === label);
    assert(node?.identity === 'primary');
    const action = node.navigation.find((item) => item.kind === 'open-focus');
    assert(action);
    const destination = projector.flow({
      ...scene.request,
      detail: action.detail,
      scope: {
        ...scene.request.scope,
        anchor: { kind: 'record', recordId: action.anchorId },
        lens: action.lens,
        perspective: action.perspective,
      },
    });
    projector.verify(destination);
    return { fromSceneId: scene.sceneId, selectedNodeId: node.id, label, scene: destination };
  });
});

const destination = new URL('../src/golden/additional-focus.json', import.meta.url);
const serialized = JSON.stringify(output, null, 2) + '\n';
if (process.argv.includes('--check')) {
  assert.equal(readFileSync(destination, 'utf8'), serialized);
} else {
  const temporary = mkdtempSync(new URL('.additional-focus-', destination));
  const fixture = join(temporary, 'additional-focus.json');

  try {
    writeFileSync(fixture, serialized);
    renameSync(fixture, destination);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}
