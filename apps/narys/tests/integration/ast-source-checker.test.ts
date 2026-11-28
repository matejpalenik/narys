import { expect, it } from 'vitest';
import { AstSourceChecker } from '../../src/feature/architecture/infrastructure/analysis/ast-checker';
import { ArchitectureWorkspace } from '../../src/feature/architecture/domain/architecture-workspace';

const revision = 'a'.repeat(40);
const url = 'https://github.com/example/pilot';

const examples = [
  {
    path: 'src/scope#review.py',
    content: 'def outer():\n    def inner():\n        decisive()\n    return 0\n',
    line: 3,
  },
  {
    path: 'src/scope#review.ts',
    content: 'function outer() {\n  const inner = () => decisive();\n  return 0;\n}\n',
    line: 2,
  },
];

it.each(examples)(
  'keeps calls in nested functions separate in $path',
  async ({ path, content, line }) => {
    const result = await new AstSourceChecker().check({
      repository: { id: 'example/pilot', owner: 'example', name: 'pilot', url },
      workspaceId: 'pilot',
      revision,
      selectedPath: 'src',
      files: [{ path, content }],
      candidate: {
        id: 'nested-call',
        scopeId: 'root',
        title: 'Outer call',
        description: 'Candidate relationship.',
        uncertainty: null,
        source: {
          path,
          startLine: 1,
          endLine: 4,
          expectedCalls: [{ functionName: 'outer', callee: 'decisive', line }],
        },
      },
    });
    expect(result.observation.status).toBe('unconfirmed');
    expect(result.relationships).toEqual([]);
  },
);

it('keeps reserved characters in a pinned source link and accepts the same link at publication', async () => {
  const path = 'src/scope#review.py';
  const workspace = ArchitectureWorkspace.configure({
    id: 'pilot',
    repositoryId: 'example/pilot',
    repositoryOwner: 'example',
    repositoryName: 'pilot',
    repositoryUrl: url,
    configuredBy: 'maintainer',
    path: 'src',
    initialRevision: revision,
  });
  if (workspace === undefined) throw new Error('Invalid synthetic workspace.');
  const result = await new AstSourceChecker().check({
    repository: { id: 'example/pilot', owner: 'example', name: 'pilot', url },
    workspaceId: workspace.state.id,
    revision,
    selectedPath: workspace.state.path,
    files: [{ path, content: 'def outer():\n    return decisive()\n' }],
    candidate: {
      id: 'direct-call',
      scopeId: 'root',
      title: 'Outer call',
      description: 'Candidate relationship.',
      uncertainty: null,
      source: {
        path,
        startLine: 1,
        endLine: 2,
        expectedCalls: [{ functionName: 'outer', callee: 'decisive', line: 2 }],
      },
    },
  });
  expect(result.observation).toMatchObject({
    status: 'supported',
    evidence: { url: `${url}/blob/${revision}/src/scope%23review.py#L1-L2` },
  });
  expect(
    workspace.publishStartingMap({
      revision,
      observations: [result.observation],
      elements: result.elements,
      relationships: result.relationships,
    }),
  ).toBeDefined();
});

it('keeps distinct same-name declarations in one source file separate', async () => {
  const path = 'src/jobs.ts';
  const content = 'class First { run() { prepare(); } }\nclass Second { run() { complete(); } }\n';
  const checker = new AstSourceChecker();
  const checks = await Promise.all(
    ['prepare', 'complete'].map((callee, index) =>
      checker.check({
        repository: { id: 'example/pilot', owner: 'example', name: 'pilot', url },
        workspaceId: 'pilot',
        revision,
        selectedPath: 'src',
        files: [{ path, content }],
        candidate: {
          id: `call-${callee}`,
          scopeId: 'root',
          title: 'Method call',
          description: 'Candidate relationship.',
          uncertainty: null,
          source: {
            path,
            startLine: index + 1,
            endLine: index + 1,
            expectedCalls: [{ functionName: 'run', callee, line: index + 1 }],
          },
        },
      }),
    ),
  );
  const sources = checks.flatMap((result) =>
    result.relationships.map((edge) => edge.sourceElementId),
  );
  expect(sources).toHaveLength(2);
  expect(new Set(sources).size).toBe(2);
});
