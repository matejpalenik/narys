import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '../../../../docs/sir/executable/generated/model';
import { CanonicalIdentity } from '../../src/feature/semantic-model/domain/canonical-identity';
import { SirDraft } from '../../src/feature/semantic-model/domain/sir-draft';
import { SirIntegrityError } from '../../src/feature/semantic-model/domain/sir-integrity-error';
import { SirSnapshotSchema } from '../../src/feature/semantic-model/infrastructure/serialization/sir-snapshot-schema';

const root = new URL('../../../../docs/sir/executable/', import.meta.url);
const read = vi.fn(() => readFileSync(new URL('fixtures/bank-account.ts', root)));
const schema = new SirSnapshotSchema();
const golden = schema.decode(
  readFileSync(new URL('generated/bank-account.sir.json', root), 'utf8'),
);
const { snapshotId: goldenId, ...body } = golden;
const origin = {
  repository: 'synthetic:bank-account-example',
  revision: 'sha256:400c7565f2c15b017278a24e600b911ae4e1f155afdf8dd051517cb72e06cbe4',
};

describe('canonical SIR draft', () => {
  it('reconstructs the golden graph without changing its digest or canonical identities', () => {
    const draft = SirDraft.reconstruct(golden);
    const candidate = draft.candidate();
    expect(candidate.snapshotId).toBe(goldenId);
    expect(candidate.records).toEqual(golden.records);
    expect(Object.isFrozen(candidate.records[0]?.identity)).toBe(true);
    expect(draft.verifyEvidence({ read }, origin, [])).toBe(88);
    expect(read).toHaveBeenCalledOnce();
  });

  it('rejects a second record with the same canonical ID even when the candidate digest matches', () => {
    const [existing] = golden.records;
    if (existing === undefined) throw new Error('Missing fixture records');
    const changed = {
      ...body,
      records: [...body.records, { ...existing, descriptiveName: 'Another name' }],
    };
    expect(() =>
      SirDraft.reconstruct({ ...changed, snapshotId: CanonicalIdentity.snapshotId(changed) }),
    ).toThrow(SirIntegrityError);
  });

  it('rejects a dangling association endpoint even if its identity was recomputed', () => {
    const association = golden.associations.find((entry) => entry.kind === 'StructuralPart');
    const component = golden.records.find((entry) => entry.kind === 'ClassDeclaration');
    if (association === undefined || component === undefined)
      throw new Error('Missing fixture data');
    const changed = {
      ...body,
      records: body.records.filter((record) => record.id !== component.id),
      associations: body.associations.map((entry) =>
        entry === association
          ? {
              ...entry,
              targetId: component.id,
              id: CanonicalIdentity.associationId(entry.kind, entry.sourceId, component.id),
            }
          : entry,
      ),
    } satisfies Omit<Snapshot, 'snapshotId'>;
    expect(() =>
      SirDraft.reconstruct({ ...changed, snapshotId: CanonicalIdentity.snapshotId(changed) }),
    ).toThrow(/endpoint/i);
  });

  it('does not trust matching digest and byte claims after underlying source changes', () => {
    const draft = SirDraft.reconstruct(golden);
    expect(() =>
      draft.verifyEvidence({ read: () => Buffer.from('// different source') }, origin, []),
    ).toThrow(/digest-mismatch/);
  });

  it('requires supporting provenance for every asserted canonical fact', () => {
    const [removed, ...facts] = golden.provenance.facts;
    if (removed === undefined) throw new Error('Missing fixture provenance');
    const changed = { ...body, provenance: { ...body.provenance, facts } };
    expect(() =>
      SirDraft.reconstruct({ ...changed, snapshotId: CanonicalIdentity.snapshotId(changed) }),
    ).toThrow(/provenance/i);
  });

  it('rejects a control-flow transition whose pending completion cannot enter cleanup', () => {
    const transition = golden.records.find(
      (record) =>
        record.kind === 'ControlFlowTransition' && record.transitionKind === 'finally-resume',
    );
    if (transition?.kind !== 'ControlFlowTransition' || transition.cleanup === undefined) {
      throw new Error('Missing fixture cleanup');
    }
    const cleanup = { ...transition.cleanup, token: 'unmatched-token' };
    const changed = {
      ...body,
      records: body.records.map((record) =>
        record === transition ? { ...transition, cleanup } : record,
      ),
    } satisfies Omit<Snapshot, 'snapshotId'>;
    expect(() =>
      SirDraft.reconstruct({ ...changed, snapshotId: CanonicalIdentity.snapshotId(changed) }),
    ).toThrow(/cleanup/i);
  });

  it('rejects cyclic structural containment independently of proposal order and provenance', () => {
    const association = golden.associations.find((entry) => entry.kind === 'StructuralPart');
    if (association === undefined) throw new Error('Missing fixture containment');
    const reverse = {
      ...association,
      sourceId: association.targetId,
      targetId: association.sourceId,
      id: CanonicalIdentity.associationId(
        association.kind,
        association.targetId,
        association.sourceId,
      ),
    };
    const changed = { ...body, associations: [reverse, ...body.associations] };
    expect(() =>
      SirDraft.reconstruct({ ...changed, snapshotId: CanonicalIdentity.snapshotId(changed) }),
    ).toThrow(/containment cycle/i);
  });

  it('does not equate complete coverage with a scope that still has unresolved gaps', () => {
    const changed = {
      ...body,
      coverage: body.coverage.map((entry) => ({ ...entry, status: 'complete' as const })),
    };
    expect(() =>
      SirDraft.reconstruct({ ...changed, snapshotId: CanonicalIdentity.snapshotId(changed) }),
    ).toThrow(/coverage/i);
  });
});
