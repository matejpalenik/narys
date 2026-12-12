import type { Snapshot } from '@narys/semantic-model';
import type { SourceOrigin } from '@narys/semantic-model/domain/canonical-identity';
import type { PinnedSourceReader } from '@narys/semantic-model/domain/source-evidence';
import { describe, expect, it } from 'vitest';
import { SemanticBindingService } from '../../src/feature/semantic-model/application/semantic-binding';
import { SemanticFindingsContract } from '../../src/feature/semantic-model/contract/semantic-findings-contract';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { TypeScriptSirAnalysis } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { AssociationKinds, ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';

const manifest = '{"name":"transport-example","dependencies":{"next":"16.0.0"}}';
const config = 'export default function config() { return { basePath: "/service" }; }';
const route = 'export function PUT() { return Response.json({ accepted: true }); }';
const routePath = 'products/src/app/(public)/items/[itemId]/route.ts';
const startedAt = '2026-12-05T00:00:00.000Z';

class NextAppRouterFixture {
  private constructor() {}

  public static extract(
    this: void,
    sources: Readonly<Record<string, string>>,
    hiddenPaths: readonly string[] = [],
  ): {
    readonly origin: SourceOrigin;
    readonly source: PinnedSourceReader;
    readonly structure: Snapshot;
  } {
    const files = Object.entries(sources).map(([path, text]) => ({
      path,
      bytes: Buffer.from(text),
    }));
    const origin = {
      repository: 'fixture:route-registration',
      revision: CanonicalIdentity.sha256(CanonicalIdentity.serialize(sources)),
    };
    const source = {
      read: (_origin: typeof origin, path: string) =>
        files.find((item) => item.path === path)?.bytes,
    };
    const structure = new TypeScriptSirAnalysis()
      .extract({
        origin,
        files,
        startedAt,
        inventoryPaths: [...Object.keys(sources), ...hiddenPaths],
      })
      .candidate();
    return { origin, source, structure };
  }
}

describe('Next.js App Router registration', () => {
  it('establishes the application-owned route and the existing method implementation', () => {
    const sources = {
      'products/package.json': manifest,
      'products/next.config.mjs': config,
      [routePath]: route,
    };
    const { structure, origin, source } = NextAppRouterFixture.extract(sources);
    const snapshot = new SirSnapshotSchema().payload(structure);
    const records = new Map(snapshot.records.map((record) => [record.id, record]));
    const app = snapshot.records.find((record) => record.kind === RecordKinds.Application);
    const handler = snapshot.records.find(
      (record) => record.kind === RecordKinds.Callable && record.callableName === 'PUT',
    );
    const operation = snapshot.records.find((record) => record.kind === RecordKinds.Operation);
    const registration = snapshot.records.find(
      (record) => record.kind === RecordKinds.Backend.RouteRegistration,
    );
    const declaration = snapshot.records.find(
      (record) => record.kind === RecordKinds.Backend.RouteDeclaration,
    );
    const witness = snapshot.records.find(
      (record) => record.kind === RecordKinds.NextjsAppRouter.FrameworkRegistrationEvidence,
    );
    expect(app?.facets?.map(({ kind }) => kind)).toEqual(['backend.HttpBackendApplication']);
    expect(operation?.extensions).toMatchObject({
      'backend.httpMethod': ['PUT'],
      'backend.mountedPathTemplate': ['/service/items/{itemId}'],
    });
    const bindingId = operation?.extensions?.[ExtensionFields.Backend.HttpHandlerBinding]?.[0];
    expect(bindingId).toBeDefined();
    expect(bindingId === undefined ? undefined : records.get(bindingId)).toMatchObject({
      kind: 'TargetBinding',
      callableId: handler?.id,
      bindingLevel: 'implementation',
    });
    expect(snapshot.associations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'backend.HasRouteRegistration',
          sourceId: app?.id,
          targetId: registration?.id,
        }),
        expect.objectContaining({
          kind: 'backend.RegistersRoute',
          sourceId: registration?.id,
          targetId: declaration?.id,
        }),
        expect.objectContaining({
          kind: 'backend.ExposesHttpOperation',
          sourceId: registration?.id,
          targetId: operation?.id,
        }),
        expect.objectContaining({
          kind: 'ImplementedBy',
          sourceId: operation?.id,
          targetId: handler?.id,
        }),
      ]),
    );
    const spans = (ids: readonly string[] | undefined) =>
      ids?.map((id) => snapshot.records.find((record) => record.id === id));
    expect(
      spans(witness?.extensions?.[ExtensionFields.NextjsAppRouter.MethodExportEvidence]),
    ).toEqual([
      expect.objectContaining({ path: routePath, startLine: 1, startColumn: 17, endColumn: 19 }),
    ]);
    expect(
      spans(witness?.extensions?.[ExtensionFields.NextjsAppRouter.RouteContextEvidence]),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'products/package.json' }),
        expect.objectContaining({ path: 'products/next.config.mjs' }),
      ]),
    );
    expect(snapshot.ontology.modules).toEqual(
      expect.arrayContaining(['backend', 'nextjs_app_router']),
    );
    expect(snapshot.coverage).toContainEqual({
      subjectId: operation?.id,
      analysis: 'nextjs_app_router',
      status: 'complete',
      gapIds: [],
    });
    expect(
      snapshot.provenance.facts.some(
        ({ subjectId, supports }) =>
          subjectId === operation?.id && supports.some(({ basis }) => basis === 'deterministic'),
      ),
    ).toBe(true);

    const identity = {
      runId: 'offline/routes',
      federationSha256: snapshot.ontology.federationSha256,
    };
    const artifact = SemanticFindingsContract.decode(
      CanonicalIdentity.jsonBytes({
        ...identity,
        version: 'narys-semantic-findings/v1',
        ontologySelection: [],
        findings: [],
      }),
      identity,
    );
    const bound = new SemanticBindingService({
      origin,
      source,
      structure,
      producer: {
        id: 'semantics',
        producer: 'codex',
        producerVersion: 'fixture',
        inputSha256: CanonicalIdentity.sha256('fixture'),
        startedAt,
      },
    })
      .bind(artifact)
      .draft.candidate();
    expect(new SirSnapshotSchema().payload(bound).records).toContainEqual(operation);
    expect(bound.ontology.modules).toEqual(snapshot.ontology.modules);
    expect(bound.coverage.filter(({ analysis }) => analysis === 'nextjs_app_router')).toEqual(
      snapshot.coverage.filter(({ analysis }) => analysis === 'nextjs_app_router'),
    );
    expect(
      NextAppRouterFixture.extract(Object.fromEntries(Object.entries(sources).reverse())).structure
        .snapshotId,
    ).toEqual(snapshot.snapshotId);
  });

  it('keeps the same method and address in two independently configured applications', () => {
    const { structure } = NextAppRouterFixture.extract({
      'one/package.json': manifest,
      'one/app/items/[first]/route.ts': route,
      'two/package.json': manifest,
      'two/app/items/[second]/route.ts': route,
    });
    const applications = structure.records.filter(({ kind }) => kind === RecordKinds.Application);
    const incoming = structure.associations.filter(
      ({ kind }) => kind === AssociationKinds.Backend.HasRouteRegistration,
    );
    expect(applications).toHaveLength(2);
    expect(incoming).toHaveLength(2);
    expect(new Set(incoming.map(({ sourceId }) => sourceId))).toEqual(
      new Set(applications.map(({ id }) => id)),
    );
  });

  it('records an assessed route gap for a competing outlet outside authorized source', () => {
    const { structure } = NextAppRouterFixture.extract(
      { 'products/package.json': manifest, [routePath]: route },
      ['products/src/app/items/[slug]/route.js'],
    );
    const snapshot = new SirSnapshotSchema().payload(structure);
    const sourceModule = snapshot.records.find(({ kind }) => kind === RecordKinds.SourceModule);
    const coverage = snapshot.coverage.find(({ analysis }) => analysis === 'nextjs_app_router');
    expect(coverage).toMatchObject({ subjectId: sourceModule?.id, status: 'partial' });
    const [gapId] = coverage?.gapIds ?? [];
    const gap = snapshot.records.find(({ id }) => id === gapId);
    if (gap?.kind !== RecordKinds.AnalysisGap) throw new Error('Missing route coverage gap');
    expect(gap.subjectId).toBe(sourceModule?.id);
    expect(gap.evidenceIds).toEqual(sourceModule?.evidenceIds);
    expect(gap.reason).toContain('unique');
    expect(
      snapshot.records.some(({ kind }) => kind === RecordKinds.Backend.RouteRegistration),
    ).toBe(false);
  });

  it('records the checked method when another export in the same file is unsupported', () => {
    const { structure } = NextAppRouterFixture.extract({
      'products/package.json': manifest,
      [routePath]: `${route}\nconst post = () => Response.json({});\nexport { post as POST };`,
    });
    const snapshot = new SirSnapshotSchema().payload(structure);
    const sourceModule = snapshot.records.find(({ kind }) => kind === RecordKinds.SourceModule);
    const operation = snapshot.records.find((record) => record.kind === RecordKinds.Operation);
    expect(operation?.extensions?.[ExtensionFields.Backend.HttpMethod]).toEqual(['PUT']);
    expect(snapshot.coverage.filter(({ analysis }) => analysis === 'nextjs_app_router')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ subjectId: operation?.id, status: 'complete' }),
        expect.objectContaining({ subjectId: sourceModule?.id, status: 'partial' }),
      ]),
    );
  });

  it.each([
    ['missing framework', { 'products/package.json': '{"name":"products"}' }, []],
    ['ambiguous route', { 'products/src/app/(staff)/items/[slug]/route.ts': route }, []],
    [
      'conflicting page',
      { 'products/src/app/items/[slug]/page.ts': 'export default function Page() {}' },
      [],
    ],
    ['hidden competing route', {}, ['products/src/app/items/[slug]/route.js']],
    ['hidden routing configuration', {}, ['products/next.config.ts']],
    ['malformed routing configuration', { 'products/next.config.ts': 'export default {' }, []],
    [
      'root app directory takes precedence',
      { 'products/app/page.ts': 'export default function Page() {}' },
      [],
    ],
    [
      'unresolved rewrite',
      { 'products/next.config.ts': 'export default { async rewrites() { return []; } };' },
      [],
    ],
    ['inactive HTTP export', { [routePath]: 'function PUT() { return Response.json({}); }' }, []],
  ] as const)('withholds the registration for %s', (_reason, overrides, hiddenPaths) => {
    const { structure } = NextAppRouterFixture.extract(
      { 'products/package.json': manifest, [routePath]: route, ...overrides },
      hiddenPaths,
    );
    expect(
      structure.records.some(({ kind }) => kind === RecordKinds.Backend.RouteRegistration),
    ).toBe(false);
    expect(structure.records.some(({ kind }) => kind === RecordKinds.Callable)).toBe(true);
  });
});
