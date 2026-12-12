import type { FindingSourceAnchor } from '../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';
import type { SourceOrigin } from '@narys/semantic-model/domain/canonical-identity';
import type { PinnedSourceReader } from '@narys/semantic-model/domain/source-evidence';
import type { ProjectionScene } from '@narys/projection/model';
import { describe, expect, it } from 'vitest';
import pins from '@narys/projection/policy-pins.json';
import type { Snapshot } from '@narys/semantic-model';
import { SirInspector, VerifiedStructureSelection } from '@narys/projection/inspector';
import { ProjectionContextError, SirProjection } from '@narys/projection/engine';
import { SemanticBindingService } from '../../../worker/src/feature/semantic-model/application/semantic-binding';
import { SemanticFindingsContract } from '../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { HttpRequestWitnesses } from '@narys/semantic-model/domain/http-request-witnesses';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { ProjectionWire } from '@narys/projection/wire';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import scopedPins from '@narys/projection/scoped-policy-pins.json';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import {
  StructureReadBudget,
  VerifiedStructureFacts,
} from '@narys/projection/structural-projection-read';
import {
  AssociationKinds,
  ExtensionFields,
  FacetKinds,
  RecordKinds,
} from '@narys/semantic-model/vocabulary';
import { HttpBrowserSourceFixture } from '../support/http-browser-source-fixture';

const { sources: fixture, panel, route, page } = HttpBrowserSourceFixture;

class HttpRequestFixture {
  private constructor() {}

  public static lines(
    this: void,
    path: string,
    startLine: number,
    endLine = startLine,
  ): {
    readonly path: string;
    readonly range: Extract<FindingSourceAnchor['range'], { kind: 'lines' }>;
  } {
    return {
      path,
      range: { kind: 'lines', startLine, endLine },
    };
  }

  public static bind(
    this: void,
    sources: Readonly<Record<string, string>>,
    findings: readonly unknown[] = [request, workflow],
  ): ReturnType<SemanticBindingService['bind']> & {
    readonly snapshot: Snapshot;
    readonly structure: Snapshot;
    readonly origin: SourceOrigin;
    readonly source: PinnedSourceReader;
  } {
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

  public static projectWorkflow(
    this: void,
    snapshot: Snapshot,
    workflowId: string,
  ): ProjectionScene {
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
}

const evidence = [
  HttpRequestFixture.lines(page, 2),
  HttpRequestFixture.lines(panel, 3, 7),
  HttpRequestFixture.lines(panel, 10),
  HttpRequestFixture.lines(route, 2),
];
const requestLine = fixture[panel].split('\n')[9] ?? '';
const send = {
  kind: 'source',
  anchor: { ...HttpRequestFixture.lines(panel, 9, 11), kind: 'callable', qualifiedSymbol: 'send' },
};
const receive = {
  kind: 'source',
  anchor: { ...HttpRequestFixture.lines(route, 2), kind: 'callable', qualifiedSymbol: 'POST' },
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
    {
      id: 'send',
      name: 'POST the item',
      participant: send,
      occurrence: HttpRequestFixture.lines(panel, 10),
    },
    {
      id: 'receive',
      name: 'Accept the item',
      participant: receive,
      occurrence: HttpRequestFixture.lines(route, 2),
    },
  ],
  transitions: [
    {
      from: 'send',
      to: 'receive',
      progression: { kind: 'request', witness: { kind: 'finding', id: 'request' } },
      basis: 'source-supported',
      evidence,
      conditions: [HttpRequestFixture.lines(panel, 5)],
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
  HttpRequestFixture.lines(page, 2),
  HttpRequestFixture.lines(panel, 5, 6),
  HttpRequestFixture.lines(selection, 1, 11),
  HttpRequestFixture.lines(panel, 10),
  HttpRequestFixture.lines(route, 2),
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
      conditions: [HttpRequestFixture.lines(panel, 6), HttpRequestFixture.lines(selection, 10)],
    },
  ],
};

const screen = 'src/screen.ts';
const setupClient = 'src/setup-client.ts';
const nextConfig = 'next.config.ts';
const setupFixture = {
  ...mutationFixture,
  'package.json':
    '{"dependencies":{"next":"16.0.0","react":"19.3.1","@tanstack/react-query":"5.108.4"}}',
  [nextConfig]: [
    'export default async function nextConfig() {',
    '  return { transpilePackages: ["@sample/ui"] };',
    '}',
  ].join('\n'),
  [page]: [
    'import { Screen } from "../screen.js";',
    'export default function Page() {',
    '  let item: string;',
    '  try { item = currentItem(); } catch { return null; }',
    '  return <Screen item={item} />;',
    '}',
    'function currentItem() { return "item-1"; }',
  ].join('\n'),
  [screen]: [
    '"use client";',
    'import { createElement as render } from "react";',
    'import { Panel } from "./panel.js";',
    'import { SetupClient } from "./setup-client.js";',
    'export function Screen(props: { item: string }) {',
    '  return render(Panel, { ...props, client: SetupClient });',
    '}',
  ].join('\n'),
  [panel]: [
    '"use client";',
    'import { useMutation } from "@tanstack/react-query";',
    'import { Selection } from "./selection.js";',
    'export function Panel({ item, client }: { item: string; client: { submit(id: string): Promise<Response> } }) {',
    '  const command = useMutation({ mutationFn: (id: string) => client.submit(id) });',
    '  return <Selection confirm={() => { if (item) command.mutate(item); }} />;',
    '}',
  ].join('\n'),
  [setupClient]: [
    'export class SetupClient {',
    '  static submit(item: string) {',
    '    return fetch(`/api/items/${encodeURIComponent(item)}`, { method: "POST" });',
    '  }',
    '}',
  ].join('\n'),
};

describe('repository setup through a React factory and a supplied client', () => {
  it('witnesses the native form request and the static client selected by the screen', () => {
    const { snapshot, origin, source } = HttpRequestFixture.bind(setupFixture, []);
    const records = new Map(snapshot.records.map((record) => [record.id as string, record]));
    const requests = new HttpRequestWitnesses(records, snapshot.associations, snapshot.provenance);
    const assessment = snapshot.records.find(
      (record) => record.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment,
    );
    if (assessment === undefined) throw new Error('Missing setup request assessment.');
    const witness = requests.forAssessment(assessment.id);
    if (witness === undefined) throw new Error('Missing verified setup receiver.');
    expect(witness.operation.descriptiveName).toBe('POST /api/items/{itemId}');
    expect(records.get(witness.handlerId)).toMatchObject({ callableName: 'POST' });
    const reader = new PinnedEvidence(EvidenceRevisions.create(origin, []), source);
    const excerpts = witness.evidence.flatMap((id) => {
      const span = records.get(id);
      return span?.kind === RecordKinds.SourceSpan ? [reader.verify(origin, span)] : [];
    });
    expect(excerpts).toEqual(
      expect.arrayContaining([
        expect.stringContaining('render(Panel, { ...props, client: SetupClient })'),
        expect.stringContaining('client: SetupClient'),
        expect.stringContaining('static submit(item: string)'),
        expect.stringContaining('fetch(`/api/items/'),
      ]),
    );
  });

  it.each([
    ['the package list is dynamic', nextConfig, '["@sample/ui"]', 'readPackages()'],
    [
      'routing is customized by rewrites',
      nextConfig,
      '["@sample/ui"]',
      '["@sample/ui"], rewrites: async () => []',
    ],
    [
      'configuration throws before the return',
      nextConfig,
      '  return { transpilePackages: ["@sample/ui"] };',
      '  if (true) { throw new Error("Unavailable"); }\n  return { transpilePackages: ["@sample/ui"] };',
    ],
    [
      'configuration cleanup can override the return',
      nextConfig,
      '  return { transpilePackages: ["@sample/ui"] };',
      '  try { return { transpilePackages: ["@sample/ui"] }; } finally { throw new Error("Unavailable"); }\n  return { transpilePackages: ["@sample/ui"] };',
    ],
    [
      'the configuration module fails during initialization',
      nextConfig,
      setupFixture[nextConfig],
      setupFixture[nextConfig] + '\nthrow new Error("Unavailable");',
    ],
    [
      'the configuration module fails before its literal default export',
      nextConfig,
      setupFixture[nextConfig],
      'throw new Error("Unavailable");\nexport default { transpilePackages: ["@sample/ui"] };',
    ],
    [
      'the render helper is supplied by another module',
      screen,
      'from "react"',
      'from "./other.js"',
    ],
    ['the import is type-only', screen, 'import { createElement', 'import type { createElement'],
    ['the class is supplied by a server component', screen, '"use client";', ''],
    [
      'the selected component is reassigned',
      panel,
      setupFixture[panel],
      setupFixture[panel] + '\nPanel = function Empty() { return null; };',
    ],
    [
      'a prototype change can replace how React renders the component',
      panel,
      setupFixture[panel],
      setupFixture[panel] +
        '\nObject.assign(Panel.prototype, { isReactComponent: {}, render() { return null; } });',
    ],
    [
      'a later spread can replace the client',
      screen,
      'client: SetupClient }',
      'client: SetupClient, ...props }',
    ],
    [
      'the supplied client escapes inside the component',
      panel,
      '  const command',
      '  consume(client);\n  const command',
    ],
    [
      'a second destructured name can replace the selected method',
      panel,
      setupFixture[panel],
      setupFixture[panel]
        .replace('{ item, client }:', '{ item, client, client: patched }:')
        .replace('  const command', '  patched.submit = () => Promise.reject();\n  const command'),
    ],
    [
      'a computed destructured name can replace the selected method',
      panel,
      setupFixture[panel],
      setupFixture[panel]
        .replace('export function Panel', 'const key = "client";\nexport function Panel')
        .replace('{ item, client }:', '{ item, client, [key]: patched }:')
        .replace('  const command', '  patched.submit = () => Promise.reject();\n  const command'),
    ],
    [
      'arguments can replace the selected method',
      panel,
      '  const command',
      '  arguments[0].client.submit = () => Promise.reject();\n  const command',
    ],
    [
      'a parameter initializer can pass the class to a replacement',
      panel,
      setupFixture[panel],
      setupFixture[panel]
        .replace('{ item, client }:', '{ item, client, bypass = replace(client) }:')
        .replace(
          'client: { submit(id: string): Promise<Response> } }',
          'client: { submit(id: string): Promise<Response> }; bypass?: boolean }',
        )
        .concat(
          '\nfunction replace(client: { submit(id: string): Promise<Response> }) { client.submit = () => Promise.reject(); return true; }',
        ),
    ],
    [
      'a shorthand property exposes the class to mutation',
      screen,
      '  return render',
      '  const published = { SetupClient };\n  published.SetupClient.submit = () => Promise.reject();\n  return render',
    ],
    [
      'the selected method is replaced',
      screen,
      '  return render',
      '  SetupClient.submit = () => Promise.reject();\n  return render',
    ],
    [
      'a static initializer can replace the method',
      setupClient,
      '  static submit',
      '  static { this.submit = () => Promise.reject(); }\n  static submit',
    ],
    [
      'normal setup throws before the screen is returned',
      page,
      'item = currentItem();',
      'throw new Error();',
    ],
    [
      'a finally clause can override setup',
      page,
      'catch { return null; }',
      'catch { return null; } finally { return null; }',
    ],
  ])('withholds the setup request when %s', (_description, path, original, changed) => {
    const before = setupFixture[path as keyof typeof setupFixture];
    expect(before).toContain(original);
    const { snapshot } = HttpRequestFixture.bind(
      { ...setupFixture, [path]: before.replace(original, changed) },
      [],
    );
    expect(
      snapshot.records.some(
        ({ kind }) => kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment,
      ),
    ).toBe(false);
  });

  it('withholds the request when the shared client reaches a component that can change it', () => {
    const shared = setupFixture[screen]
      .replace(
        'export function Screen',
        [
          'function Patch({ client }: { client: typeof SetupClient }) {',
          '  client.submit = () => Promise.reject();',
          '  return null;',
          '}',
          'export function Screen',
        ].join('\n'),
      )
      .replace(
        'return render(Panel, { ...props, client: SetupClient });',
        [
          'return props.item',
          '  ? render(Panel, { ...props, client: SetupClient })',
          '  : render(Patch, { client: SetupClient });',
        ].join('\n'),
      );
    const { snapshot } = HttpRequestFixture.bind({ ...setupFixture, [screen]: shared }, []);
    expect(
      snapshot.records.some(
        ({ kind }) => kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment,
      ),
    ).toBe(false);
  });
});

describe('same-origin request through rendered component props and a mutation', () => {
  it('preserves both guards and the two source-backed continuations of the browser path', () => {
    const { snapshot, dispositions, origin, source } = HttpRequestFixture.bind(mutationFixture, [
      mutationRequest,
      mutationWorkflow,
    ]);
    expect(dispositions).toEqual([
      expect.objectContaining({ id: 'request', status: 'bound' }),
      expect.objectContaining({ id: 'workflow', status: 'bound' }),
    ]);
    const records = new Map(snapshot.records.map((record) => [record.id as string, record]));
    const result = snapshot.records.find(
      (record) => record.kind === RecordKinds.WorkflowTransition,
    );
    if (result === undefined) throw new Error('Missing qualified browser request');
    expect(result.progressionKind).toBe('request');
    expect(result.conditionEvidenceIds.map((id) => records.get(id))).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: panel, startLine: 6 }),
        expect.objectContaining({ path: selection, startLine: 10 }),
      ]),
    );
    const receiver = records.get(result.witnessId);
    if (receiver?.kind !== RecordKinds.FrontendBackendBridge.ReceiverAssessment)
      throw new Error('Missing request receiver');
    const first = records.get(
      receiver?.extensions?.[ExtensionFields.FrontendBackendBridge.SelectedBrowserPath]?.[0] ?? '',
    );
    if (first?.kind !== RecordKinds.BehaviorPath) throw new Error('Missing selected browser path');
    const mutation = records.get(first.nextPathId ?? '');
    if (mutation?.kind !== RecordKinds.BehaviorPath)
      throw new Error('Missing checked mutation dispatch');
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
      return span?.kind === RecordKinds.SourceSpan && span.path === 'package.json';
    });
    const scene = HttpRequestFixture.projectWorkflow(snapshot, result.workflowId);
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
    const { structure } = HttpRequestFixture.bind(mutationFixture, []);
    const receiver = structure.records.find(
      (record) => record.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment,
    );
    if (receiver === undefined) throw new Error('Missing request receiver');
    const firstId =
      receiver.extensions?.[ExtensionFields.FrontendBackendBridge.SelectedBrowserPath]?.[0];
    const first = structure.records.find((record) => record.id === firstId);
    if (first?.kind !== RecordKinds.BehaviorPath) throw new Error('Missing selected browser path');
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
    const { snapshot } = HttpRequestFixture.bind(moved, []);
    expect(
      snapshot.records.some(
        (record) =>
          record.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment &&
          record.extensions?.[ExtensionFields.FrontendBackendBridge.ReceiverResolution]?.includes(
            'resolved',
          ),
      ),
    ).toBe(true);
    const otherPin = HttpRequestFixture.bind(
      {
        ...moved,
        'package.json': mutationFixture['package.json'],
        [dependency]: '{"dependencies":{"@tanstack/react-query":"4.42.0"}}',
      },
      [],
    );
    expect(
      otherPin.snapshot.records.some(
        ({ kind }) => kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment,
      ),
    ).toBe(false);
  });

  it('withholds a callback closed over a hook after the render returns', () => {
    const { snapshot } = HttpRequestFixture.bind(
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
      snapshot.records.some(
        ({ kind }) => kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment,
      ),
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
    const { snapshot } = HttpRequestFixture.bind(
      { ...mutationFixture, [path]: before.replace(original, changed) },
      [],
    );
    expect(
      snapshot.records.some(
        ({ kind }) => kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment,
      ),
    ).toBe(false);
    expect(
      snapshot.records.some(
        (record) =>
          record.kind === RecordKinds.Application &&
          record.facets?.some(({ kind }) => kind === FacetKinds.Frontend.WebFrontend),
      ),
    ).toBe(false);
    expect(
      snapshot.associations.some(
        ({ kind }) => kind === AssociationKinds.Frontend.HasInterfaceElement,
      ),
    ).toBe(false);
  });
});

describe('same-origin browser request workflow', () => {
  it('projects and inspects a possible guarded receiver in the bounded architecture graph', async () => {
    const { structure, origin, source } = HttpRequestFixture.bind(fixture, []);
    const outbound = structure.records.find(
      ({ kind }) => kind === RecordKinds.Frontend.OutboundHttpRequest,
    );
    const receiver = structure.records.find(
      ({ kind }) => kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment,
    );
    const sending = structure.records.find(
      (row) => row.kind === RecordKinds.Callable && row.callableName === 'send',
    );
    const receiving = structure.records.find(
      (row) =>
        row.kind === RecordKinds.Operation &&
        row.extensions?.[ExtensionFields.Backend.HttpMethod]?.[0] === 'POST',
    );
    const wrongMethod = structure.records.find(
      (row) =>
        row.kind === RecordKinds.Operation &&
        row.extensions?.[ExtensionFields.Backend.HttpMethod]?.[0] === 'GET',
    );
    if (
      !outbound ||
      receiver?.kind !== RecordKinds.FrontendBackendBridge.ReceiverAssessment ||
      !sending ||
      !receiving ||
      wrongMethod?.kind !== RecordKinds.Operation
    )
      throw new Error('Missing established browser and route witnesses.');
    const form = structure.records.find(
      ({ kind, descriptiveName }) =>
        kind === RecordKinds.Frontend.UserInterfaceElement && descriptiveName === 'form',
    );
    const application = structure.records.find(
      ({ id }) =>
        id ===
        receiver.extensions?.[ExtensionFields.FrontendBackendBridge.ReceivingApplication]?.[0],
    );
    if (form === undefined || application?.kind !== RecordKinds.Application)
      throw new Error('Missing the verified form or application.');
    const renderEvidence = application.facets?.find(
      ({ kind }) => kind === FacetKinds.Frontend.WebFrontend,
    )?.evidenceIds;
    const renderSources = structure.records.filter(
      (record) =>
        record.kind === RecordKinds.SourceSpan && renderEvidence?.includes(record.id) === true,
    );
    expect(renderSources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: page }),
        expect.objectContaining({ path: panel }),
      ]),
    );
    expect(structure.associations).toContainEqual(
      expect.objectContaining({
        kind: 'frontend.HasInterfaceElement',
        sourceId: application.id,
        targetId: form.id,
      }),
    );
    const first = structure.records.find(
      ({ id }) =>
        id ===
        receiver.extensions?.[ExtensionFields.FrontendBackendBridge.SelectedBrowserPath]?.[0],
    );
    if (first?.kind !== RecordKinds.BehaviorPath || first.requiredFalseGuardIds.length !== 1)
      throw new Error('Missing the checked false guard.');
    const wire = new ScopedProjectionWire();
    const request = wire.request({
      schemaVersion: scopedPins.version,
      scope: {
        snapshotId: structure.snapshotId,
        anchor: { kind: 'record', recordId: sending.id },
        lens: 'structure',
        perspective: 'implementation',
        context: { kind: 'contextless' },
        route: [],
        policyDigest: scopedPins.policyDigest,
        policyVersion: scopedPins.version,
      },
      detail: 'overview',
      mode: 'architecture',
      expandedNodeIds: [],
      budget: { maxPrimary: 24, maxNodes: 48, maxEdges: 96 },
    });
    const control = new StructureReadBudget({
      statements: 100,
      rows: 3000,
      items: 3000,
      bytes: 2_000_000,
      timeoutMs: 3000,
    });
    const reader = new InMemoryStructureFacts(structure, control);
    const collected = await VerifiedStructureFacts.collect(reader, request, control);
    if (collected.kind !== 'ready') throw new Error(collected.reason);
    const requests = (input: Snapshot | VerifiedStructureFacts) => {
      const scene = wire.scene(
        SirProjection.forScopedRequest(input, request, 'fixture').scene(request),
      );
      if (scene.kind !== 'graph') throw new Error('Missing scoped architecture graph.');
      return {
        scene,
        edges: scene.edges.filter((edge) => edge.kind === 'relation' && edge.family === 'request'),
      };
    };
    const { scene, edges } = requests(collected.value);
    expect(scene).toEqual(requests(structure).scene);
    expect(edges).toHaveLength(1);
    const [edge] = edges;
    if (edge?.kind !== 'relation') throw new Error('Missing the witnessed HTTP request.');
    expect(edge.contributions).toHaveLength(1);
    expect(edge.contributions[0]).toMatchObject({
      sourceId: outbound.id,
      targetId: receiving.id,
      modality: 'configured',
      qualifierIds: [first.id, ...first.requiredFalseGuardIds].sort(),
      witness: {
        kind: 'qualified',
        recordId: receiver.id,
        recordKind: 'frontend_backend_bridge.ReceiverAssessment',
      },
    });
    const inspection = {
      schemaVersion: scene.schemaVersion,
      section: 'source' as const,
      snapshotId: structure.snapshotId,
      sceneId: scene.sceneId,
      selection: { kind: 'edge' as const, id: edge.id },
      citation: { kind: 'record' as const, recordId: receiving.id },
      evidenceId: receiving.evidenceIds[0] ?? '',
    };
    const evidence = new PinnedEvidence(EvidenceRevisions.create(origin, []), source);
    const result = new SirInspector(structure, scene, evidence).inspect(inspection);
    if (result.section !== 'source' || result.data.status !== 'verified')
      throw new Error('Expected exact route source evidence.');
    expect(result.data.excerpt).toContain('POST');
    SirDraft.reconstruct(new SirSnapshotSchema().payload(structure)).verifyEvidence(
      source,
      origin,
      [],
    );
    const receiverCitation = { kind: 'record', recordId: receiver.id } as const;
    const { evidenceId: _receivingEvidence, ...selection } = inspection;
    expect(_receivingEvidence).toBe(receiving.evidenceIds[0]);
    const listRequest = {
      ...selection,
      section: 'evidence',
      citation: receiverCitation,
      page: { offset: 0, limit: 20 },
    } as const;
    const complete = new SirInspector(structure, scene, evidence);
    const known = complete.inspect(listRequest);
    if (known.section !== 'evidence') throw new Error('Expected canonical receiver citations.');
    const span = known.page.entries.find(
      ({ id, path, startLine }) =>
        path === page && startLine === 2 && !receiver.evidenceIds.some((direct) => direct === id),
    );
    if (!span) throw new Error('Missing source for the browser application context.');
    const listed = await VerifiedStructureSelection.collect(
      reader,
      collected.value,
      scene,
      listRequest,
      control,
    );
    if (listed.kind !== 'ready') throw new Error(listed.reason);
    expect(SirInspector.forStructure(listed.value, evidence).inspect(listRequest)).toEqual(known);
    const expandedCitation = {
      ...selection,
      section: 'source',
      citation: receiverCitation,
      evidenceId: span.id,
    } as const;
    const selected = await VerifiedStructureSelection.collect(
      reader,
      collected.value,
      scene,
      expandedCitation,
      control,
    );
    if (selected.kind !== 'ready') throw new Error(selected.reason);
    const cited = SirInspector.forStructure(selected.value, evidence).inspect(expandedCitation);
    expect(cited).toMatchObject({
      data: {
        status: 'verified',
        location: { path: page, startLine: 2 },
      },
    });
    if (cited.section !== 'source' || cited.data.status !== 'verified')
      throw new Error('Expected pinned browser application source bytes.');
    expect(cited.data.excerpt).toBe(
      Buffer.from(fixture[page]).subarray(span.startByte, span.endByteExclusive).toString(),
    );
    for (const damaged of [
      {
        ...structure,
        associations: structure.associations.filter(
          ({ kind }) => kind !== AssociationKinds.Backend.HasRouteRegistration,
        ),
      },
      {
        ...structure,
        records: structure.records.map((row) =>
          row.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment &&
          row.id === receiver.id
            ? {
                ...row,
                extensions: {
                  ...row.extensions,
                  [ExtensionFields.FrontendBackendBridge.ReceivingOperation]: [wrongMethod.id],
                },
              }
            : row,
        ),
      },
    ])
      expect(requests(damaged).edges).toEqual([]);
  });

  it('connects the actual rendered submit path to the exact registered method and keeps the guard', () => {
    const { snapshot, dispositions, structure } = HttpRequestFixture.bind(fixture);
    const records = new Map(snapshot.records.map((record) => [record.id, record]));
    const receiver = snapshot.records.find(
      (record) => record.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment,
    );
    const registered = snapshot.records.find(
      (record) =>
        record.kind === RecordKinds.Operation &&
        record.extensions?.[ExtensionFields.Backend.HttpMethod]?.includes('POST'),
    );
    const transition = snapshot.records.find(
      (record) => record.kind === RecordKinds.WorkflowTransition,
    );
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
      ({ id }) =>
        id ===
        receiver?.extensions?.[ExtensionFields.FrontendBackendBridge.SelectedBrowserPath]?.[0],
    );
    expect(selected).toMatchObject({
      kind: 'BehaviorPath',
    });
    expect(
      selected?.kind === RecordKinds.BehaviorPath && selected.requiredFalseGuardIds,
    ).toHaveLength(1);
    expect(selected?.kind === RecordKinds.BehaviorPath && selected.nextPathId).toBeTruthy();
    expect(
      snapshot.provenance.facts.some(
        ({ subjectId, supports }) =>
          subjectId === receiver?.id &&
          supports.some(({ basis }) => basis === 'deterministic') &&
          supports.some(({ runId }) => runId === 'offline-browser'),
      ),
    ).toBe(true);
    const definition = snapshot.records.find(({ kind }) => kind === RecordKinds.WorkflowDefinition);
    if (definition === undefined) throw new Error('Missing workflow');
    const scene = HttpRequestFixture.projectWorkflow(snapshot, definition.id);
    expect(scene.kind === 'graph' && scene.edges).toEqual([
      expect.objectContaining({
        family: 'request',
        contributions: [
          expect.objectContaining({ qualifierIds: transition?.conditionEvidenceIds }),
        ],
      }),
    ]);
  });

  it.each([
    AssociationKinds.Backend.HasRouteRegistration,
    AssociationKinds.Frontend.HasBrowserBehaviorPath,
  ] as const)(
    'requires the selected %s context for the HTTP workflow progression',
    async (premiseKind) => {
      const { snapshot, origin, source } = HttpRequestFixture.bind(fixture);
      const registration = snapshot.associations.find(({ kind }) => kind === premiseKind);
      const definition = snapshot.records.find(
        ({ kind }) => kind === RecordKinds.WorkflowDefinition,
      );
      const assertion = snapshot.provenance.associations.find(
        ({ associationId }) => associationId === registration?.id,
      );
      const premise = assertion?.supports[0];
      if (!definition || !premise) throw new Error('Missing witnessed browser route.');
      const contextId = 'application-route';
      const { snapshotId: previous, ...body } = snapshot;
      const input = {
        ...body,
        contexts: [
          ...body.contexts,
          {
            id: contextId,
            kind: 'application-resolution' as const,
            evidenceIds: premise.evidenceIds,
          },
        ],
        provenance: {
          ...body.provenance,
          associations: body.provenance.associations.map((entry) =>
            entry === assertion
              ? {
                  ...entry,
                  supports: entry.supports.map((support) => ({ ...support, contextId })),
                }
              : entry,
          ),
        },
      };
      const snapshotId = CanonicalIdentity.snapshotId(input);
      expect(snapshotId).not.toBe(previous);
      const draft = SirDraft.reconstruct(new SirSnapshotSchema().payload({ ...input, snapshotId }));
      draft.verifyEvidence(source, origin, []);
      const canonical = draft.candidate();
      const wire = new ScopedProjectionWire();
      const contextless = wire.request({
        schemaVersion: scopedPins.version,
        scope: {
          snapshotId: canonical.snapshotId,
          anchor: { kind: 'record', recordId: definition.id },
          lens: 'workflow',
          perspective: 'workflow',
          context: { kind: 'contextless' },
          route: [],
          policyVersion: scopedPins.version,
          policyDigest: scopedPins.policyDigest,
        },
        mode: 'architecture',
        detail: 'overview',
        expandedNodeIds: [],
        budget: { maxPrimary: 12, maxNodes: 20, maxEdges: 24 },
      });
      const work = new StructureReadBudget({
        statements: 400,
        rows: 5000,
        items: 10000,
        bytes: 5_000_000,
        timeoutMs: 3000,
      });
      const reader = new InMemoryStructureFacts(canonical, work);
      const facts = await VerifiedStructureFacts.collect(reader, contextless, work);
      if (facts.kind !== 'ready') throw new Error(facts.reason);
      expect(() =>
        SirProjection.forScopedRequest(facts.value, contextless, 'fixture').scene(contextless),
      ).toThrow(ProjectionContextError);
      const selected = wire.request({
        ...contextless,
        scope: { ...contextless.scope, context: { kind: 'selected', ids: [contextId] } },
      });
      const qualified = await VerifiedStructureFacts.collect(reader, selected, work);
      if (qualified.kind !== 'ready') throw new Error(qualified.reason);
      const view = wire.scene(
        SirProjection.forScopedRequest(qualified.value, selected, 'fixture').scene(selected),
      );
      expect(view).toEqual(
        wire.scene(SirProjection.forScopedRequest(canonical, selected, 'fixture').scene(selected)),
      );
      if (view.kind !== 'graph') throw new Error('Missing qualified browser workflow.');
      expect(view.edges).toEqual([
        expect.objectContaining({
          family: 'request',
          contributions: [expect.objectContaining({ contextIds: [contextId] })],
        }),
      ]);
    },
  );

  it('retains the unresolved receiver gap for an observed request with no registered method', () => {
    const { snapshot } = HttpRequestFixture.bind({
      ...fixture,
      [panel]: fixture[panel].replace('method: "POST"', 'method: "DELETE"'),
    });
    const receiver = snapshot.records.find(
      (record) => record.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment,
    );
    expect(
      receiver?.extensions?.[ExtensionFields.FrontendBackendBridge.ReceiverResolution],
    ).toEqual(['unresolved']);
    const coverage = snapshot.coverage.find(
      ({ analysis, subjectId }) =>
        analysis === 'frontend_backend_bridge' && subjectId === receiver?.id,
    );
    expect(coverage?.status).toBe('partial');
    const [gapId] = coverage?.gapIds ?? [];
    const gap = snapshot.records.find(({ id }) => id === gapId);
    if (gap?.kind !== RecordKinds.AnalysisGap) throw new Error('Missing receiver coverage gap');
    expect(gap.subjectId).toBe(receiver?.id);
    expect(gap.reason).toContain('receiving operation');
    expect(
      snapshot.records.filter(
        (record) => record.kind === RecordKinds.SourceSpan && gap.evidenceIds.includes(record.id),
      ),
    ).toContainEqual(expect.objectContaining({ kind: 'SourceSpan', path: panel, startLine: 10 }));
    expect(snapshot.records.some(({ kind }) => kind === RecordKinds.WorkflowTransition)).toBe(
      false,
    );
  });

  it('withholds a different receiver at the same path and preserves the verified registration', () => {
    const target = {
      kind: 'source',
      anchor: { ...HttpRequestFixture.lines(route, 1), kind: 'callable', qualifiedSymbol: 'GET' },
    };
    const { snapshot, dispositions } = HttpRequestFixture.bind(fixture, [
      { ...request, relationship: { ...request.relationship, target } },
      workflow,
    ]);
    expect(dispositions).toContainEqual({
      id: 'request',
      status: 'withheld',
      reason: 'request-receiver-not-established',
    });
    expect(snapshot.records.some((record) => record.kind === RecordKinds.WorkflowTransition)).toBe(
      false,
    );
    expect(
      snapshot.records.filter(
        (record) =>
          record.kind === RecordKinds.Operation &&
          record.facets?.some(({ kind }) => kind === FacetKinds.Backend.HttpOperation),
      ),
    ).toHaveLength(2);
  });

  it.each([
    ['item', 'unresolved'],
    ['"other"', 'unresolved'],
    ['"fixed"', 'resolved'],
  ])('checks whether an encoded %s establishes a fixed route', (argument, resolution) => {
    const { [route]: routeSource, ...source } = fixture;
    const { snapshot } = HttpRequestFixture.bind(
      {
        ...source,
        [panel]: source[panel].replace(
          'encodeURIComponent(item)',
          `encodeURIComponent(${argument})`,
        ),
        'src/app/api/items/fixed/route.ts': routeSource,
      },
      [],
    );
    const receiver = snapshot.records.find(
      (record) => record.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment,
    );
    expect(
      receiver?.extensions?.[ExtensionFields.FrontendBackendBridge.ReceiverResolution],
    ).toEqual([resolution]);
  });

  it('keeps the possible request when the rendered prop is reassigned before its guard', () => {
    const { snapshot } = HttpRequestFixture.bind(
      {
        ...fixture,
        [page]: fixture[page].replace('item="item-1"', 'item=""'),
        [panel]: fixture[panel].replace(
          'if (!item) return;',
          'item = "updated"; if (!item) return;',
        ),
      },
      [],
    );
    const receiver = snapshot.records.find(
      (record) => record.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment,
    );
    expect(
      receiver?.extensions?.[ExtensionFields.FrontendBackendBridge.ReceiverResolution],
    ).toEqual(['resolved']);
  });

  it('keeps the request inside explicitly visible and interactive markup', () => {
    const { snapshot } = HttpRequestFixture.bind(
      {
        ...fixture,
        [page]: fixture[page].replace(
          '<Panel item="item-1" />',
          '<div hidden={false} inert={false}><Panel item="item-1" /></div>',
        ),
      },
      [],
    );
    expect(
      snapshot.records.find(
        (record) => record.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment,
      )?.extensions?.[ExtensionFields.FrontendBackendBridge.ReceiverResolution],
    ).toEqual(['resolved']);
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
        [page]: fixture[page].replace('return <Panel', 'if (true) return null; return <Panel'),
      },
    ],
    [
      'client render after a non-terminating loop',
      { [page]: fixture[page].replace('return <Panel', 'while (true) {} return <Panel') },
    ],
    [
      'inert template content',
      {
        [page]: fixture[page].replace(
          '<Panel item="item-1" />',
          '<template><Panel item="item-1" /></template>',
        ),
      },
    ],
    [
      'children forwarded into an inert template',
      {
        [page]: [
          'import { Panel } from "../panel.js";',
          'function Template({ label, ...rest }: { label?: string; children?: unknown }) {',
          '  return <template {...rest} />;',
          '}',
          'export default function Page() { return <Template><Panel item="item-1" /></Template>; }',
        ].join('\n'),
      },
    ],
    [
      'a hidden attribute forwarded into native markup',
      {
        [page]: [
          'import { Panel } from "../panel.js";',
          'function Wrapper({ label, ...rest }: { label?: string; hidden?: boolean; children?: unknown }) {',
          '  return <div {...rest} />;',
          '}',
          'export default function Page() { return <Wrapper hidden><Panel item="item-1" /></Wrapper>; }',
        ].join('\n'),
      },
    ],
    [
      'an unverified spread that could make the ancestor inert',
      {
        [page]:
          fixture[page].replace(
            '<Panel item="item-1" />',
            '<div {...getAttributes()}><Panel item="item-1" /></div>',
          ) + '\nfunction getAttributes() { return { inert: Math.random() > 0.5 }; }\n',
      },
    ],
    [
      'an inert ancestor',
      {
        [page]: fixture[page].replace(
          '<Panel item="item-1" />',
          '<div inert><Panel item="item-1" /></div>',
        ),
      },
    ],
    [
      'a hidden ancestor',
      {
        [page]: fixture[page].replace(
          '<Panel item="item-1" />',
          '<div hidden><Panel item="item-1" /></div>',
        ),
      },
    ],
    [
      'a supplied empty item that always returns from the handler',
      { [page]: fixture[page].replace('item="item-1"', 'item=""') },
    ],
    [
      'an omitted item that always returns from the handler',
      { [page]: fixture[page].replace(' item="item-1"', '') },
    ],
    [
      'disabled browser control',
      {
        [panel]: fixture[panel]
          .replace('<form onSubmit=', '<button disabled onClick=')
          .replace('}}><button type="submit">Save item</button></form>;', '}}>Save item</button>;'),
      },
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
    const { snapshot, dispositions } = HttpRequestFixture.bind({ ...fixture, ...overrides });
    expect(dispositions).toContainEqual(
      expect.objectContaining({ id: 'request', status: 'withheld' }),
    );
    expect(
      snapshot.records.some(
        (record) =>
          record.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment &&
          record.extensions?.[ExtensionFields.FrontendBackendBridge.ReceiverResolution]?.includes(
            'resolved',
          ),
      ),
    ).toBe(false);
    expect(
      snapshot.records.some(
        (record) =>
          record.kind === RecordKinds.WorkflowTransition && record.progressionKind === 'request',
      ),
    ).toBe(false);
    expect(
      snapshot.records.some(
        (record) => record.kind === RecordKinds.Callable && record.callableName === 'send',
      ),
    ).toBe(true);
  });
});
