import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { SirIntegrityError } from '@narys/semantic-model/domain/sir-integrity-error';
import { SirRdfStatements } from '@narys/semantic-model/domain/sir-rdf-statements';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';

const read = vi.fn(() =>
  readFileSync(new URL(import.meta.resolve('@narys/semantic-model/fixtures/bank-account.ts'))),
);
const schema = new SirSnapshotSchema();
const golden = schema.decode(
  readFileSync(
    new URL(import.meta.resolve('@narys/semantic-model/fixtures/bank-account.sir.json')),
    'utf8',
  ),
);
const { snapshotId: goldenId, ...body } = golden;
const origin = {
  repository: 'synthetic:bank-account-example',
  revision: 'sha256:400c7565f2c15b017278a24e600b911ae4e1f155afdf8dd051517cb72e06cbe4',
};

describe('canonical SIR draft', () => {
  it('owns all descendants even if the producer already froze a container', () => {
    const input = structuredClone(body);
    Object.freeze(input.provenance);
    const candidate = SirDraft.assemble(input).candidate();
    expect(candidate.snapshotId).toBe(goldenId);
    const supports = input.provenance.facts[0]?.supports;
    if (!supports) throw new Error('Missing fixture support');
    expect(Reflect.set(supports, 'length', 0)).toBe(false);
    expect(candidate.provenance.facts[0]?.supports).toEqual(golden.provenance.facts[0]?.supports);
  });

  it('rejects getter-backed facts that could change after freeze', () => {
    const input = structuredClone(body);
    Object.defineProperty(input.provenance, 'facts', { get: () => body.provenance.facts });
    expect(() => SirDraft.assemble(input)).toThrow(TypeError);
  });

  it('rejects a producer body that includes a preassigned identity', () => {
    expect(() => SirDraft.assemble(structuredClone(golden))).toThrow(SirIntegrityError);
  });

  it('preserves canonical set order and multiplicity across large mixed runs', () => {
    const items = Array.from(
      { length: 17000 },
      (_, i) =>
        [
          { a: 1, b: [3, 2, 1] },
          { a: 10 },
          { a: 1 },
          { a: '😀' },
          { a: '\ue000' },
          { a: { b: i } },
          i,
          [i % 3, i],
          null,
          false,
          'quoted "value"',
          {},
          { b: i % 4, a: 1 },
          { a: -10 },
        ][i % 14],
    );
    const ordered = items.map((item) => CanonicalIdentity.serialize(item)).sort();
    const expected = '[' + ordered.join(',') + ']';
    expect(CanonicalIdentity.snapshotId(items)).toBe(
      'urn:narys:sir:snapshot:' + CanonicalIdentity.sha256(expected),
    );
  });

  it('keeps inverse assertions and associations exactly once when grouping by subject', () => {
    const grouped = [...SirRdfStatements.bySubject(golden)].flatMap(({ statements }) => statements);
    expect(grouped.map(SirRdfStatements.key).sort()).toEqual(
      SirRdfStatements.assertedBy(golden).map(SirRdfStatements.key).sort(),
    );
  });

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
    const association = golden.associations.find(
      (entry) => entry.kind === AssociationKinds.StructuralPart,
    );
    const component = golden.records.find((entry) => entry.kind === RecordKinds.ClassDeclaration);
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

  it('replays a historical snapshot with explicit support from the v1 materialization', () => {
    const draft = SirDraft.reconstruct(golden);
    const replay = SirDraft.assemble(draft.compact().expand());
    expect(replay.assembly.id).toBe(draft.assembly.id);
    expect(replay.candidate().snapshotId).toBe(goldenId);
    expect(CanonicalIdentity.serialize(replay.candidate())).toBe(
      CanonicalIdentity.serialize(golden),
    );
  });

  it('requires supporting provenance for every asserted canonical fact', () => {
    const [removed, ...facts] = golden.provenance.facts;
    if (removed === undefined) throw new Error('Missing fixture provenance');
    const changed = { ...body, provenance: { ...body.provenance, facts } };
    expect(() =>
      SirDraft.reconstruct({ ...changed, snapshotId: CanonicalIdentity.snapshotId(changed) }),
    ).toThrow(/provenance/i);
  });

  it('accepts registered implications with support and rejects a duplicate implication', () => {
    const asserted = SirRdfStatements.assertedBy(golden);
    const explicitKeys = new Set(asserted.map(SirRdfStatements.key));
    const implied = SirRdfStatements.closure(asserted).find(
      (statement) =>
        statement.predicate === 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type' &&
        !explicitKeys.has(SirRdfStatements.key(statement)),
    );
    const support = body.provenance.facts[0]?.supports;
    if (implied === undefined || support === undefined)
      throw new Error('Missing fixture implication');
    const fact = {
      subjectId: CanonicalIdentity.decodeRecordId(implied.subject),
      predicateIri: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type' as const,
      object: implied.object,
      supports: support,
    };
    const changed = {
      ...body,
      provenance: { ...body.provenance, facts: [...body.provenance.facts, fact] },
    } satisfies Omit<Snapshot, 'snapshotId'>;
    const duplicate = {
      ...body,
      provenance: { ...body.provenance, facts: [...body.provenance.facts, fact, fact] },
    } satisfies Omit<Snapshot, 'snapshotId'>;
    const extended = SirDraft.reconstruct({
      ...changed,
      snapshotId: CanonicalIdentity.snapshotId(changed),
    });
    expect(extended).toBeDefined();
    expect(extended.assembly.id).not.toBe(SirDraft.reconstruct(golden).assembly.id);
    expect(SirDraft.assemble(extended.compact().expand()).candidate().snapshotId).toBe(
      extended.candidate().snapshotId,
    );
    expect(() =>
      SirDraft.reconstruct({ ...duplicate, snapshotId: CanonicalIdentity.snapshotId(duplicate) }),
    ).toThrow(/unique established fact/i);
  });

  it('rejects a control-flow transition whose pending completion cannot enter cleanup', () => {
    const transition = golden.records.find(
      (record) =>
        record.kind === RecordKinds.ControlFlowTransition &&
        record.transitionKind === 'finally-resume',
    );
    if (
      transition?.kind !== RecordKinds.ControlFlowTransition ||
      transition.cleanup === undefined
    ) {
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
    const association = golden.associations.find(
      (entry) => entry.kind === AssociationKinds.StructuralPart,
    );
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
