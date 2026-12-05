import { describe, expect, it } from 'vitest';
import { SirFactProposalSchema } from '../../src/feature/semantic-model/infrastructure/serialization/sir-fact-proposal-schema';

const predicate = 'urn:uuid:64119edf-b11c-538a-bed9-3a627b7e3262';
const evidence = Array.from({ length: 32 }, (_, index) => `source-${index}`);
const subjects = Array.from({ length: 1100 }, (_, index) => `record-${index}`);
const task = {
  taskId: 'repository-semantics',
  subjects,
  evidence,
  contexts: [],
  slots: [],
  facets: [],
  associations: [],
  references: [],
  vocabulary: [],
  literals: [{ iri: predicate, type: 'string' as const }],
};

describe('repository-wide fact-proposal transport', () => {
  it('keeps large trusted slot grants compact and validates the exact slot and anchor pair', () => {
    const largeTask = {
      ...task,
      evidence: Array.from({ length: 1_100 }, (_, index) => `witness-${index}`),
      slots: subjects.map((anchor, index) => ({
        handle: `slot-${index}`,
        anchor,
        kinds: ['Component'] as const,
      })),
    };
    const proposal = {
      kind: 'proposeRecord',
      handle: 'slot-1099',
      anchorHandle: 'record-1099',
      recordKind: 'Component',
      contextHandle: null,
      evidenceHandles: ['witness-1099'],
    };
    const wire = new SirFactProposalSchema();
    expect(JSON.stringify(wire.schema(largeTask)).split('"witness-1099"')).toHaveLength(2);
    expect(
      wire.decode(largeTask, { taskId: task.taskId, proposals: [proposal] }).proposals,
    ).toEqual([proposal]);
    expect(() =>
      wire.decode(largeTask, {
        taskId: task.taskId,
        proposals: [{ ...proposal, anchorHandle: 'record-0' }],
      }),
    ).toThrow(/proposal/i);
  });

  it('accepts authorized proposals, handles and evidence beyond the provisional limits', () => {
    const proposals = subjects.slice(-300).map((subjectHandle) => ({
      kind: 'assertLiteral',
      predicateIri: predicate,
      subjectHandle,
      value: 'Authenticated operation',
      contextHandle: null,
      evidenceHandles: evidence,
    }));
    expect(new SirFactProposalSchema().decode(task, { taskId: task.taskId, proposals })).toEqual({
      taskId: task.taskId,
      proposals,
    });
  });

  it('rejects invented or out-of-task subjects, source handles, fields and literal types', () => {
    const wire = new SirFactProposalSchema();
    const proposal = {
      kind: 'assertLiteral',
      predicateIri: predicate,
      subjectHandle: 'record-0',
      value: 'An established description',
      contextHandle: null,
      evidenceHandles: [evidence[0]],
    };
    for (const invalid of [
      { ...proposal, subjectHandle: 'unknown' },
      { ...proposal, evidenceHandles: ['unlisted'] },
      { ...proposal, extension: true },
      { ...proposal, value: false },
    ]) {
      expect(() => wire.decode(task, { taskId: task.taskId, proposals: [invalid] })).toThrow(
        /proposal/i,
      );
    }
  });
});
