import { expect, it } from 'vitest';
import {
  IntegrationSourceChecker,
  IntegrationSourceClaimKind,
} from '../../src/feature/architecture/infrastructure/analysis/integration-source-checker';
import { createFlaskJsonComparisonSource } from '../fixtures/flask-json-comparison';

it('checks the Flask response construction transfer and default configuration at both pinned revisions', async () => {
  const input = createFlaskJsonComparisonSource();
  const result = await new IntegrationSourceChecker().compare(input);
  const transfer = result.responsibilityChanges.find(({ before }) => before.owner === 'jsonify()');
  expect(transfer).toBeDefined();
  if (!transfer) throw new Error('No checked transfer from jsonify().');
  expect(transfer.after.owner).toBe('DefaultJSONProvider.response()');
  const before = result.before.observations.find(({ id }) => id === transfer.before.claimId);
  const after = result.after.observations.find(({ id }) => id === transfer.after.claimId);
  expect(before).toMatchObject({
    status: 'supported',
    evidence: {
      revision: input.before.revision,
      path: 'src/flask/json/__init__.py',
      startLine: 300,
    },
  });
  expect(after).toMatchObject({
    status: 'supported',
    evidence: {
      revision: input.after.revision,
      path: 'src/flask/json/provider.py',
      startLine: 308,
    },
  });
  const supportedLocations = result.after.observations
    .filter(({ status }) => status === 'supported')
    .map(({ evidence }) => [evidence?.path, evidence?.startLine]);
  expect(supportedLocations).toContainEqual(['src/flask/app.py', 338]);
  expect(supportedLocations).toContainEqual(['src/flask/app.py', 474]);
  expect(supportedLocations).toContainEqual(['src/flask/json/__init__.py', 341]);
  expect(result.affectedBehavior.map(({ label }) => label)).toEqual(
    expect.arrayContaining([expect.stringContaining('json_provider_class')]),
  );
});

it('reports the specific synthetic orjson assertion as possible divergence with decisive source', async () => {
  const input = createFlaskJsonComparisonSource();
  const result = await new IntegrationSourceChecker().compare({
    ...input,
    recordedClaims: [{ kind: IntegrationSourceClaimKind.defaultSerializer, serializer: 'orjson' }],
  });
  const divergence = result.after.observations.find(
    ({ status }) => status === 'possible-divergence',
  );
  expect(divergence?.description).toContain('orjson');
  expect(divergence?.evidence).toMatchObject({
    revision: input.after.revision,
    path: 'src/flask/json/provider.py',
    startLine: 230,
  });
  expect(divergence?.evidence?.excerpt).toContain('json.dumps');
});

it('keeps a candidate whose provider binding could not be checked unconfirmed', async () => {
  const input = createFlaskJsonComparisonSource();
  const result = await new IntegrationSourceChecker().compare({
    ...input,
    after: {
      ...input.after,
      files: input.after.files.filter(({ path }) => path !== 'src/flask/app.py'),
    },
    recordedClaims: [{ kind: IntegrationSourceClaimKind.defaultSerializer, serializer: 'orjson' }],
  });
  expect(result.responsibilityChanges).toEqual([]);
  const claim = result.after.observations.find(
    ({ title }) => title === 'Recorded default serializer claim',
  );
  expect(claim?.status).toBe('unconfirmed');
  expect(claim?.description).toContain('orjson');
  expect(result.after.observations.some(({ status }) => status === 'possible-divergence')).toBe(
    false,
  );
  expect(result.changes.length).toBeGreaterThan(0);
});

const example = {
  repository: {
    id: 'narys-test',
    owner: 'example',
    name: 'narys',
    url: 'https://github.com/example/narys',
  },
  workspaceId: 'narys-test',
  selectedPath: 'src',
};

it('does not list a retry-limit-only change as an architecture change', async () => {
  const result = await new IntegrationSourceChecker().compare({
    ...example,
    before: {
      revision: 'a'.repeat(40),
      files: [{ path: 'src/worker.ts', content: 'function run() { queue.retry(3); }' }],
    },
    after: {
      revision: 'b'.repeat(40),
      files: [{ path: 'src/worker.ts', content: 'function run() { queue.retry(5); }' }],
    },
  });
  expect(result.complete).toBe(true);
  expect(result.changes).toEqual([]);
});

it('checks a modified unambiguous TypeScript call with stable owning element identity', async () => {
  const result = await new IntegrationSourceChecker().compare({
    ...example,
    before: {
      revision: 'a'.repeat(40),
      files: [{ path: 'src/worker.ts', content: 'function run() { queue.retry(); }' }],
    },
    after: {
      revision: 'b'.repeat(40),
      files: [
        {
          path: 'src/worker.ts',
          content: '// moved a line\nfunction run() { scheduler.retry(); }',
        },
      ],
    },
  });
  expect(result.complete).toBe(true);
  const before = result.before.elements.find(({ name }) => name === 'run()');
  const after = result.after.elements.find(({ name }) => name === 'run()');
  expect(before?.id).toBeDefined();
  expect(after?.id).toBe(before?.id);
  expect(result.changes.map(({ kind }) => kind)).toEqual(
    expect.arrayContaining(['added', 'removed', 'modified']),
  );
});

it('checks a recorded call against only the named owner and requested revision', async () => {
  const result = await new IntegrationSourceChecker().compare({
    ...example,
    before: {
      revision: 'a'.repeat(40),
      files: [{ path: 'src/worker.ts', content: 'function run() { queue.retry(); }' }],
    },
    after: {
      revision: 'b'.repeat(40),
      files: [
        {
          path: 'src/worker.ts',
          content: 'function run() { scheduler.retry(); }\nfunction other() { queue.retry(); }',
        },
      ],
    },
    recordedClaims: [
      {
        kind: IntegrationSourceClaimKind.call,
        side: 'before',
        path: 'src/worker.ts',
        owner: 'run',
        callee: 'queue.retry',
        expected: 'present',
        quotation: 'The prior run called queue.retry.',
      },
      {
        kind: IntegrationSourceClaimKind.call,
        side: 'after',
        path: 'src/worker.ts',
        owner: 'run',
        callee: 'queue.retry',
        expected: 'present',
        quotation: 'Run still calls queue.retry.',
      },
    ],
  });
  const before = result.before.observations.find(({ title }) => title === 'Recorded call claim');
  expect(before?.status).toBe('supported');
  expect(before?.evidence).toMatchObject({
    revision: 'a'.repeat(40),
    excerpt: 'function run() { queue.retry(); }',
  });
  const after = result.after.observations.find(({ title }) => title === 'Recorded call claim');
  expect(after?.status).toBe('possible-divergence');
  expect(after?.evidence).toMatchObject({
    revision: 'b'.repeat(40),
    excerpt: 'function run() { scheduler.retry(); }',
  });
});

it('keeps a call claim unconfirmed when a dynamic dispatch can supply the call', async () => {
  const result = await new IntegrationSourceChecker().compare({
    ...example,
    before: { revision: 'a'.repeat(40), files: [] },
    after: {
      revision: 'b'.repeat(40),
      files: [{ path: 'src/worker.ts', content: 'function run() { registry[route](); }' }],
    },
    recordedClaims: [
      {
        kind: IntegrationSourceClaimKind.call,
        side: 'after',
        path: 'src/worker.ts',
        owner: 'run',
        callee: 'queue.retry',
        expected: 'absent',
        quotation: 'The new worker never calls queue.retry.',
      },
    ],
  });
  expect(result.after.observations).toContainEqual(
    expect.objectContaining({ title: 'Recorded call claim', status: 'unconfirmed' }),
  );
});

it('keeps decisive source missing from the before side from manufacturing an addition', async () => {
  const result = await new IntegrationSourceChecker().compare({
    ...example,
    before: {
      revision: 'a'.repeat(40),
      files: [{ path: 'src/worker.ts', content: 'function run(' }],
    },
    after: {
      revision: 'b'.repeat(40),
      files: [{ path: 'src/worker.ts', content: 'function run() { queue.retry(); }' }],
    },
  });
  expect(result.complete).toBe(false);
  expect(result.changes).toEqual([]);
});

it('compares a configured provider change even when the selected caller file is unchanged', async () => {
  const selected = {
    path: 'pkg/selected.py',
    content:
      'from .globals import current_app\n\ndef run():\n    return current_app.provider.response()\n',
  };
  const filesAt = (provider: string) => [
    selected,
    {
      path: 'pkg/globals.py',
      content: 'from .app import App\ncurrent_app: App = current_application()\n',
    },
    {
      path: 'pkg/providers.py',
      content: [
        'class Initial:',
        '    def response(self):',
        '        return self.initial_result()',
        'class Replacement:',
        '    def response(self):',
        '        return self.replacement_result()',
      ].join('\n'),
    },
    {
      path: 'pkg/app.py',
      content: [
        'from .providers import Initial, Replacement',
        'class App:',
        `    provider_class = ${provider}`,
        '    def __init__(self):',
        '        self.provider = self.provider_class(self)',
      ].join('\n'),
    },
  ];
  const result = await new IntegrationSourceChecker().compare({
    ...example,
    selectedPath: selected.path,
    before: { revision: 'a'.repeat(40), files: filesAt('Initial') },
    after: { revision: 'b'.repeat(40), files: filesAt('Replacement') },
  });
  expect(result.complete).toBe(true);
  expect(result.changes.map(({ kind }) => kind)).toEqual(['modified']);
  const before = result.before.observations.find(({ title }) => title === 'Default implementation');
  const after = result.after.observations.find(({ title }) => title === 'Default implementation');
  expect(before?.evidence?.excerpt).toContain('provider_class = Initial');
  expect(after?.evidence?.excerpt).toContain('provider_class = Replacement');
  expect(result.after.elements.map(({ name }) => name)).toContain('Replacement.response()');
  expect(result.before.elements.map(({ name }) => name)).toContain('Initial.response()');
});

it('keeps checked unchanged relationships in the full area map outside the focused comparison', async () => {
  const unchanged = { path: 'src/report.ts', content: 'function report() { output.write(); }' };
  const result = await new IntegrationSourceChecker().compare({
    ...example,
    before: {
      revision: 'a'.repeat(40),
      files: [unchanged, { path: 'src/worker.ts', content: 'function run() { queue.retry(); }' }],
    },
    after: {
      revision: 'b'.repeat(40),
      files: [
        unchanged,
        { path: 'src/worker.ts', content: 'function run() { scheduler.retry(); }' },
      ],
    },
  });
  expect(result.after.elements.map(({ name }) => name)).not.toContain('report()');
  if (!result.areaAfter) throw new Error('The complete area map is missing.');
  expect(result.areaAfter.elements.map(({ name }) => name)).toContain('report()');
  expect(
    result.areaAfter.observations.every(({ evidence }) => evidence?.revision === 'b'.repeat(40)),
  ).toBe(true);
});

it('leaves the default serializer unconfirmed when its module import can be rebound', async () => {
  const input = createFlaskJsonComparisonSource();
  const result = await new IntegrationSourceChecker().compare({
    ...input,
    after: {
      ...input.after,
      files: input.after.files.map((file) =>
        file.path === 'src/flask/json/provider.py'
          ? {
              ...file,
              content: file.content.replace(
                'import json\n',
                'import json\nif override:\n    import orjson as json\n',
              ),
            }
          : file,
      ),
    },
    recordedClaims: [{ kind: IntegrationSourceClaimKind.defaultSerializer, serializer: 'orjson' }],
  });
  const claim = result.after.observations.find(
    ({ title }) => title === 'Recorded default serializer claim',
  );
  expect(claim?.status).toBe('unconfirmed');
  expect(result.responsibilityChanges.some(({ before }) => before.owner === 'jsonify()')).toBe(
    true,
  );
});

it('keeps one stable symbol and its checked calls across a corroborated declaration rename', async () => {
  const checker = new IntegrationSourceChecker();
  const [beforeRevision, afterRevision, nextRevision] = [
    'a'.repeat(40),
    'b'.repeat(40),
    'c'.repeat(40),
  ] as const;
  const pinned = (revision: string, content: string) => ({
    revision,
    files: [{ path: 'src/worker.ts', content }],
  });

  const beforeContent = 'export function run(id: string) { return queue.retry(id); }';
  const afterContent = 'export function process(id: string) { return queue.retry(id); }';
  const result = await checker.compare({
    ...example,
    before: pinned(beforeRevision, beforeContent),
    after: pinned(afterRevision, afterContent),
  });
  const oldOwner = result.before.elements.find(({ name }) => name === 'run()');
  const newOwner = result.after.elements.find(({ name }) => name === 'process()');
  if (!oldOwner || !newOwner) throw new Error('The comparison is missing a declaration.');
  expect(newOwner.id).toBe(oldOwner.id);
  expect(result.changes.map(({ kind }) => kind)).toEqual(['modified']);
  expect(result.before.relationships.map(({ id }) => id)).toEqual(
    result.after.relationships.map(({ id }) => id),
  );
  const oldEvidence = result.before.observations.find(
    ({ id }) => id === oldOwner.evidenceClaimId,
  )?.evidence;
  const newEvidence = result.after.observations.find(
    ({ id }) => id === newOwner.evidenceClaimId,
  )?.evidence;
  expect(result.changes[0]?.claimId).toBe(newOwner.evidenceClaimId);
  expect(result.after.observations.map(({ id }) => id)).not.toContain(oldOwner.evidenceClaimId);
  expect(oldEvidence).toMatchObject({
    revision: beforeRevision,
    excerpt: beforeContent,
    startLine: 1,
  });
  expect(newEvidence).toMatchObject({
    revision: afterRevision,
    excerpt: afterContent,
    startLine: 1,
  });

  if (!result.areaAfter) throw new Error('The complete area map is missing.');
  const continued = await checker.compare({
    ...example,
    priorMap: result.areaAfter,
    before: pinned(afterRevision, afterContent),
    after: pinned(nextRevision, afterContent + '\n' + beforeContent),
  });
  const retainedOwners = continued.areaAfter?.elements.filter(({ kind }) => kind === 'function');
  expect(retainedOwners?.find(({ name }) => name === 'process()')?.id).toBe(oldOwner.id);
  expect(retainedOwners?.find(({ name }) => name === 'run()')?.id).toBeDefined();
  expect(retainedOwners?.find(({ name }) => name === 'run()')?.id).not.toBe(oldOwner.id);
});

it('keeps identical declaration bodies independent when the rename is ambiguous', async () => {
  const checker = new IntegrationSourceChecker();
  const result = await checker.compare({
    ...example,
    before: {
      revision: 'a'.repeat(40),
      files: [
        {
          path: 'src/worker.ts',
          content: 'function first() { retry(); }\nfunction second() { retry(); }',
        },
      ],
    },
    after: {
      revision: 'b'.repeat(40),
      files: [{ path: 'src/worker.ts', content: 'function replacement() { retry(); }' }],
    },
  });
  const after = result.after.elements.find(({ name }) => name === 'replacement()');
  expect(after).toBeDefined();
  expect(result.before.elements.map(({ id }) => id)).not.toContain(after?.id);
  expect(result.after.observations.some(({ title }) => title === 'Declaration rename')).toBe(false);
});

it('keeps independent source changes in a comparison that also has a checked responsibility transfer', async () => {
  const flask = createFlaskJsonComparisonSource();
  const path = 'src/flask/json/__init__.py';
  const beforeRevision = 'e'.repeat(40);
  const afterRevision = 'f'.repeat(40);
  const withRetry = (files: typeof flask.before.files, receiver: string) =>
    files.map((file) =>
      file.path === path
        ? {
            ...file,
            content: `${file.content}\n\ndef process_jobs():\n    return ${receiver}.retry()\n`,
          }
        : file,
    );
  const result = await new IntegrationSourceChecker().compare({
    ...example,
    selectedPath: flask.selectedPath,
    before: { revision: beforeRevision, files: withRetry(flask.before.files, 'checkout') },
    after: { revision: afterRevision, files: withRetry(flask.after.files, 'worker') },
  });

  const transfer = result.responsibilityChanges.find(({ before }) => before.owner === 'jsonify()');
  expect(transfer?.after.owner).toBe('DefaultJSONProvider.response()');
  expect(
    result.before.observations.find(({ id }) => id === transfer?.before.claimId)?.evidence
      ?.revision,
  ).toBe(beforeRevision);
  expect(
    result.after.observations.find(({ id }) => id === transfer?.after.claimId)?.evidence?.revision,
  ).toBe(afterRevision);
  const provider = result.after.elements.find(
    ({ name }) => name === 'DefaultJSONProvider.response()',
  );
  const providerChanges = result.changes.filter(({ subjectId }) => subjectId === provider?.id);
  expect(providerChanges.map(({ claimId }) => claimId)).toEqual([transfer?.after.claimId]);
  const formerOwner = result.before.elements.find(({ name }) => name === 'process_jobs()');
  const resultingOwner = result.after.elements.find(({ name }) => name === 'process_jobs()');
  expect(formerOwner?.id).toBeDefined();
  expect(resultingOwner?.id).toBe(formerOwner?.id);
  const formerCall = result.before.relationships.find(
    ({ sourceElementId }) => sourceElementId === formerOwner?.id,
  );
  const resultingCall = result.after.relationships.find(
    ({ sourceElementId }) => sourceElementId === resultingOwner?.id,
  );
  expect(result.changes.find(({ subjectId }) => subjectId === formerCall?.id)?.kind).toBe(
    'removed',
  );
  expect(result.changes.find(({ subjectId }) => subjectId === resultingCall?.id)?.kind).toBe(
    'added',
  );
  const formerEvidence = result.before.observations.find(
    ({ id }) => id === formerCall?.evidenceClaimId,
  )?.evidence;
  const resultingEvidence = result.after.observations.find(
    ({ id }) => id === resultingCall?.evidenceClaimId,
  )?.evidence;
  expect(formerEvidence).toMatchObject({
    revision: beforeRevision,
    path,
    excerpt: '    return checkout.retry()',
  });
  expect(resultingEvidence).toMatchObject({
    revision: afterRevision,
    path,
    excerpt: '    return worker.retry()',
  });
});
