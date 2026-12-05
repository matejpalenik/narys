import {
  ArchitectureDisplayKind,
  type ArchitectureElement,
  type Observation,
  type StartingMap,
} from '../../src/feature/architecture/domain/observations';
import {
  AnalysisPhase,
  AnalysisScopeStatus,
} from '../../src/feature/architecture/domain/repository-analysis';

export const firstMapReportedGap = {
  id: 'tool-call-budget',
  label: 'Workspace application',
  path: 'apps/narys/package.json',
  phase: AnalysisPhase.Extraction,
  status: AnalysisScopeStatus.Unexamined,
  reason: 'The extraction tool-call budget expired before examining this file.',
} as const;

export const firstMapVerificationGap = {
  ...firstMapReportedGap,
  id: 'checked-binding',
  phase: AnalysisPhase.Verification,
  status: AnalysisScopeStatus.Unresolved,
  reason: 'No target declaration was verified for this call.',
} as const;

export function firstMapFixture(input: {
  workspaceId: string;
  repositoryId: string;
  commit: string;
}) {
  const scope = {
    id: 'checked-scope',
    label: 'Workspace application',
    root: 'src',
    phase: AnalysisPhase.Verification,
    status: AnalysisScopeStatus.Checked,
    reason: null,
    index: null,
    deadline: 0,
    attempt: null,
    sessionId: null,
    turnId: null,
    records: null,
  } as const;
  const sharedScope = { ...scope, id: 'shared-scope', label: 'Shared worker code' };
  const scopes = [
    scope,
    sharedScope,
    {
      ...scope,
      id: 'failed-scope',
      label: 'Analysis worker',
      status: AnalysisScopeStatus.Failed,
      reason: 'managed-turn-failed',
    },
  ];
  const elements = [
    {
      id: 'dispatch',
      name: 'Dispatch due work',
      kind: 'call',
      scopeId: scope.id,
      evidenceClaimId: 'invocation',
    },
    {
      id: 'claim-work',
      name: 'Claim the next job',
      kind: 'method',
      scopeId: sharedScope.id,
      evidenceClaimId: 'implementation',
    },
  ] as const;
  const observations = [
    {
      id: 'invocation',
      title: 'Dispatch due work',
      path: 'src/dispatch.ts',
      excerpt: 'return worker.runDueWork();',
    },
    {
      id: 'implementation',
      title: 'Claim the next job',
      path: 'src/worker.ts',
      excerpt: 'runDueWork() { return this.jobs.claim(); }',
    },
    { id: 'call', title: 'Calls', path: 'src/dispatch.ts', excerpt: 'return worker.runDueWork();' },
  ].map((item) => ({
    id: item.id,
    scopeId: item.id === 'implementation' ? sharedScope.id : scope.id,
    title: item.title,
    description: 'Checked source at the pinned revision.',
    status: 'supported' as const,
    evidence: {
      workspaceId: input.workspaceId,
      scopeId: item.id === 'implementation' ? sharedScope.id : scope.id,
      claimId: item.id,
      revision: input.commit,
      path: item.path,
      startLine: 1,
      endLine: 1,
      excerpt: item.excerpt,
      url: `https://github.com/${input.repositoryId}/blob/${input.commit}/${item.path}#L1-L1`,
    },
    ...(item.id === 'call' && {
      targetEvidence: {
        workspaceId: input.workspaceId,
        scopeId: scope.id,
        claimId: item.id,
        revision: input.commit,
        path: 'src/worker.ts',
        startLine: 1,
        endLine: 1,
        excerpt: 'runDueWork() { return this.jobs.claim(); }',
        url: `https://github.com/${input.repositoryId}/blob/${input.commit}/src/worker.ts#L1-L1`,
      },
    }),
  }));
  const map: StartingMap = {
    ...input,
    path: '.',
    scopes: [
      { id: 'root', label: 'Repository', parentId: null },
      { id: scope.id, label: scope.label, parentId: 'root' },
      { id: sharedScope.id, label: sharedScope.label, parentId: 'root' },
    ],
    elements: elements.map((element) => ({ ...element, responsibility: element.name })),
    relationships: [
      {
        id: 'call',
        scopeId: scope.id,
        sourceElementId: 'dispatch',
        targetElementId: 'claim-work',
        kind: 'Calls',
        evidenceClaimId: 'call',
      },
    ],
    observations,
  };
  return { scopes, map };
}

/** Provides the same expandable, pinned worker handoff to Storybook and the running app. */
export function expandableFirstMapFixture(input: Parameters<typeof firstMapFixture>[0]) {
  const { scopes, map } = firstMapFixture(input);
  const nodes = scopes.slice(0, 2).map((scope, index) => ({
    id: 'group-' + scope.id,
    scopeId: 'root',
    name: scope.label,
    expandableScopeId: scope.id,
    evidenceClaimId: index === 0 ? 'invocation' : 'implementation',
    responsibility: scope.label,
    presentation:
      index === 0
        ? { kind: ArchitectureDisplayKind.HttpServer, technology: 'HTTP server' }
        : { kind: ArchitectureDisplayKind.Worker, technology: 'Background process' },
  }));
  const relation = map.relationships[0];
  if (!relation) throw new Error('The worker handoff fixture requires a checked relationship.');
  const typed = [
    {
      id: 'browser',
      kind: ArchitectureDisplayKind.ClientApp,
      name: 'Workspace in the browser',
      technology: 'Client entry',
      path: 'src/browser.ts',
      excerpt: 'export const start = () => renderWorkspace();',
    },
    {
      id: 'db',
      kind: ArchitectureDisplayKind.Database,
      name: 'Workspace SQLite',
      technology: 'Relational database',
      path: 'src/schema.ts',
      excerpt: "export const workspace = sqliteTable('workspace', columns);",
    },
    {
      id: 'github',
      kind: ArchitectureDisplayKind.ExternalSystem,
      name: 'GitHub',
      technology: 'External integration',
      path: 'src/github.ts',
      excerpt: "export const github = new URL('https://api.github.com');",
    },
    {
      id: 'shared',
      kind: ArchitectureDisplayKind.SharedModule,
      name: 'Workspace view contract',
      technology: 'Shared module',
      path: 'src/contract.ts',
      excerpt: 'export type Workspace = { readonly id: string };',
    },
  ];
  const rootComponents: ArchitectureElement[] = typed.map(({ id, kind, name, technology }) => ({
    id,
    scopeId: 'root',
    name,
    responsibility: name,
    evidenceClaimId: id,
    presentation: { kind, technology },
  }));
  const rootEvidence: Observation[] = typed.map(({ id, name, path, excerpt }) => ({
    id,
    title: name,
    description: name,
    scopeId: 'root',
    status: 'supported',
    evidence: {
      workspaceId: input.workspaceId,
      revision: input.commit,
      scopeId: 'root',
      claimId: id,
      path,
      startLine: 1,
      endLine: 1,
      excerpt,
      url: `https://github.com/${input.repositoryId}/blob/${input.commit}/${path}#L1-L1`,
    },
  }));
  const projection: StartingMap = {
    ...map,
    projectionRoot: 'root',
    elements: [...nodes, ...rootComponents, ...map.elements],
    observations: [...map.observations, ...rootEvidence],
    relationships: [
      {
        ...relation,
        scopeId: 'root',
        evidenceScopeId: relation.scopeId,
        sourceGroupElementId: 'group-checked-scope',
        targetGroupElementId: 'group-shared-scope',
      },
    ],
  };
  return { scopes, map: projection };
}
