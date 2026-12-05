import { strict as assert } from 'node:assert';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  ProjectionReference,
  type PolicyPins,
} from '../../../projection/contract/src/reference.ts';
import type { ProjectionScene } from '../../../projection/contract/generated/model.ts';
import type { Snapshot } from '../../../../sir/executable/generated/model.ts';

const projection = new URL('../../../projection/', import.meta.url);

function read<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, projection), 'utf8')) as T;
}

const manifest = read<{ scenes: Record<string, { file: string }> }>('golden/journey.json');
const projector = new ProjectionReference(
  read<Snapshot>('../../sir/executable/generated/bank-account.sir.json'),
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
if (process.argv.includes('--check')) assert.equal(readFileSync(destination, 'utf8'), serialized);
else writeFileSync(destination, serialized);
