import { describe, expect, it } from 'vitest';
import { SirProjection } from '@narys/projection/engine';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import pins from '@narys/projection/scoped-policy-pins.json';
import {
  StructureReadBudget,
  VerifiedStructureFacts,
} from '@narys/projection/structural-projection-read';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

const snapshot = new TypeScriptSirAnalysis()
  .extract({
    origin: { repository: 'sample/re-export', revision: '4'.repeat(40) },
    startedAt: '2026-12-05T00:00:00Z',
    files: [
      {
        path: 'entry.ts',
        bytes: Buffer.from(
          "import { publicName as local } from './barrel'; import { missing } from './implementation'; export const value = local;",
        ),
      },
      {
        path: 'barrel.ts',
        bytes: Buffer.from("export { implementation as publicName } from './implementation';"),
      },
      { path: 'implementation.ts', bytes: Buffer.from('export const implementation = 14;') },
    ],
  })
  .candidate();
const entry = snapshot.records.find(
  (row) => row.kind === RecordKinds.SourceModule && row.descriptiveName === 'entry.ts',
);
const target = snapshot.records.find(
  (row) => row.kind === RecordKinds.SourceModule && row.descriptiveName === 'implementation.ts',
);
if (entry === undefined || target === undefined) throw new Error('Missing fixture modules.');
const wire = new ScopedProjectionWire();
const request = wire.request({
  schemaVersion: pins.version,
  scope: {
    snapshotId: snapshot.snapshotId,
    anchor: { kind: 'record', recordId: entry.id },
    lens: 'structure',
    perspective: 'implementation',
    context: { kind: 'contextless' },
    route: [],
    policyVersion: pins.version,
    policyDigest: pins.policyDigest,
  },
  detail: 'overview',
  mode: 'architecture',
  expandedNodeIds: [],
  budget: { maxPrimary: 24, maxNodes: 48, maxEdges: 96 },
});

describe('scoped module references', () => {
  it('retains the checked re-export chain and withholds an unresolved written name', async () => {
    const control = new StructureReadBudget({
      statements: 100,
      rows: 3000,
      items: 3000,
      bytes: 2_000_000,
      timeoutMs: 3000,
    });
    const reader = new InMemoryStructureFacts(snapshot, control);
    const facts = await VerifiedStructureFacts.collect(reader, request, control);
    if (facts.kind !== 'ready') throw new Error(facts.reason);
    const full = wire.scene(
      SirProjection.forScopedRequest(snapshot, request, 'fixture').scene(request),
    );
    const bounded = wire.scene(
      SirProjection.forScopedRequest(facts.value, request, 'fixture').scene(request),
    );
    expect(bounded).toEqual(full);
    if (bounded.kind !== 'graph') throw new Error('Missing scoped module graph.');
    const edges = bounded.edges.filter(
      (edge) => edge.kind === 'relation' && edge.family === 'module-reference',
    );
    expect(edges).toHaveLength(1);
    const edge = edges[0];
    if (edge?.kind !== 'relation') throw new Error('Missing the witnessed module reference.');
    const contribution = edge.contributions[0];
    expect(contribution).toMatchObject({
      sourceId: entry.id,
      targetId: target.id,
      modality: 'static-relation',
    });
    expect(
      contribution?.witness.kind === 'qualified' && contribution.witness.orderedWitness.length,
    ).toBe(7);

    const reference = snapshot.records.find(
      (record) =>
        record.kind === RecordKinds.WrittenModuleReference &&
        record.writtenLocalName === 'publicName',
    );
    if (reference === undefined) throw new Error('Missing the intermediate re-export.');
    const incomplete = {
      ...snapshot,
      records: snapshot.records.filter(({ id }) => id !== reference.id),
    };
    const withheld = wire.scene(
      SirProjection.forScopedRequest(incomplete, request, 'fixture').scene(request),
    );
    if (withheld.kind !== 'graph') throw new Error('Expected the remaining graph.');
    expect(
      withheld.edges.some(
        (candidate) => candidate.kind === 'relation' && candidate.family === 'module-reference',
      ),
    ).toBe(false);
  });
});
