import { describe, expect, it } from 'vitest';
import verifyExtraction, {
  type RecordedEvaluationInput,
} from '../../../legacy/extraction/assertions';
import { ExtractionEvidence } from '../../../legacy/extraction/extraction-evidence';
import { SemanticBindingService } from '../../../../worker/src/feature/semantic-model/application/semantic-binding';
import { SemanticFindingsContract } from '../../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { TypeScriptSirAnalysis } from '../../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { RecordKinds } from '@narys/semantic-model/vocabulary';

const setup = { path: 'apps/narys/src/app/api/workspaces/[workspaceId]/setup/route.ts' };
const commands = { path: 'apps/narys/src/feature/architecture/application/workspace-commands.ts' };
const analysis = { path: 'apps/narys/src/feature/architecture/application/repository-analysis.ts' };
const worker = {
  path: 'apps/narys/src/feature/architecture/infrastructure/runtime/analysis-worker-runtime.ts',
};
const indexStore = {
  path: 'apps/narys/src/feature/architecture/infrastructure/stores/repository-analysis-store-sqlite.ts',
};
const extractionStore = {
  path: 'apps/narys/src/feature/architecture/infrastructure/stores/extraction-store-sqlite.ts',
};
const admission = {
  path: 'apps/narys/src/feature/architecture/application/extraction-admission.ts',
};
const composition = {
  path: 'apps/narys/src/feature/architecture/infrastructure/stores/mapping-composition-sqlite.ts',
};
const receiptWrite = { ...extractionStore, from: 765, to: 773 };
const receiptRead = { ...composition, from: 96, to: 113 };
const sealedPublication = { ...composition, from: 512, to: 528 };
const dueSelection = {
  id: 'due-selection',
  kind: RecordKinds.CallSite,
  written: 'runnable.find',
  source: [{ ...analysis, from: 293, to: 293 }],
};
const runnableSelection = {
  id: 'runnable-selection',
  kind: RecordKinds.CallSite,
  written: 'this.runnable',
  source: [{ ...analysis, from: 292, to: 292 }],
};
const dueScope = [{ name: 'RepositoryExtraction.runDueWork', source: [analysis] }];
const dueEvidence = [{ ...analysis, from: 287, to: 294 }];
const behaviorGroup = {
  id: 'due-work',
  label: 'Choose eligible investigation work',
  purpose: 'Select a runnable investigation when its retry time is due.',
  scope: dueScope,
  members: [runnableSelection, dueSelection],
  support: dueEvidence,
};
const interpretation = {
  occurrence: dueSelection,
  description: 'Select the first runnable investigation whose retry time has arrived.',
  scope: dueScope,
  support: dueEvidence,
};

class RecordedEvaluationFixture {
  private constructor() {}

  public static evaluation(overrides?: {
    readonly route?: typeof setup;
    readonly memberPaths?: readonly (typeof commands)[];
    readonly handoffKeys?: readonly string[];
    readonly handoffFrom?: string;
    readonly claimPaths?: readonly [typeof indexStore, typeof extractionStore];
    readonly finalCallable?: string;
    readonly includeContinuation?: boolean;
    readonly publicationFrom?: string;
    readonly publicationMechanism?: 'handoff' | 'local';
    readonly publicationClaim?: typeof extractionStore;
    readonly checkpointWrite?: {
      readonly path: string;
      readonly from: number;
      readonly to: number;
    };
  }): RecordedEvaluationInput {
    return {
      dataset: 'narys',
      revision: '84f4d3eb95254e53902496a1d6b0a66125e66f71',
      snapshotId: `urn:narys:sir:snapshot:${'a'.repeat(64)}`,
      mode: 'recorded',
      admission: 'sealed',
      published: true,
      runtimeWorkItems: 0,
      outcome: {
        evidence: { findings: { digest: 'b'.repeat(64), count: 8, bound: 7, withheld: 1 } },
      },
      evidence: {
        architecture: [
          {
            id: 'component',
            kind: RecordKinds.Component,
            label: 'Onboarding',
            description: 'Configure and analyze a workspace.',
            members: (overrides?.memberPaths ?? [commands, analysis]).map((path) => ({
              source: [path],
            })),
          },
        ],
        capabilities: [
          {
            id: 'configure',
            label: 'Configure',
            implementations: [{ name: 'WorkspaceCommands.configure', source: [commands] }],
          },
          {
            id: 'analyze',
            label: 'Analyze',
            implementations: [{ name: 'RepositoryAnalysis.runDueWork', source: [analysis] }],
          },
        ],
        exposures: [
          {
            owner: 'route',
            operation: 'configure',
            callables: [{ name: 'POST', source: [overrides?.route ?? setup] }],
          },
          {
            owner: 'worker',
            operation: 'analyze',
            callables: [{ name: 'runWorkspaceWorkerOnce', source: [worker] }],
          },
        ],
        workflows: [{ id: 'workflow', objective: 'Index a pinned revision.', entries: ['setup'] }],
        steps: [
          { id: 'setup', workflow: 'workflow', source: [setup], callable: [] },
          {
            id: 'claim',
            workflow: 'workflow',
            source: [analysis],
            callable: [{ name: 'RepositoryAnalysis.runDueWork', source: [analysis] }],
          },
          { id: 'extract', workflow: 'workflow', source: [analysis], callable: [] },
          {
            id: 'verify',
            workflow: 'workflow',
            source: [admission],
            callable: [
              {
                name: overrides?.finalCallable ?? 'ExtractionAdmission.check',
                source: [admission],
              },
            ],
          },
          {
            id: 'publish',
            workflow: 'workflow',
            source: [analysis],
            callable: [{ name: 'RepositoryExtraction.stageOrPublish', source: [analysis] }],
          },
        ],
        transitions: [
          {
            workflow: 'workflow',
            from: overrides?.handoffFrom ?? 'setup',
            to: 'claim',
            mechanism: 'handoff',
            witness: RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff,
            evidence: [commands, analysis],
            conditions: [analysis],
            handoff: {
              keys: [...(overrides?.handoffKeys ?? ['workspace_id', 'commit', 'id'])],
              claimedAt: [overrides?.claimPaths?.[0] ?? indexStore],
              dispatchedAt: [worker],
              correlation: [commands, analysis],
            },
          },
          ...(overrides?.includeContinuation === false
            ? []
            : [
                {
                  workflow: 'workflow',
                  from: 'claim',
                  to: 'extract',
                  mechanism: 'handoff',
                  witness: RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff,
                  evidence: [analysis, extractionStore],
                  conditions: [extractionStore],
                  handoff: {
                    keys: ['workspace_id', 'commit', 'id'],
                    claimedAt: [overrides?.claimPaths?.[1] ?? extractionStore],
                    dispatchedAt: [worker],
                    correlation: [indexStore, extractionStore],
                  },
                },
                {
                  workflow: 'workflow',
                  from: 'extract',
                  to: 'verify',
                  mechanism: 'invocation',
                  witness: 'CallSite',
                  evidence: [analysis, admission],
                  conditions: [],
                },
                {
                  workflow: 'workflow',
                  from: overrides?.publicationFrom ?? 'verify',
                  to: 'publish',
                  mechanism: overrides?.publicationMechanism ?? 'handoff',
                  witness:
                    overrides?.publicationMechanism === 'local'
                      ? 'ControlFlowTransition'
                      : RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff,
                  evidence: [analysis, extractionStore],
                  conditions: [extractionStore],
                  handoff: {
                    keys: ['workspace_id', 'commit', 'id'],
                    claimedAt: [
                      { ...(overrides?.publicationClaim ?? extractionStore), from: 102, to: 138 },
                    ],
                    admittedAt: [
                      overrides?.checkpointWrite ?? { ...extractionStore, from: 522, to: 526 },
                    ],
                    dispatchedAt: [worker],
                    correlation: [analysis, extractionStore],
                  },
                },
              ]),
        ],
        invocations: [],
        controlTransfers: {},
        behaviorGroups: [behaviorGroup],
        interpretations: [interpretation],
      },
    };
  }

  public static mappedEvaluation(overrides?: {
    readonly write?: typeof receiptWrite;
    readonly read?: typeof receiptRead;
    readonly publication?: typeof sealedPublication;
    readonly publicationCallable?: string;
    readonly receiptKeys?: readonly string[];
  }): RecordedEvaluationInput {
    const baseline = this.evaluation();
    const publication = overrides?.publication ?? sealedPublication;
    return {
      ...baseline,
      evidence: {
        ...baseline.evidence,
        steps: [
          ...baseline.evidence.steps.filter(({ id }) => id !== 'publish'),
          {
            id: 'compose',
            workflow: 'workflow',
            source: [receiptRead],
            callable: [{ name: 'SqliteMappingComposition.advance', source: [composition] }],
          },
          {
            id: 'publish',
            workflow: 'workflow',
            source: [publication],
            callable: [
              {
                name: overrides?.publicationCallable ?? 'SqliteMappingComposition.project',
                source: [publication],
              },
            ],
          },
        ],
        transitions: [
          ...baseline.evidence.transitions.filter(({ to }) => to !== 'publish'),
          {
            workflow: 'workflow',
            from: 'verify',
            to: 'compose',
            mechanism: 'handoff',
            witness: RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff,
            evidence: [receiptWrite, receiptRead],
            conditions: [composition],
            handoff: {
              keys: [
                ...(overrides?.receiptKeys ?? [
                  'commit',
                  'workspace_id',
                  'run_id',
                  'project_scope_id',
                  'ordinal',
                ]),
              ],
              claimedAt: [overrides?.read ?? receiptRead],
              admittedAt: [overrides?.write ?? receiptWrite],
              dispatchedAt: [composition],
              correlation: [receiptWrite, receiptRead],
            },
          },
          {
            workflow: 'workflow',
            from: 'compose',
            to: 'publish',
            mechanism: 'invocation',
            witness: 'CallSite',
            evidence: [composition],
            conditions: [composition],
          },
        ],
      },
    };
  }
}

describe('recorded Narys extraction evaluation', () => {
  it('distinguishes evidenced runtime entries from their implementations', () => {
    expect(verifyExtraction(RecordedEvaluationFixture.evaluation()).pass).toBe(true);
    expect(
      verifyExtraction(RecordedEvaluationFixture.evaluation({ route: worker })).namedScores
        ?.architecture,
    ).toBe(0);
  });

  it('requires both architectural membership and correlated, connected progression', () => {
    expect(
      verifyExtraction(RecordedEvaluationFixture.evaluation({ memberPaths: [commands] }))
        .namedScores?.architecture,
    ).toBe(0);
    expect(
      verifyExtraction(
        RecordedEvaluationFixture.evaluation({ handoffKeys: ['workspace_id', 'id'] }),
      ).namedScores?.workflow,
    ).toBe(0);
    expect(
      verifyExtraction(RecordedEvaluationFixture.evaluation({ handoffFrom: 'unreachable' }))
        .namedScores?.workflow,
    ).toBe(0);
  });

  it('grades the ordered handoffs and concrete verification callable separately', () => {
    expect(
      verifyExtraction(RecordedEvaluationFixture.evaluation()).namedScores?.workflowContinuation,
    ).toBe(1);
    expect(
      verifyExtraction(
        RecordedEvaluationFixture.evaluation({ claimPaths: [extractionStore, indexStore] }),
      ).namedScores?.workflowContinuation,
    ).toBe(0);
    for (const candidate of [
      RecordedEvaluationFixture.evaluation({ claimPaths: [indexStore, indexStore] }),
      RecordedEvaluationFixture.evaluation({ finalCallable: 'ExtractionAdmission.reconcile' }),
      RecordedEvaluationFixture.evaluation({ includeContinuation: false }),
    ]) {
      expect(verifyExtraction(candidate).namedScores).toMatchObject({
        workflow: 1,
        workflowContinuation: 0,
      });
    }
  });

  it('requires publication to be reachable after evidence verification', () => {
    expect(
      verifyExtraction(RecordedEvaluationFixture.evaluation()).namedScores?.workflowPublication,
    ).toBe(1);
    for (const publicationFrom of ['missing', 'extract']) {
      expect(
        verifyExtraction(RecordedEvaluationFixture.evaluation({ publicationFrom })).namedScores,
      ).toMatchObject({
        workflowContinuation: 1,
        workflowPublication: 0,
      });
    }
  });

  it('requires the checkpoint write and claim on the path from verification to publication', () => {
    expect(
      verifyExtraction(RecordedEvaluationFixture.evaluation()).namedScores?.workflowPublication,
    ).toBe(1);
    for (const candidate of [
      RecordedEvaluationFixture.evaluation({ publicationMechanism: 'local' }),
      RecordedEvaluationFixture.evaluation({ publicationClaim: indexStore }),
      RecordedEvaluationFixture.evaluation({
        checkpointWrite: { ...indexStore, from: 522, to: 526 },
      }),
      RecordedEvaluationFixture.evaluation({
        checkpointWrite: { ...extractionStore, from: 160, to: 165 },
      }),
      RecordedEvaluationFixture.evaluation({
        checkpointWrite: { ...extractionStore, from: 471, to: 528 },
      }),
      RecordedEvaluationFixture.evaluation({
        checkpointWrite: { ...extractionStore, from: 344, to: 350 },
      }),
      RecordedEvaluationFixture.evaluation({ checkpointWrite: receiptWrite }),
    ]) {
      expect(verifyExtraction(candidate).namedScores).toMatchObject({
        workflowContinuation: 1,
        workflowPublication: 0,
      });
    }
  });

  it('accepts a completed investigation receipt consumed on the mapped publication path', () => {
    expect(
      verifyExtraction(RecordedEvaluationFixture.mappedEvaluation()).namedScores
        ?.workflowPublication,
    ).toBe(1);
    for (const candidate of [
      RecordedEvaluationFixture.mappedEvaluation({
        write: { ...extractionStore, from: 344, to: 350 },
      }),
      RecordedEvaluationFixture.mappedEvaluation({ read: { ...composition, from: 198, to: 210 } }),
      RecordedEvaluationFixture.mappedEvaluation({
        publication: { ...composition, from: 330, to: 350 },
      }),
      RecordedEvaluationFixture.mappedEvaluation({
        receiptKeys: ['commit', 'workspace_id', 'run_id', 'project_scope_id'],
      }),
      RecordedEvaluationFixture.mappedEvaluation({
        publication: { ...analysis, from: 391, to: 402 },
        publicationCallable: 'RepositoryExtraction.stageOrPublish',
      }),
    ]) {
      expect(verifyExtraction(candidate).namedScores).toMatchObject({
        workflowContinuation: 1,
        workflowPublication: 0,
      });
    }
  });

  it('requires a supported behaviour group for the runnable and due selection in one scope', () => {
    const baseline = RecordedEvaluationFixture.evaluation();
    expect(verifyExtraction(baseline).namedScores?.behaviorGroup).toBe(1);
    for (const behaviorGroups of [
      [],
      [{ ...behaviorGroup, members: [runnableSelection] }],
      [
        {
          ...behaviorGroup,
          members: [
            runnableSelection,
            { ...dueSelection, source: [{ ...analysis, from: 293, to: 305 }] },
          ],
        },
      ],
      [
        {
          ...behaviorGroup,
          scope: [{ name: 'RepositoryAnalysis.runDueWork', source: [analysis] }],
        },
      ],
      [{ ...behaviorGroup, support: [] }],
    ]) {
      expect(
        verifyExtraction({ ...baseline, evidence: { ...baseline.evidence, behaviorGroups } })
          .namedScores,
      ).toMatchObject({
        behaviorGroup: 0,
        interpretation: 1,
      });
    }
  });

  it('requires an admitted interpretation on the pinned due-selection call', () => {
    const baseline = RecordedEvaluationFixture.evaluation();
    expect(verifyExtraction(baseline).namedScores?.interpretation).toBe(1);
    for (const interpretations of [
      [],
      [{ ...interpretation, occurrence: runnableSelection }],
      [{ ...interpretation, occurrence: { ...dueSelection, kind: RecordKinds.Evaluation } }],
      [{ ...interpretation, description: ' ' }],
      [{ ...interpretation, support: [{ ...analysis, from: 150, to: 160 }] }],
    ]) {
      expect(
        verifyExtraction({ ...baseline, evidence: { ...baseline.evidence, interpretations } })
          .namedScores,
      ).toMatchObject({
        behaviorGroup: 1,
        interpretation: 0,
      });
    }
  });

  it('reports absent proposals separately from labels present in the sealed SIR', () => {
    const result = verifyExtraction({
      ...RecordedEvaluationFixture.evaluation(),
      proposals: { behaviorGroups: [], interpretations: [] },
    });

    expect(result.namedScores).toMatchObject({
      discoveredBehaviorGroup: 0,
      discoveredInterpretation: 0,
      behaviorGroup: 1,
      interpretation: 1,
    });
  });

  it('credits exact proposals independently of whether Narys admitted them', () => {
    const baseline = RecordedEvaluationFixture.evaluation();
    const region = { ...analysis, from: 287, to: 294 };
    const runnable = {
      ...analysis,
      kind: 'invocation',
      from: 292,
      to: 292,
      qualifiedSymbol: 'this.runnable',
    };
    const due = {
      ...analysis,
      kind: 'invocation',
      from: 293,
      to: 293,
      columns: { from: 23, to: 87 },
    };
    const group = { region, members: [runnable, due], evidence: [region] };
    const interpretation = { subject: due, evidence: [region] };
    const unbound = { ...baseline.evidence, behaviorGroups: [], interpretations: [] };

    expect(
      verifyExtraction({
        ...baseline,
        evidence: unbound,
        proposals: { behaviorGroups: [group], interpretations: [interpretation] },
      }).namedScores,
    ).toMatchObject({
      discoveredBehaviorGroup: 1,
      discoveredInterpretation: 1,
      behaviorGroup: 0,
      interpretation: 0,
    });
    expect(
      verifyExtraction({
        ...baseline,
        evidence: unbound,
        proposals: {
          behaviorGroups: [{ ...group, members: [runnable, { ...due, to: 294 }] }],
          interpretations: [
            { ...interpretation, subject: { ...due, path: worker.path } },
            { ...interpretation, subject: { ...due, columns: { from: 47, to: 73 } } },
          ],
        },
      }).namedScores,
    ).toMatchObject({ discoveredBehaviorGroup: 0, discoveredInterpretation: 0 });
  });
});

describe('canonical evidence for implementation meaning', () => {
  it.each([
    { type: 'direct description' },
    { type: 'role description', role: 'urn:uuid:9c30617c-1732-5456-8ad4-981d91a09513' },
  ])(
    'exports $type with the exact hosted submission support',
    ({ role }) => {
      const origin = { repository: 'fixture:scheduler', revision: 'fixed' };
      const path = 'scheduler.ts';
      const lines = [
        'export class Scheduler {',
        '  choose(pending: readonly { due: number }[], now: number) {',
        '    const runnable = pending.slice();',
        '    return runnable.find((entry) => entry.due <= now);',
        '  }',
        '}',
      ] as const;
      const code = Buffer.from(lines.join('\n'));
      const startedAt = '2026-12-05T00:00:00.000Z';
      const structure = new TypeScriptSirAnalysis()
        .extract({
          origin,
          startedAt,
          files: [{ path, bytes: code }],
        })
        .candidate();
      const locate = (startLine: number, endLine: number) => ({
        path,
        range: { kind: 'lines', startLine, endLine },
      });
      const citations = [locate(3, 4)];
      const selected = { ...locate(4, 4), kind: 'invocation' };
      const identity = {
        runId: 'offline:semantic-support',
        federationSha256: structure.ontology.federationSha256,
      };
      const submitted = 'a'.repeat(64);
      const fixture = SemanticFindingsContract.decode(
        Buffer.from(
          JSON.stringify({
            ...identity,
            version: 'narys-semantic-findings/v1',
            ontologySelection: [],
            findings: [
              {
                id: 'group',
                kind: 'behavior-group',
                basis: 'inferred',
                name: 'Select work',
                purpose: 'Find the next due item',
                evidence: citations,
                region: {
                  path,
                  kind: 'region',
                  range: {
                    kind: 'columns',
                    startLine: 2,
                    startColumn: lines[1].lastIndexOf('{') + 1,
                    endLine: 5,
                    endColumn: 3,
                  },
                },
                members: [{ ...locate(3, 3), kind: 'invocation' }, selected],
              },
              {
                id: 'meaning',
                kind: 'interpretation',
                basis: 'inferred',
                subject: { kind: 'source', anchor: selected },
                description: 'Take the first item due at or before now.',
                evidence: citations,
                role,
              },
            ],
          }),
        ),
        identity,
      );
      const bound = new SemanticBindingService({
        origin,
        structure,
        source: { read: () => code },
        producer: {
          id: 'test-submission',
          producer: 'codex',
          producerVersion: 'fixture',
          startedAt,
          inputSha256: CanonicalIdentity.sha256(submitted),
        },
      }).bind(fixture);
      expect(bound.dispositions.map(({ status }) => status)).toEqual(['bound', 'bound']);
      const snapshot = new SirSnapshotSchema().payload(bound.draft.candidate());
      const matching = new ExtractionEvidence(snapshot, submitted).describe();
      expect(matching).toMatchObject({
        behaviorGroups: [
          {
            scope: [{ name: 'Scheduler.choose' }],
            support: [{ path, from: 3, to: 4 }],
          },
        ],
        interpretations: [
          {
            occurrence: { kind: 'CallSite', written: 'runnable.find' },
            support: [{ path, from: 3, to: 4 }],
          },
        ],
      });
      const members = matching.behaviorGroups[0]?.members;
      expect(members).toHaveLength(2);
      expect(Object.isFrozen(members)).toBe(true);
      expect(Object.isFrozen(members?.[0]?.source[0])).toBe(true);
      expect(members?.find(({ written }) => written === 'pending.slice')).toMatchObject({
        kind: 'CallSite',
        source: [{ path, from: 3, to: 3 }],
      });
      expect(members?.find(({ written }) => written === 'runnable.find')).toMatchObject({
        kind: 'CallSite',
        source: [{ path, from: 4, to: 4 }],
      });
      for (const submission of [undefined, 'b'.repeat(64)]) {
        expect(new ExtractionEvidence(snapshot, submission).describe()).toMatchObject({
          behaviorGroups: [],
          interpretations: [],
        });
      }
    },
    20_000,
  );
});
