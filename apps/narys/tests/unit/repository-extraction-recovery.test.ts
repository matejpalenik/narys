import { describe, expect, it, vi } from 'vitest';
import { ManagedServiceUnavailable } from '../../src/feature/architecture/application/extraction-ports';
import type {
  ExtractionProtocol,
  ExtractionScope,
  ExtractionStore,
  ManagedExtractionPort,
  TaskAttempt,
} from '../../src/feature/architecture/application/extraction-ports';
import {
  RepositoryExtraction,
  type ArtifactDigest,
  type IndexedRevision,
} from '../../src/feature/architecture/application/repository-analysis';
import {
  AnalysisPhase,
  AnalysisScopeStatus,
} from '../../src/feature/architecture/domain/repository-analysis';

const digest = 'a'.repeat(64) as ArtifactDigest;
const indexed: IndexedRevision = {
  run: {
    runId: 'run',
    workspaceId: 'workspace',
    source: {
      branch: 'main',
      commit: 'a'.repeat(40),
      sourceCodeRepository: {
        id: 'example/project',
        owner: 'example',
        name: 'project',
        url: 'https://github.com/example/project',
      },
    },
  },
  inventory: digest,
  registry: digest,
  index: digest,
  projectScopeIds: ['scope'],
};
const attempt: TaskAttempt = {
  run: indexed.run,
  scopeId: 'scope',
  taskId: 'select',
  attemptId: 'attempt',
  mode: 'select',
  request: digest,
  submissionKey: 'key',
  selection: null,
  sourceComplete: true,
};

function fixture(
  remote: ManagedExtractionPort,
  start: Partial<ExtractionScope> = {},
  includePeer = false,
) {
  let scopes: readonly ExtractionScope[] | null = [
    {
      id: 'scope',
      label: 'Application',
      root: '.',
      phase: AnalysisPhase.Selection,
      status: AnalysisScopeStatus.Running,
      reason: null,
      index: digest,
      deadline: 900_000,
      attempt,
      sessionId: 'session',
      turnId: 'turn',
      records: null,
      ...start,
    },
  ];
  const primary = scopes[0];
  if (includePeer && primary)
    scopes = [...scopes, { ...primary, id: 'peer', sessionId: 'peer-session' }];
  let due = 0;
  const publish = vi.fn<ExtractionStore['publish']>(() => true);
  const prepare = vi.fn<ExtractionProtocol['prepare']>(() =>
    Promise.resolve({ ...attempt, attemptId: 'retry' }),
  );
  const worker = new RepositoryExtraction({
    store: {
      lease: (now) =>
        now < due ? undefined : { indexed, fence: 'fence', workspaceVersion: 1, scopes },
      save: (_lease, next, nextDue) => {
        scopes = next;
        due = nextDue;
        return true;
      },
      publish,
      stageProjection: () => {
        throw new Error('No projected map in this recorder.');
      },
    },
    protocol: {
      prepare,
      plan: () => {
        throw new Error('Already planned');
      },
      acceptSelection: () => {
        throw new Error('No artifact');
      },
      check: () => {
        throw new Error('No artifact');
      },
      compose: () => Promise.resolve({ map: null, resolvedBindings: [] }),
    },
    remote,
    artifacts: {
      read: () => {
        throw new Error('No artifact');
      },
      write: () => Promise.resolve(digest),
    },
    registry: digest,
  });
  const signal = new AbortController().signal;
  return {
    tick: (now: number) => worker.runDueWork({ now, signal }),
    scope: () => scopes?.find(({ id }) => id === 'scope'),
    publish,
    prepare,
  };
}

describe('hosted first-map recovery', () => {
  it('saves confirmed staging progress when a scope stalls and advances another scope first', async () => {
    const receipt = {
      environmentId: 'env-primary',
      uploadedPaths: ['/workspace/inputs/source/entry.ts'],
    };
    const start = vi
      .fn<ManagedExtractionPort['start']>()
      .mockImplementationOnce((input) => {
        input.rememberStaging?.(receipt);
        throw new Error('upload interrupted');
      })
      .mockResolvedValue(undefined);
    const local = fixture(
      {
        reserve: () => Promise.resolve('session'),
        start,
        observe: () => Promise.resolve({ kind: 'waiting' }),
      },
      { turnId: null },
      true,
    );
    await local.tick(10);
    expect(local.scope()).toMatchObject({ staging: receipt, deadline: 900_000 });
    await local.tick(11);
    await local.tick(5_011);
    expect(start.mock.calls.map(([input]) => input.sessionId)).toEqual([
      'session',
      'peer-session',
      'session',
    ]);
    expect(start.mock.calls[2]?.[0]).toMatchObject({ staging: receipt });
  });

  it('resumes the same attempt after a transient outage outlasts the active-turn deadline', async () => {
    const reserve = vi
      .fn<ManagedExtractionPort['reserve']>()
      .mockRejectedValueOnce(new ManagedServiceUnavailable(0))
      .mockResolvedValue('recovered-session');
    const local = fixture(
      {
        reserve,
        start: () => Promise.resolve(undefined),
        observe: () => Promise.resolve({ kind: 'waiting' }),
      },
      { sessionId: null, turnId: null },
    );
    await local.tick(899_999);
    expect(local.scope()).toMatchObject({
      status: AnalysisScopeStatus.Running,
      attempt,
      deadline: 0,
    });
    await local.tick(900_001);
    expect(reserve).toHaveBeenCalledTimes(1);
    await local.tick(905_000);
    await local.tick(905_001);
    expect(reserve.mock.calls.map(([assigned]) => assigned.attemptId)).toEqual([
      'attempt',
      'attempt',
    ]);
    expect(local.scope()?.sessionId).toBe('recovered-session');
    expect(local.publish).not.toHaveBeenCalled();
  });

  it('retains a bounded retry for an explicitly retryable completed turn', async () => {
    const observe = vi.fn<ManagedExtractionPort['observe']>(() =>
      Promise.resolve({ kind: 'failed', retryable: true, reasonCode: 'turn-failed' }),
    );
    const local = fixture({
      reserve: () => Promise.resolve('retry-session'),
      start: () =>
        Promise.resolve({
          sessionId: 'retry-session',
          turnId: 'retry-turn',
          artifactPath: 'artifact',
        }),
      observe,
    });
    await local.tick(10);
    expect(local.scope()).toMatchObject({
      status: AnalysisScopeStatus.Running,
      attempt: null,
      recoveryAttempts: 1,
    });
    for (let now = 5_010; now <= 5_015; now++) await local.tick(now);
    expect(local.prepare).toHaveBeenCalledOnce();
    expect(observe).toHaveBeenCalledTimes(2);
    expect(local.scope()?.status).toBe(AnalysisScopeStatus.Failed);
  });
});
