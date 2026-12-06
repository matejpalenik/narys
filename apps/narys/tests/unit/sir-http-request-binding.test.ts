import { describe, expect, it } from 'vitest';
import pins from '@narys/projection/policy-pins.json';
import type { Snapshot } from '@narys/sir';
import { SirInspector } from '@narys/projection/inspector';
import { SirProjection } from '@narys/projection/engine';
import { SemanticBindingService } from '../../../worker/src/feature/semantic-model/application/semantic-binding';
import { SemanticFindingsContract } from '../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';
import { CanonicalIdentity } from '@narys/workspace/semantic-model/domain/canonical-identity';
import { HttpRequestWitnesses } from '@narys/workspace/semantic-model/domain/http-request-witnesses';
import {
  EvidenceRevisions,
  PinnedEvidence,
} from '@narys/workspace/semantic-model/domain/source-evidence';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { ProjectionWire } from '@narys/projection/wire';
import { SirSnapshotSchema } from '@narys/workspace/semantic-model/infrastructure/serialization/sir-snapshot-schema';

const fixture = {
  'package.json': '{"dependencies":{"next":"16.0.0"}}',
  'src/app/page.tsx':
    'import { Panel } from "../panel.js";\nexport default function Page() { return <Panel />; }\n',
  'src/panel.tsx': [
    '"use client";',
    'export function Panel({ item }: { item: string }) {',
    '  return <form onSubmit={async (event) => {',
    '    event.preventDefault();',
    '    if (!item) return;',
    '    await send(item);',
    '  }} />;',
    '}',
    'async function send(item: string) {',
    '  return await fetch(`/api/items/${encodeURIComponent(item)}`, { method: "POST" });',
    '}',
  ].join('\n'),
  'src/app/api/items/[itemId]/route.ts': [
    'export function GET() { return Response.json({ accepted: false }); }',
    'export function POST() { return Response.json({ accepted: true }); }',
  ].join('\n'),
};

const panel = 'src/panel.tsx';
const route = 'src/app/api/items/[itemId]/route.ts';
const page = 'src/app/page.tsx';
const lines = (path: string, startLine: number, endLine = startLine) => ({
  path,
  range: { kind: 'lines', startLine, endLine },
});
const evidence = [lines(page, 2), lines(panel, 3, 7), lines(panel, 10), lines(route, 2)];
const requestLine = fixture[panel].split('\n')[9] ?? '';
const send = {
  kind: 'source',
  anchor: { ...lines(panel, 9, 11), kind: 'callable', qualifiedSymbol: 'send' },
};
const receive = {
  kind: 'source',
  anchor: { ...lines(route, 2), kind: 'callable', qualifiedSymbol: 'POST' },
};
const request = {
  id: 'request',
  kind: 'qualified-relationship',
  basis: 'source-supported',
  evidence,
  relationship: {
    kind: 'http-request',
    source: send,
    target: receive,
    callOrRegistration: {
      path: panel,
      range: {
        kind: 'columns',
        startLine: 10,
        startColumn: requestLine.indexOf('fetch(') + 1,
        endLine: 10,
        endColumn: requestLine.length - 1,
      },
    },
  },
};
const workflow = {
  id: 'workflow',
  kind: 'workflow',
  name: 'Submit an item',
  objective: 'Send the selected item to the HTTP endpoint.',
  basis: 'source-supported',
  evidence,
  entries: ['send'],
  steps: [
    { id: 'send', name: 'POST the item', participant: send, occurrence: lines(panel, 10) },
    { id: 'receive', name: 'Accept the item', participant: receive, occurrence: lines(route, 2) },
  ],
  transitions: [
    {
      from: 'send',
      to: 'receive',
      progression: { kind: 'request', witness: { kind: 'finding', id: 'request' } },
      basis: 'source-supported',
      evidence,
      conditions: [lines(panel, 5)],
    },
  ],
};

const selection = 'src/selection.tsx';
const mutationFixture = {
  ...fixture,
  'package.json': '{"dependencies":{"next":"16.0.0","@tanstack/react-query":"5.108.4"}}',
  [panel]: [
    '"use client";',
    'import { useMutation as useCommand } from "@tanstack/react-query";',
    'import { Selection } from "./selection.js";',
    'export function Panel({ item }: { item: string }) {',
    '  const command = useCommand({ mutationFn: (id: string) => Command.submit(id) });',
    '  return <Selection confirm={() => { if (item) command.mutate(item); }} />;',
    '}',
    'class Command { static submit(item: string) { return send(item); } }',
    'function send(item: string) {',
    '  return fetch(`/api/items/${encodeURIComponent(item)}`, { method: "POST" });',
    '}',
  ].join('\n'),
  [selection]: [
    'function Frame({ label, ...rest }: { label: string; children?: unknown }) {',
    '  return <div aria-label={label} {...rest} />;',
    '}',
    'function Content({ children }: { children?: unknown }) {',
    '  return <section>{children}</section>;',
    '}',
    'export function Selection({ confirm, enabled = true }: { confirm: () => void; enabled?: boolean }) {',
    '  return <Frame label="Selection"><Content><form onSubmit={(event) => {',
    '    event.preventDefault();',
    '    if (enabled) confirm();',
    '  }} /></Content></Frame>;',
    '}',
  ].join('\n'),
};
const mutationRequestEvidence = [
  lines(page, 2),
  lines(panel, 5, 6),
  lines(selection, 1, 11),
  lines(panel, 10),
  lines(route, 2),
];
const mutationRequestLine = mutationFixture[panel].split('\n')[9] ?? '';
const mutationRequest = {
  ...request,
  evidence: mutationRequestEvidence,
  relationship: {
    ...request.relationship,
    callOrRegistration: {
      path: panel,
      range: {
        kind: 'columns',
        startLine: 10,
        startColumn: mutationRequestLine.indexOf('fetch(') + 1,
        endLine: 10,
        endColumn: mutationRequestLine.length - 1,
      },
    },
  },
};
const mutationWorkflow = {
  ...workflow,
  evidence: mutationRequestEvidence,
  transitions: [
    {
      ...workflow.transitions[0],
      evidence: mutationRequestEvidence,
      conditions: [lines(panel, 6), lines(selection, 10)],
    },
  ],
};

function bind(
  sources: Readonly<Record<string, string>>,
  findings: readonly unknown[] = [request, workflow],
) {
  const origin = {
    repository: 'fixture:browser-request',
    revision: CanonicalIdentity.sha256(CanonicalIdentity.serialize(sources)),
  };
  const startedAt = '2026-12-05T00:00:00.000Z';
  const files = new Map(Object.entries(sources).map(([path, text]) => [path, Buffer.from(text)]));
  const structure = new TypeScriptSirAnalysis()
    .extract({ origin, startedAt, files: [...files].map(([path, bytes]) => ({ path, bytes })) })
    .candidate();
  const identity = {
    runId: 'offline/browser',
    federationSha256: structure.ontology.federationSha256,
  };
  const bytes = CanonicalIdentity.jsonBytes({
    ...identity,
    version: 'narys-semantic-findings/v1',
    ontologySelection: [],
    findings,
  });
  const source = { read: (_origin: typeof origin, path: string) => files.get(path) };
  const result = new SemanticBindingService({
    origin,
    structure,
    source,
    producer: {
      id: 'offline-browser',
      producer: 'codex',
      producerVersion: 'fixture',
      inputSha256: CanonicalIdentity.sha256(bytes),
      startedAt,
    },
  }).bind(SemanticFindingsContract.decode(bytes, identity));
  return {
    ...result,
    snapshot: new SirSnapshotSchema().payload(result.draft.candidate()),
    structure,
    origin,
    source,
  };
}

function projectWorkflow(snapshot: Snapshot, workflowId: string) {
  const wire = new ProjectionWire();
  const projectionRequest = wire.projectionRequest({
    schemaVersion: pins.version,
    scope: {
      snapshotId: snapshot.snapshotId,
      anchor: { kind: 'record', recordId: workflowId },
      lens: 'workflow',
      perspective: 'workflow',
      context: { kind: 'contextless' },
      route: [],
      policyVersion: pins.version,
      policyDigest: pins.policyDigest,
    },
    mode: 'architecture',
    detail: 'overview',
    expandedNodeIds: [],
    budget: { maxPrimary: 12, maxNodes: 20, maxEdges: 24 },
  });
  return wire.scene(new SirProjection(snapshot, 'fixture').scene(projectionRequest));
}

describe('same-origin request through rendered component props and a mutation', () => {
  it('preserves both guards and the two source-backed continuations of the browser path', () => {
    const { snapshot, dispositions, origin, source } = bind(mutationFixture, [
      mutationRequest,
      mutationWorkflow,
    ]);
    expect(dispositions).toEqual([
      expect.objectContaining({ id: 'request', status: 'bound' }),
      expect.objectContaining({ id: 'workflow', status: 'bound' }),
    ]);
    const records = new Map(snapshot.records.map((record) => [record.id as string, record]));
    const result = snapshot.records.find((record) => record.kind === 'WorkflowTransition');
    if (result === undefined) throw new Error('Missing qualified browser request');
    expect(result.progressionKind).toBe('request');
    expect(result.conditionEvidenceIds.map((id) => records.get(id))).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: panel, startLine: 6 }),
        expect.objectContaining({ path: selection, startLine: 10 }),
      ]),
    );
    const receiver = records.get(result.witnessId);
    if (receiver?.kind !== 'frontend_backend_bridge.ReceiverAssessment')
      throw new Error('Missing request receiver');
    const first = records.get(
      receiver?.extensions?.['frontend_backend_bridge.selectedBrowserPath']?.[0] ?? '',
    );
    if (first?.kind !== 'BehaviorPath') throw new Error('Missing selected browser path');
    const mutation = records.get(first.nextPathId ?? '');
    if (mutation?.kind !== 'BehaviorPath') throw new Error('Missing checked mutation dispatch');
    expect(first.selectedBindingIds).toEqual([]);
    expect(mutation.selectedBindingIds).toEqual([]);
    expect(mutation.nextPathId).toBeDefined();
    expect(first.evidenceIds.map((id) => records.get(id))).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: panel, startLine: 6 })]),
    );
    expect(mutation.evidenceIds.map((id) => records.get(id))).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'package.json' }),
        expect.objectContaining({ path: panel, startLine: 5 }),
      ]),
    );
    const dependency = mutation.evidenceIds.find((id) => {
      const span = records.get(id);
      return span?.kind === 'SourceSpan' && span.path === 'package.json';
    });
    const scene = projectWorkflow(snapshot, result.workflowId);
    const edge =
      scene.kind === 'graph' &&
      scene.edges.find(
        (candidate) => candidate.kind === 'relation' && candidate.family === 'request',
      );
    if (!edge || dependency === undefined) throw new Error('Missing request edge or dependency');
    const evidence = new PinnedEvidence(EvidenceRevisions.create(origin, []), source);
    const inspector = new SirInspector(snapshot, scene, evidence);
    const request = {
      schemaVersion: scene.schemaVersion,
      snapshotId: snapshot.snapshotId,
      sceneId: scene.sceneId,
      selection: { kind: 'edge' as const, id: edge.id },
    };
    const excerpt = inspector.inspect({
      ...request,
      section: 'source',
      citation: { kind: 'record', recordId: receiver.id },
      evidenceId: dependency,
    });
    expect(excerpt).toMatchObject({
      section: 'source',
      data: { status: 'verified', excerpt: '"@tanstack/react-query":"5.108.4"' },
    });
    const overview = new ProjectionWire().inspection(
      inspector.inspect({ ...request, section: 'overview' }),
    );
    if (overview.section !== 'overview') throw new Error('Missing request overview');
    expect(overview.data.coverage).toContainEqual({
      subjectId: receiver.id,
      analysis: 'frontend_backend_bridge',
      status: 'complete',
      gapIds: [],
    });
  });

  it('requires the compiler support for the exact continuation selected from a prop', () => {
    const { structure } = bind(mutationFixture, []);
    const receiver = structure.records.find(
      (record) => record.kind === 'frontend_backend_bridge.ReceiverAssessment',
    );
    if (receiver === undefined) throw new Error('Missing request receiver');
    const firstId = receiver.extensions?.['frontend_backend_bridge.selectedBrowserPath']?.[0];
    const first = structure.records.find((record) => record.id === firstId);
    if (first?.kind !== 'BehaviorPath') throw new Error('Missing selected browser path');
    const records = new Map(structure.records.map((record) => [record.id as string, record]));
    const { associations, provenance } = structure;
    expect(
      new HttpRequestWitnesses(records, associations, provenance).forAssessment(receiver.id),
    ).toBeDefined();
    const continuation = provenance.facts.find(
      (fact) =>
        fact.subjectId === first.id &&
        fact.object.kind === 'iri' &&
        fact.object.value === first.nextPathId,
    );
    if (continuation === undefined) throw new Error('Missing continuation support');
    const fromModel = {
      ...provenance,
      facts: provenance.facts.map((fact) =>
        fact === continuation
          ? {
              ...fact,
              supports: fact.supports.map((support) => ({
                ...support,
                basis: 'source-supported' as const,
              })),
            }
          : fact,
      ),
    };
    expect(
      new HttpRequestWitnesses(records, associations, fromModel).forAssessment(receiver.id),
    ).toBeUndefined();
  });

  it('uses the manifest of the module that imports the hook', () => {
    const root = '{"dependencies":{"next":"16.0.0"}}';
    const dependency = 'src/client/package.json';
    const moved = {
      ...mutationFixture,
      'package.json': root,
      [page]: mutationFixture[page].replace('../panel.js', '../client/panel.js'),
      'src/client/panel.tsx': mutationFixture[panel].replace('./selection.js', '../selection.js'),
      [dependency]: '{"dependencies":{"@tanstack/react-query":"5.108.4"}}',
    };
    const { snapshot } = bind(moved, []);
    expect(
      snapshot.records.some(
        (record) =>
          record.kind === 'frontend_backend_bridge.ReceiverAssessment' &&
          record.extensions?.['frontend_backend_bridge.receiverResolution']?.includes('resolved'),
      ),
    ).toBe(true);
    const otherPin = bind(
      {
        ...moved,
        'package.json': mutationFixture['package.json'],
        [dependency]: '{"dependencies":{"@tanstack/react-query":"4.42.0"}}',
      },
      [],
    );
    expect(
      otherPin.snapshot.records.some(
        ({ kind }) => kind === 'frontend_backend_bridge.ReceiverAssessment',
      ),
    ).toBe(false);
  });

  it('withholds a callback closed over a hook after the render returns', () => {
    const { snapshot } = bind(
      {
        ...mutationFixture,
        [panel]: mutationFixture[panel]
          .replace(
            '  const command =',
            '  return <Selection confirm={() => late()} />;\n  const command =',
          )
          .replace(
            '  return <Selection confirm={() => { if (item) command.mutate(item); }} />;',
            '  function late() { if (item) command.mutate(item); }',
          ),
      },
      [],
    );
    expect(
      snapshot.records.some(({ kind }) => kind === 'frontend_backend_bridge.ReceiverAssessment'),
    ).toBe(false);
  });

  it.each([
    ['rest children are dropped', selection, '{...rest}', ''],
    ['a later child property wins', selection, '{...rest}', '{...rest} children={null}'],
    ['explicit children are dropped', selection, '{children}</section>', '</section>'],
    [
      'the rest bag is changed',
      selection,
      '  return <div',
      '  rest.children = null;\n  return <div',
    ],
    [
      'the prop is reassigned',
      selection,
      '  return <Frame',
      '  confirm = () => {};\n  return <Frame',
    ],
    [
      'a later prop spread wins',
      panel,
      'command.mutate(item); }}',
      'command.mutate(item); }} {...{ confirm() {} }}',
    ],
    ['the supplied function is never reachable', panel, 'if (item)', 'if (false)'],
    ['the hook is a type-only import', panel, 'import { useMutation', 'import type { useMutation'],
    ['the same export name is local', panel, '"@tanstack/react-query"', '"./local"'],
    ['another version is unverified', 'package.json', '5.108.4', '4.42.0'],
    [
      'the supplied option is overwritten',
      panel,
      'Command.submit(id) }',
      'Command.submit(id), ...{ mutationFn() {} } }',
    ],
    [
      'the mutation callback only constructs an iterator',
      panel,
      'mutationFn: (id: string) => Command.submit(id)',
      'mutationFn: function* (id: string) { Command.submit(id); }',
    ],
    ['the hook result is replaced', panel, 'const command', 'let command'],
    [
      'the mutate method is replaced',
      panel,
      '  return <Selection',
      '  command.mutate = () => {};\n  return <Selection',
    ],
  ])('withholds the request when %s', (_description, path, original, changed) => {
    const before = mutationFixture[path as keyof typeof mutationFixture];
    expect(before).toContain(original);
    const { snapshot } = bind(
      { ...mutationFixture, [path]: before.replace(original, changed) },
      [],
    );
    expect(
      snapshot.records.some(({ kind }) => kind === 'frontend_backend_bridge.ReceiverAssessment'),
    ).toBe(false);
  });
});

describe('same-origin browser request workflow', () => {
  it('connects the actual rendered submit path to the exact registered method and keeps the guard', () => {
    const { snapshot, dispositions, structure } = bind(fixture);
    const records = new Map(snapshot.records.map((record) => [record.id, record]));
    const receiver = snapshot.records.find(
      (record) => record.kind === 'frontend_backend_bridge.ReceiverAssessment',
    );
    const registered = snapshot.records.find(
      (record) =>
        record.kind === 'Operation' && record.extensions?.['backend.httpMethod']?.includes('POST'),
    );
    const transition = snapshot.records.find((record) => record.kind === 'WorkflowTransition');
    expect(receiver?.extensions).toMatchObject({
      'frontend_backend_bridge.receiverResolution': ['resolved'],
      'frontend_backend_bridge.receivingOperation': [registered?.id],
    });
    expect(dispositions).toContainEqual({ id: 'request', status: 'bound', recordId: receiver?.id });
    expect(structure.records.find(({ id }) => id === receiver?.id)).toEqual(receiver);
    expect(snapshot.coverage).toContainEqual({
      subjectId: receiver?.id,
      analysis: 'frontend_backend_bridge',
      status: 'complete',
      gapIds: [],
    });
    expect(transition).toMatchObject({
      progressionKind: 'request',
      witnessId: receiver?.id,
      basis: 'source-supported',
    });
    expect(transition?.invocationId).toBeUndefined();
    expect(transition?.conditionEvidenceIds.map((id) => records.get(id))).toEqual([
      expect.objectContaining({ path: panel, startLine: 5 }),
    ]);
    const selected = snapshot.records.find(
      ({ id }) => id === receiver?.extensions?.['frontend_backend_bridge.selectedBrowserPath']?.[0],
    );
    expect(selected).toMatchObject({
      kind: 'BehaviorPath',
    });
    expect(selected?.kind === 'BehaviorPath' && selected.requiredFalseGuardIds).toHaveLength(1);
    expect(selected?.kind === 'BehaviorPath' && selected.nextPathId).toBeTruthy();
    expect(
      snapshot.provenance.facts.some(
        ({ subjectId, supports }) =>
          subjectId === receiver?.id &&
          supports.some(({ basis }) => basis === 'deterministic') &&
          supports.some(({ runId }) => runId === 'offline-browser'),
      ),
    ).toBe(true);
    const definition = snapshot.records.find(({ kind }) => kind === 'WorkflowDefinition');
    if (definition === undefined) throw new Error('Missing workflow');
    const scene = projectWorkflow(snapshot, definition.id);
    expect(scene.kind === 'graph' && scene.edges).toEqual([
      expect.objectContaining({
        family: 'request',
        contributions: [
          expect.objectContaining({ qualifierIds: transition?.conditionEvidenceIds }),
        ],
      }),
    ]);
  });

  it('retains the unresolved receiver gap for an observed request with no registered method', () => {
    const { snapshot } = bind({
      ...fixture,
      [panel]: fixture[panel].replace('method: "POST"', 'method: "DELETE"'),
    });
    const receiver = snapshot.records.find(
      (record) => record.kind === 'frontend_backend_bridge.ReceiverAssessment',
    );
    expect(receiver?.extensions?.['frontend_backend_bridge.receiverResolution']).toEqual([
      'unresolved',
    ]);
    const coverage = snapshot.coverage.find(
      ({ analysis, subjectId }) =>
        analysis === 'frontend_backend_bridge' && subjectId === receiver?.id,
    );
    expect(coverage?.status).toBe('partial');
    const [gapId] = coverage?.gapIds ?? [];
    const gap = snapshot.records.find(({ id }) => id === gapId);
    if (gap?.kind !== 'AnalysisGap') throw new Error('Missing receiver coverage gap');
    expect(gap.subjectId).toBe(receiver?.id);
    expect(gap.reason).toContain('receiving operation');
    expect(
      snapshot.records.filter(
        (record) => record.kind === 'SourceSpan' && gap.evidenceIds.includes(record.id),
      ),
    ).toContainEqual(expect.objectContaining({ kind: 'SourceSpan', path: panel, startLine: 10 }));
    expect(snapshot.records.some(({ kind }) => kind === 'WorkflowTransition')).toBe(false);
  });

  it('withholds a different receiver at the same path and preserves the verified registration', () => {
    const target = {
      kind: 'source',
      anchor: { ...lines(route, 1), kind: 'callable', qualifiedSymbol: 'GET' },
    };
    const { snapshot, dispositions } = bind(fixture, [
      { ...request, relationship: { ...request.relationship, target } },
      workflow,
    ]);
    expect(dispositions).toContainEqual({
      id: 'request',
      status: 'withheld',
      reason: 'request-receiver-not-established',
    });
    expect(snapshot.records.some((record) => record.kind === 'WorkflowTransition')).toBe(false);
    expect(
      snapshot.records.filter(
        (record) =>
          record.kind === 'Operation' &&
          record.facets?.some(({ kind }) => kind === 'backend.HttpOperation'),
      ),
    ).toHaveLength(2);
  });

  it.each([
    [
      'same URL in a different application',
      {
        [route]: 'export function GET() {}\nfunction POST() {}',
        'other/package.json': fixture['package.json'],
        'other/app/api/items/[target]/route.ts': fixture[route],
      },
    ],
    [
      'different HTTP method',
      { [panel]: fixture[panel].replace('method: "POST"', 'method: "DELETE"') },
    ],
    [
      'external address',
      { [panel]: fixture[panel].replace('`/api/items/', '`https://example.test/api/items/') },
    ],
    [
      'server render without a client directive',
      { [panel]: fixture[panel].replace('"use client";', '// server module') },
    ],
    [
      'type-only component import',
      { [page]: fixture[page].replace('import { Panel }', 'import type { Panel }') },
    ],
    [
      'type-only re-export',
      {
        [page]: fixture[page].replace('../panel.js', '../barrel.js'),
        'src/barrel.ts': 'export type { Panel } from "./panel.js";',
      },
    ],
    [
      'unreachable client render',
      {
        [page]: fixture[page].replace(
          'return <Panel />;',
          'if (true) return null; return <Panel />;',
        ),
      },
    ],
    [
      'disabled browser control',
      { [panel]: fixture[panel].replace('<form onSubmit=', '<button disabled onClick=') },
    ],
    [
      'local fetch shadow',
      {
        [panel]: `${fixture[panel]}\nfunction fetch(_address: string, _init: unknown) { return {}; }`,
      },
    ],
    [
      'unreachable callback call',
      { [panel]: fixture[panel].replace('if (!item) return;', 'return;') },
    ],
    [
      'same-origin rewrite is unresolved',
      {
        'src/proxy.ts':
          'export default function proxy() { return Response.redirect("https://example.test"); }',
      },
    ],
  ] as const)('withholds workflow progression for %s', (_reason, overrides) => {
    const { snapshot, dispositions } = bind({ ...fixture, ...overrides });
    expect(dispositions).toContainEqual(
      expect.objectContaining({ id: 'request', status: 'withheld' }),
    );
    expect(
      snapshot.records.some(
        (record) =>
          record.kind === 'frontend_backend_bridge.ReceiverAssessment' &&
          record.extensions?.['frontend_backend_bridge.receiverResolution']?.includes('resolved'),
      ),
    ).toBe(false);
    expect(
      snapshot.records.some(
        (record) => record.kind === 'WorkflowTransition' && record.progressionKind === 'request',
      ),
    ).toBe(false);
    expect(
      snapshot.records.some(
        (record) => record.kind === 'Callable' && record.callableName === 'send',
      ),
    ).toBe(true);
  });
});
