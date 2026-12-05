import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { ProjectionScene } from '../../../../docs/design/projection/contract/generated/model';
import type {
  InspectorRequest,
  InspectorResponse,
} from '../../../../docs/design/projection/inspector/src/model';
import { SirInspector } from '../../src/feature/semantic-model/application/projection/sir-inspector';
import { SirProjection } from '../../src/feature/semantic-model/application/projection/sir-projection';
import {
  EvidenceRevisions,
  PinnedEvidence,
} from '../../src/feature/semantic-model/domain/source-evidence';
import { ProjectionWire } from '../../src/feature/semantic-model/infrastructure/serialization/projection-wire';
import { SirSnapshotSchema } from '../../src/feature/semantic-model/infrastructure/serialization/sir-snapshot-schema';

const docs = new URL('../../../../docs/', import.meta.url);
const root = new URL('design/projection/contract/', docs);
const snapshot = new SirSnapshotSchema().decode(
  readFileSync(new URL('sir/executable/generated/bank-account.sir.json', docs), 'utf8'),
);
const input = JSON.parse(
  readFileSync(new URL('../inspector/fixtures/inspector-cases.json', root), 'utf8'),
) as Readonly<
  Record<string, { readonly request: InspectorRequest; readonly response: InspectorResponse }>
>;
const manifest = JSON.parse(readFileSync(new URL('../golden/journey.json', root), 'utf8')) as {
  readonly scenes: Readonly<Record<string, { readonly file: string }>>;
};
const sceneById = new Map(
  Object.values(manifest.scenes).map(({ file }) => {
    const scene = JSON.parse(
      readFileSync(new URL(file, new URL('../golden/', root)), 'utf8'),
    ) as ProjectionScene;
    return [scene.sceneId, scene];
  }),
);
const origin = snapshot.records.find((record) => record.id === snapshot.sourceRevisionId);
if (origin?.kind !== 'SourceRevision') throw new Error('Missing fixture origin');
const sourceOrigin = {
  repository: origin.repositoryIdentifier,
  revision: origin.revisionIdentifier,
};
const sourceFile = new URL('sir/executable/fixtures/bank-account.ts', docs);
const wire = new ProjectionWire();

describe('selection-bound inspector', () => {
  for (const [name, { request, response }] of Object.entries(input)) {
    it(`derives ${name} from the projected scene and pinned facts`, () => {
      const expectation = sceneById.get(request.sceneId);
      if (expectation === undefined) throw new Error('Missing pinned scene');
      const scene = wire.scene(new SirProjection(snapshot, 'fixture').scene(expectation.request));
      const evidence = new PinnedEvidence(EvidenceRevisions.create(sourceOrigin, []), {
        read: () => readFileSync(sourceFile),
      });
      const inspector = new SirInspector(snapshot, scene, evidence);
      expect(wire.inspection(inspector.inspect(request))).toEqual(response);
    });
  }

  it('rejects an unrelated span before opening source', () => {
    const example = input['claim-source'];
    if (example?.request.section !== 'source') throw new Error('Missing source case');
    const { request } = example;
    const scene = sceneById.get(request.sceneId);
    const unrelated = snapshot.records.find(
      (record) => record.kind === 'SourceSpan' && record.id !== request.evidenceId,
    );
    if (scene === undefined || unrelated === undefined) throw new Error('Missing fixture inputs');
    const read = vi.fn(() => readFileSync(sourceFile));
    const evidence = new PinnedEvidence(EvidenceRevisions.create(sourceOrigin, []), { read });
    expect(() =>
      new SirInspector(snapshot, scene, evidence).inspect({ ...request, evidenceId: unrelated.id }),
    ).toThrow(/citation/);
    expect(read).not.toHaveBeenCalled();
  });

  it('discloses a verified excerpt that is too large for the pinned wire shape', () => {
    const example = input['claim-source']?.response;
    if (example?.section !== 'source' || example.data.status !== 'verified')
      throw new Error('Missing verified source fixture');
    const exact = { ...example, data: { ...example.data, excerpt: '😀'.repeat(4096) } };
    expect(wire.inspection(exact)).toEqual(exact);
    const above = { ...example, data: { ...example.data, excerpt: '😀'.repeat(4097) } };
    expect(wire.inspection(above)).toEqual({
      ...example,
      data: { location: example.data.location, status: 'too-large' },
    });
  });
});
