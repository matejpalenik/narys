import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ProjectionReference } from '@narys/projection/reference';
import { Draft202012SchemaGate } from '@narys/projection/reference/schema-gate';
import type { GraphScene, NodeId, ProjectionScene, Scope } from '@narys/projection/model';
import mapping from '@narys/projection/mapping-registry.json' with { type: 'json' };
import rawPins from '@narys/projection/policy-pins.json' with { type: 'json' };
import journey from '@narys/projection/fixtures/golden-journey.json' with { type: 'json' };
import { BankAccountFixture } from '@narys/semantic-model/reference/bank-account-fixture';
import { z } from 'zod';

const policyDigest: Scope['policyDigest'] =
  'aae559fd67e5a78b17bc2f2d033c2c0b1c2e7561ddb51e420db66ca4cc0ce5b4';
const pins = z.object({
  version: z.literal('0.1.0-draft.2'),
  sirSchemaVersion: z.string().min(1),
  policyDigest: z.literal(policyDigest),
  pins: z.record(z.string(), z.string().regex(/^[0-9a-f]{64}$/u)),
});

const focusGroups = [
  ['exception-detailed', ['Handle failure']],
  ['switch-detailed', ['DEPOSIT', 'FREEZE', 'UNFREEZE']],
  ['persistence-decision', ['No operations processed']],
  ['dry-run-decision', ['Dry run']],
  ['skip-decision', ['Evaluate withdrawal and account status']],
] as const;

interface GoldenFocusScene {
  readonly fromSceneId: GraphScene['sceneId'];
  readonly selectedNodeId: NodeId;
  readonly label: string;
  readonly scene: ProjectionScene;
}

/** Replays selected actions from the pinned draft.2 golden journey. */
class GoldenFocusFixtures {
  readonly #projector: ProjectionReference;
  readonly #schema: Draft202012SchemaGate;
  readonly #journeyFile: URL;

  public constructor(
    projector: ProjectionReference,
    schema: Draft202012SchemaGate,
    journeyFile: URL,
  ) {
    this.#projector = projector;
    this.#schema = schema;
    this.#journeyFile = journeyFile;
  }

  public scenes(): readonly GoldenFocusScene[] {
    return focusGroups.flatMap(([from, labels]) => {
      const descriptor = journey.scenes[from];
      const document: unknown = JSON.parse(
        readFileSync(new URL(descriptor.file, this.#journeyFile), 'utf8'),
      );
      const scene = this.#schema.readScene(document);
      assert(scene.kind === 'graph');
      assert.equal(scene.sceneId, descriptor.sceneId);
      assert.equal(scene.scopeId, descriptor.scopeId);
      return labels.map((label) => this.#focus(scene, label));
    });
  }

  #focus(scene: GraphScene, label: string): GoldenFocusScene {
    const node = scene.nodes.find((item) => item.label === label);
    assert(node?.identity === 'primary');
    const action = node.navigation.find((item) => item.kind === 'open-focus');
    assert(action);
    const destination = this.#projector.flow({
      ...scene.request,
      detail: action.detail,
      scope: {
        ...scene.request.scope,
        anchor: { kind: 'record', recordId: action.anchorId },
        lens: action.lens,
        perspective: action.perspective,
      },
    });
    this.#projector.verify(destination);
    return { fromSceneId: scene.sceneId, selectedNodeId: node.id, label, scene: destination };
  }
}

const checkOnly = process.argv.includes('--check');
if (!checkOnly) BankAccountFixture.writeGeneratedFiles();
const fixtures = new GoldenFocusFixtures(
  new ProjectionReference(BankAccountFixture.build().snapshot, mapping, pins.parse(rawPins)),
  new Draft202012SchemaGate(),
  new URL(import.meta.resolve('@narys/projection/fixtures/golden-journey.json')),
);
const output = fixtures.scenes();

const destination = new URL('../fixtures/golden/additional-focus.json', import.meta.url);
const serialized = JSON.stringify(output, null, 2) + '\n';
if (checkOnly) {
  assert.equal(readFileSync(destination, 'utf8'), serialized);
} else {
  const temporary = mkdtempSync(fileURLToPath(new URL('.additional-focus-', destination)));
  const fixture = join(temporary, 'additional-focus.json');

  try {
    writeFileSync(fixture, serialized);
    renameSync(fixture, destination);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}
