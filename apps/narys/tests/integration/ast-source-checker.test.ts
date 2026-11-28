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

it.each([
  { path: 'src/defaults.py', content: 'def outer(value=decisive()): return confirmed(value)\n' },
  {
    path: 'src/defaults.ts',
    content: 'function outer(value = decisive()) { return confirmed(value); }\n',
  },
])('limits call evidence to the function body in $path', async ({ path, content }) => {
  const checker = new AstSourceChecker();
  const results = await Promise.all(
    ['decisive', 'confirmed'].map((callee) =>
      checker.check({
        repository: { id: 'example/pilot', owner: 'example', name: 'pilot', url },
        workspaceId: 'pilot',
        revision,
        selectedPath: 'src',
        files: [{ path, content }],
        candidate: {
          id: `call-${callee}`,
          scopeId: 'root',
          title: 'Function call',
          description: 'Candidate relationship.',
          uncertainty: null,
          source: {
            path,
            startLine: 1,
            endLine: 1,
            expectedCalls: [{ functionName: 'outer', callee, line: 1 }],
          },
        },
      }),
    ),
  );
  expect(results.map((result) => result.observation.status)).toEqual(['unconfirmed', 'supported']);
  expect(results.map((result) => result.relationships.length)).toEqual([0, 1]);
});

it('retains every checked relationship and exact source when the generated explanation is long', async () => {
  const path = 'src/checkout.py';
  const owner = 'complete_the_selected_checkout_operation';
  const callees = Array.from(
    { length: 8 },
    (_, index) => `collect_and_verify_the_checkout_result_for_step_${index}`,
  );
  const content = [`def ${owner}():`, ...callees.map((callee) => `    ${callee}()`)].join('\n');
  const result = await new AstSourceChecker().check({
    repository: { id: 'example/pilot', owner: 'example', name: 'pilot', url },
    workspaceId: 'pilot',
    revision,
    selectedPath: 'src',
    files: [{ path, content }],
    candidate: {
      id: 'checkout-calls',
      scopeId: 'root',
      title: 'Checkout responsibilities',
      description: 'Candidate relationships.',
      uncertainty: null,
      source: {
        path,
        startLine: 1,
        endLine: 9,
        expectedCalls: callees.map((callee, index) => ({
          functionName: owner,
          callee,
          line: index + 2,
        })),
      },
    },
  });
  expect(result.observation).toMatchObject({
    status: 'supported',
    evidence: { excerpt: content, startLine: 1, endLine: 9 },
  });
  expect(result.observation.description.length).toBeLessThanOrEqual(500);
  expect(result.relationships).toHaveLength(8);
  expect(result.elements.map((element) => element.name)).toEqual([`${owner}()`, ...callees]);
});

it('keeps an overlong exact excerpt unconfirmed instead of publishing a truncated source link', async () => {
  const path = 'src/generated.py';
  const content = 'def outer():\n    return decisive()  # ' + 'x'.repeat(8_100);
  const result = await new AstSourceChecker().check({
    repository: { id: 'example/pilot', owner: 'example', name: 'pilot', url },
    workspaceId: 'pilot',
    revision,
    selectedPath: 'src',
    files: [{ path, content }],
    candidate: {
      id: 'overlong-excerpt',
      scopeId: 'root',
      title: 'Function call',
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
  expect(result.observation.status).toBe('unconfirmed');
  expect(result.observation.evidence).toBeUndefined();
  expect(result.relationships).toEqual([]);
});

it('labels a checked Python class method as a method on the canvas', async () => {
  const path = 'src/service.py';
  const result = await new AstSourceChecker().check({
    repository: { id: 'example/pilot', owner: 'example', name: 'pilot', url },
    workspaceId: 'pilot',
    revision,
    selectedPath: 'src',
    files: [{ path, content: 'class Service:\n    def run(self):\n        return execute()\n' }],
    candidate: {
      id: 'service-run',
      scopeId: 'root',
      title: 'Service execution',
      description: 'Candidate relationship.',
      uncertainty: null,
      source: {
        path,
        startLine: 2,
        endLine: 3,
        expectedCalls: [{ functionName: 'run', callee: 'execute', line: 3 }],
      },
    },
  });
  expect(result.observation.status).toBe('supported');
  expect(result.elements.map(({ name, kind }) => ({ name, kind }))).toEqual([
    { name: 'run()', kind: 'method' },
    { name: 'execute', kind: 'call' },
  ]);
});
