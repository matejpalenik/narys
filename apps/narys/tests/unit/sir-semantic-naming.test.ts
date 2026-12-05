import { describe, expect, it } from 'vitest';
import { CanonicalIdentity } from '../../src/feature/semantic-model/domain/canonical-identity';
import { SirSemanticNaming } from '../../src/feature/semantic-model/domain/sir-semantic-naming';
import { TypeScriptSirAnalysis } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

const origin = { repository: 'demo/project', revision: 'a'.repeat(40) };
const startedAt = '2026-12-05T00:00:00Z';
const structural = new TypeScriptSirAnalysis()
  .extract({
    origin,
    startedAt,
    files: [{ path: 'example.ts', bytes: Buffer.from('export function balance() { return 1 }') }],
  })
  .candidate();
const producer = {
  id: 'checked-codex',
  producer: 'codex',
  producerVersion: 'recorded',
  startedAt,
  inputSha256: CanonicalIdentity.sha256('fixture'),
};

describe('canonical semantic naming authority', () => {
  it('allocates evidenced components and operations in the canonical model', () => {
    const candidate = new TypeScriptSirAnalysis()
      .extract({
        origin,
        startedAt,
        files: [
          {
            path: 'service.ts',
            bytes: Buffer.from('export class Service { save() { return 1 } }'),
          },
        ],
      })
      .candidate();
    const naming = new SirSemanticNaming(candidate);
    const task = naming.task();
    const component = task?.slots.find((slot) => slot.kinds.includes('Component'));
    const operation = task?.slots.find((slot) => slot.kinds.includes('Operation'));
    if (task === undefined || component === undefined || operation === undefined)
      throw new Error('Missing trusted semantic slots.');
    const evidence = naming.handles().records.find((entry) => entry.handle === operation.anchor)
      ?.evidenceHandles[0];
    const boundary = naming.handles().records.find((entry) => entry.handle === component.anchor)
      ?.evidenceHandles[0];
    if (evidence === undefined || boundary === undefined) throw new Error('Missing slot evidence.');
    const proposals = [
      {
        kind: 'assertAssociation',
        associationKind: 'ExposesOperation',
        sourceHandle: component.handle,
        targetHandle: operation.handle,
        contextHandle: null,
        evidenceHandles: [evidence],
      },
      {
        kind: 'proposeRecord',
        recordKind: 'Component',
        handle: component.handle,
        anchorHandle: component.anchor,
        contextHandle: null,
        evidenceHandles: [boundary],
      },
      {
        kind: 'proposeRecord',
        recordKind: 'Operation',
        handle: operation.handle,
        anchorHandle: operation.anchor,
        contextHandle: null,
        evidenceHandles: [evidence],
      },
    ] as const;
    const batch = { taskId: task.taskId, proposals };
    const result = naming.assemble(producer, batch).candidate();
    const part = result.records.find(({ kind }) => kind === 'Component');
    const capability = result.records.find(({ kind }) => kind === 'Operation');
    const implementation = result.records.find(({ kind }) => kind === 'Callable');
    expect(part).toBeDefined();
    expect(capability).toBeDefined();
    expect(result.associations).toContainEqual(
      expect.objectContaining({
        kind: 'ExposesOperation',
        sourceId: part?.id,
        targetId: capability?.id,
      }),
    );
    expect(result.associations).toContainEqual(
      expect.objectContaining({
        kind: 'ImplementedBy',
        sourceId: capability?.id,
        targetId: implementation?.id,
      }),
    );
    expect(
      naming.assemble(producer, { ...batch, proposals: proposals.toReversed() }).candidate()
        .snapshotId,
    ).toBe(result.snapshotId);
    const [exposure, componentProposal, operationProposal] = proposals;
    const partial = naming
      .assemble(producer, {
        ...batch,
        proposals: [
          exposure,
          componentProposal,
          { ...operationProposal, evidenceHandles: [boundary] },
        ],
      })
      .candidate();
    expect(partial.records.some(({ kind }) => kind === 'Component')).toBe(true);
    expect(partial.records.some(({ kind }) => kind === 'Operation')).toBe(false);
    expect(partial.associations.some(({ kind }) => kind === 'ExposesOperation')).toBe(false);
    expect(partial.records).toContainEqual(
      expect.objectContaining({ kind: 'AnalysisGap', subjectId: partial.sourceRevisionId }),
    );
    const damaged = [
      exposure,
      componentProposal,
      { ...operationProposal, evidenceHandles: [boundary] },
    ] as const;
    expect(
      naming.assemble(producer, { ...batch, proposals: [...damaged].reverse() }).candidate()
        .snapshotId,
    ).toBe(partial.snapshotId);
  });

  it('accepts a description with the exact subject witness and rejects a different span', () => {
    const naming = new SirSemanticNaming(structural);
    const task = naming.task();
    const returned = structural.records.find(({ kind }) => kind === 'Return');
    const decl = structural.records.find(({ kind }) => kind === 'Callable');
    if (task === undefined || returned === undefined || decl === undefined)
      throw new Error('Incomplete naming fixture');
    const handles = naming.handles();
    const subject = handles.records.find(({ recordId }) => recordId === returned.id);
    const unrelated = handles.records.find(({ recordId }) => recordId === decl.id)
      ?.evidenceHandles[0];
    const evidence = subject?.evidenceHandles[0];
    const predicate = task.literals[0]?.iri;
    if (
      subject === undefined ||
      evidence === undefined ||
      unrelated === undefined ||
      predicate === undefined
    )
      throw new Error('Missing evidence grant');
    const proposal = {
      kind: 'assertLiteral' as const,
      subjectHandle: subject.handle,
      predicateIri: predicate,
      value: 'Return current balance',
      contextHandle: null,
      evidenceHandles: [evidence],
    };
    const named = naming
      .assemble(producer, { taskId: task.taskId, proposals: [proposal] })
      .candidate();
    expect(named.records.find(({ id }) => id === returned.id)?.descriptiveName).toBe(
      proposal.value,
    );
    expect(named.records.find(({ id }) => id === decl.id)?.descriptiveName).toBe('balance');
    const rejected = naming
      .assemble(producer, {
        taskId: task.taskId,
        proposals: [{ ...proposal, evidenceHandles: [unrelated] }],
      })
      .candidate();
    expect(rejected.records.find(({ id }) => id === returned.id)?.descriptiveName).toBeUndefined();
    expect(rejected.records).toContainEqual(
      expect.objectContaining({ kind: 'AnalysisGap', subjectId: rejected.sourceRevisionId }),
    );
  });
});
