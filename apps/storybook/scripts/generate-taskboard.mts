import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strict as assert } from 'node:assert';
import { TypeScriptSirAnalysis } from '../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { SirRdfStatements } from '@narys/semantic-model/domain/sir-rdf-statements';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import {
  JenaSirOntology,
  type PinnedOntologyAsset,
} from '../../worker/src/feature/semantic-model/infrastructure/ontology/jena-sir-ontology';
import type {
  Snapshot,
  SirRecord,
  Association,
  RecordKind,
  RecordId,
  IdentityKey,
  FactProvenance,
} from '@narys/semantic-model';

const sourceRoot = fileURLToPath(new URL('../taskboard/', import.meta.url));
const ontologyRoot = fileURLToPath(new URL('../../../packages/ontology/', import.meta.url));
const source = new Map(
  readdirSync(join(sourceRoot, 'src'), { recursive: true, encoding: 'utf8' })
    .filter((path) => /\.tsx?$/u.test(path))
    .sort()
    .map((path) => [`src/${path}`, readFileSync(join(sourceRoot, 'src', path))]),
);
const revision = CanonicalIdentity.sha256(
  CanonicalIdentity.serialize(
    [...source].map(([path, bytes]) => [path, CanonicalIdentity.sha256(bytes)]),
  ),
);
const origin = { repository: 'fixture/taskboard', revision: `sha256:${revision}` };
const seed = new TypeScriptSirAnalysis()
  .extract({
    origin,
    files: [...source].map(([path, bytes]) => ({ path, bytes })),
    startedAt: '2026-12-05T00:00:00Z',
  })
  .candidate();
const fixtureRun = {
  id: 'taskboard-authored',
  producer: 'TaskBoard source-backed fixture',
  producerVersion: '1',
  inputSha256: revision,
  startedAt: '2026-12-05T00:00:00Z',
};
type Kind<K extends RecordKind> = Extract<SirRecord, { kind: K }>;
type Contents<K extends RecordKind> = Omit<Kind<K>, 'kind' | 'id' | 'identity' | 'evidenceIds'>;

type DescribeOccurrence = <K extends RecordKind>(
  kind: K,
  prefix: string,
  description: string,
) => Kind<K>;

/** Builds the authored facts and supports for the pinned TaskBoard fixture. */
class TaskBoardFixtureBuilder {
  readonly #source: ReadonlyMap<string, Buffer>;
  readonly #origin: SourceOrigin;
  readonly #sourceRevisionId: RecordId<'SourceRevision'>;
  readonly #provenanceRunId: string;
  readonly #routeTemplate: string;
  readonly #records: Map<string, SirRecord>;
  readonly #relations: Association[];

  public constructor(input: {
    readonly source: ReadonlyMap<string, Buffer>;
    readonly origin: SourceOrigin;
    readonly seed: Snapshot;
    readonly provenanceRunId: string;
    readonly routeTemplate: string;
  }) {
    this.#source = input.source;
    this.#origin = input.origin;
    this.#sourceRevisionId = input.seed.sourceRevisionId;
    this.#provenanceRunId = input.provenanceRunId;
    this.#routeTemplate = input.routeTemplate;
    this.#records = new Map(input.seed.records.map((record) => [record.id, record]));
    this.#relations = [...input.seed.associations];
  }

  public find(id: string): SirRecord | undefined {
    return this.#records.get(id);
  }

  public replace(id: string, record: SirRecord): void {
    this.#records.set(id, record);
  }

  public records(): readonly SirRecord[] {
    return [...this.#records.values()];
  }

  public associations(): readonly Association[] {
    return [...this.#relations];
  }

  public span(path: string, needle: string, length = needle.length): RecordId<'SourceSpan'> {
    const bytes = this.#source.get(path);
    assert(bytes, path);
    const text = bytes.toString('utf8');
    const start = text.indexOf(needle);
    assert(
      start >= 0 && text.indexOf(needle, start + needle.length) === -1,
      `Ambiguous source evidence: ${path} · ${needle}`,
    );
    const end = start + length;
    const startByte = Buffer.byteLength(text.slice(0, start));
    const endByteExclusive = Buffer.byteLength(text.slice(0, end));
    const granularity = 'column';
    const identity = CanonicalIdentity.spanKey(this.#origin, {
      path,
      startByte,
      endByteExclusive,
      granularity,
    });
    const id = CanonicalIdentity.recordId<'SourceSpan'>(this.#origin, identity);
    const lines = text.slice(0, start).split('\n');
    const endLines = text.slice(0, end).split('\n');
    this.#records.set(id, {
      kind: 'SourceSpan',
      id,
      identity,
      evidenceIds: [],
      revisionId: this.#sourceRevisionId,
      path,
      fileSha256: CanonicalIdentity.sha256(bytes),
      startByte,
      endByteExclusive,
      granularity,
      startLine: lines.length,
      endLine: endLines.length,
      startColumn: [...(lines.at(-1) ?? '')].length + 1,
      endColumn: [...(endLines.at(-1) ?? '')].length,
    });
    return id;
  }

  public record<K extends RecordKind>(
    kind: K,
    policy: IdentityKey['policy'],
    key: readonly string[],
    evidenceIds: readonly RecordId<'SourceSpan'>[],
    fields: Contents<K>,
  ): RecordId<K> {
    const identity = { policy, key: CanonicalIdentity.tuple(key) };
    const id = CanonicalIdentity.recordId<K>(this.#origin, identity);
    // The generated wire schema checks this generic construction against the registered discriminators.
    this.#records.set(id, { ...fields, kind, id, identity, evidenceIds } as unknown as Kind<K>);
    return id;
  }

  public link<K extends Association['kind']>(
    kind: K,
    sourceId: Extract<Association, { kind: K }>['sourceId'],
    targetId: Extract<Association, { kind: K }>['targetId'],
  ): void {
    const id = CanonicalIdentity.associationId(kind, sourceId, targetId);
    this.#relations.push({ kind, id, sourceId, targetId } as Extract<Association, { kind: K }>);
  }

  public get<K extends RecordKind>(id: RecordId<K>, kind: K): Kind<K> {
    const item = this.#records.get(id);
    assert(item?.kind === kind, `Missing ${kind}: ${id}`);
    return item as Kind<K>;
  }

  public all<K extends RecordKind>(kind: K): readonly Kind<K>[] {
    return [...this.#records.values()].filter((item): item is Kind<K> => item.kind === kind);
  }

  public excerpt(record: SirRecord): string {
    const id = record.evidenceIds[0];
    if (!id) return '';
    const evidence = this.get(id, 'SourceSpan');
    return (
      this.#source
        .get(evidence.path)
        ?.subarray(evidence.startByte, evidence.endByteExclusive)
        .toString('utf8') ?? ''
    );
  }

  public named<K extends RecordKind>(kind: K, name: string): Kind<K> {
    const found = this.all(kind).find(
      (rec) => rec.descriptiveName === name || ('callableName' in rec && rec.callableName === name),
    );
    assert(found, `Missing ${kind} ${name}`);
    return found;
  }

  public operation(
    parent: RecordId<'Component'>,
    title: string,
    name: string,
    method?: string,
  ): RecordId<'Operation'> {
    const callable = this.named('Callable', name);
    const id = this.record(
      'Operation',
      'logical-boundary',
      [parent, callable.id],
      callable.evidenceIds,
      {
        descriptiveName: title,
        ...(method
          ? {
              writtenExpression: `${method} ${this.#routeTemplate}`,
              facets: [{ kind: 'backend.HttpOperation', evidenceIds: callable.evidenceIds }],
              extensions: {
                'backend.httpMethod': [method],
                'backend.mountedPathTemplate': [this.#routeTemplate],
              },
            }
          : {}),
      },
    );
    this.link('ExposesOperation', parent, id);
    this.link('ImplementedBy', id, callable.id);
    return id;
  }

  public sourceModule(path: string): RecordId<'SourceModule'> {
    const module = this.all('SourceModule').find(
      (item) => this.get(item.evidenceIds[0], 'SourceSpan').path === path,
    );
    assert(module, path);
    return module.id;
  }

  public describeBody(callable: string, label: string): DescribeOccurrence {
    const subject = this.named('Callable', callable);
    const root = this.all('Sequence').find(
      (item) => item.ownerId === subject.id && item.placement.kind === 'root',
    );
    assert(root, callable);
    this.#records.set(root.id, { ...root, descriptiveName: label });
    return <K extends RecordKind>(kind: K, prefix: string, description: string): Kind<K> => {
      const matches = this.all(kind).filter(
        (item) =>
          'ownerId' in item && item.ownerId === subject.id && this.excerpt(item).startsWith(prefix),
      );
      assert.equal(
        matches.length,
        1,
        `Unique source occurrence for ${callable} · ${kind} · ${prefix}`,
      );
      const match = matches[0];
      assert(match);
      this.#records.set(match.id, { ...match, descriptiveName: description });
      return match;
    };
  }

  public supports(evidenceIds: readonly RecordId<'SourceSpan'>[]): FactProvenance['supports'] {
    return [
      {
        runId: this.#provenanceRunId,
        basis: 'fixture' as const,
        evidenceIds: [...new Set(evidenceIds)],
      },
    ];
  }
}

const specifier = '/api/projects/{projectId}/tasks';
const fixture = new TaskBoardFixtureBuilder({
  source,
  origin,
  seed,
  provenanceRunId: fixtureRun.id,
  routeTemplate: specifier,
});

const route = 'src/app/api/projects/[projectId]/tasks/route.ts';
const taskFile = 'src/tasks.ts';
const page = 'src/app/projects/[projectId]/page.tsx';
const client = 'src/TaskBoard.tsx';
const databaseFile = 'src/database.ts';
const authorization = 'src/auth.ts';
const pageEvidence = fixture.span(page, '<TaskBoard projectId={projectId} />');
const handlerEvidence = fixture.named('Callable', 'PATCH').evidenceIds[0];
const databaseEvidence = fixture.span(databaseFile, "new DatabaseSync(':memory:')");
const authEvidence = fixture.named('Callable', 'resolveSession').evidenceIds[0];

const root = fixture.record(
  'System',
  'logical-boundary',
  ['taskboard', pageEvidence, handlerEvidence],
  [pageEvidence, handlerEvidence, databaseEvidence],
  { descriptiveName: 'TaskBoard' },
);
const host = fixture.record(
  'Application',
  'logical-boundary',
  ['next-host', root],
  [pageEvidence, handlerEvidence],
  {
    descriptiveName: 'TaskBoard Next.js application',
    facets: [
      { kind: 'backend.HttpBackendApplication', evidenceIds: [handlerEvidence] },
      { kind: 'frontend.WebFrontend', evidenceIds: [pageEvidence] },
    ],
  },
);
fixture.link('StructuralPart', root, host);
const frontend = fixture.record(
  'Application',
  'logical-boundary',
  ['browser', host],
  [pageEvidence],
  {
    descriptiveName: 'Frontend',
    facets: [{ kind: 'frontend.WebFrontend', evidenceIds: [pageEvidence] }],
  },
);
const backend = fixture.record(
  'Component',
  'logical-boundary',
  ['requests', host],
  [handlerEvidence],
  {
    descriptiveName: 'Backend',
  },
);
const auth = fixture.record('Component', 'logical-boundary', ['access', host], [authEvidence], {
  descriptiveName: 'Authentication',
});
const data = fixture.record(
  'DataResource',
  'logical-boundary',
  ['sqlite', host],
  [databaseEvidence],
  {
    descriptiveName: 'Database',
  },
);
for (const part of [frontend, backend, auth, data]) fixture.link('StructuralPart', host, part);
fixture.link('DependsOn', frontend, backend);
fixture.link('DependsOn', backend, auth);
fixture.link('DependsOn', backend, data);
fixture.link('DependsOn', auth, data);
const apis = [
  fixture.operation(backend, 'Retrieve project tasks', 'GET', 'GET'),
  fixture.operation(backend, 'Create task', 'POST', 'POST'),
  fixture.operation(backend, 'Apply task operations', 'PATCH', 'PATCH'),
];
const mount = fixture.record(
  'backend.MountContext',
  'contextual-finding',
  [host, route, 'root mount'],
  [handlerEvidence],
  { extensions: { 'backend.mountPrefix': [''] } },
);
for (const [index, method] of ['GET', 'POST', 'PATCH'].entries()) {
  const handler = fixture.named('Callable', method);
  const declaration = fixture.record(
    'backend.RouteDeclaration',
    'source-declaration',
    [route, handler.id],
    handler.evidenceIds,
    {
      extensions: { 'backend.declaresHttpMethod': [method], 'backend.routeFragment': [specifier] },
    },
  );
  const registration = fixture.record(
    'backend.RouteRegistration',
    'contextual-finding',
    [host, declaration, mount],
    handler.evidenceIds,
    { extensions: { 'backend.mountContext': [mount] } },
  );
  const methodExport = fixture.span(route, `export async function ${method}(`);
  const reference = fixture.record(
    'WrittenCallableReference',
    'source-occurrence',
    [registration, methodExport],
    [methodExport],
    {
      writtenReferenceText: method,
      facets: [{ kind: 'backend.HttpHandlerReference', evidenceIds: [methodExport] }],
    },
  );
  const binding = fixture.record(
    'TargetBinding',
    'contextual-finding',
    [registration, reference, handler.id],
    [methodExport],
    { referenceId: reference, callableId: handler.id, bindingLevel: 'implementation' },
  );
  const operation = fixture.get(apis[index], 'Operation');
  fixture.replace(operation.id, {
    ...operation,
    extensions: {
      ...operation.extensions,
      'backend.httpHandlerReference': [reference],
      'backend.httpHandlerBinding': [binding],
    },
  });
  fixture.link('backend.HasRouteRegistration', host, registration);
  fixture.link('backend.RegistersRoute', registration, declaration);
  fixture.link('backend.ExposesHttpOperation', registration, apis[index]);
}
fixture.operation(auth, 'Resolve session', 'resolveSession');
fixture.operation(auth, 'Check project access', 'mayEdit');
const browserCallables = ['listTasks', 'createTask', 'submitOperations'].map((name) => {
  const match = fixture
    .all('Callable')
    .find(
      (callable) =>
        callable.callableName === name &&
        fixture.get(callable.evidenceIds[0], 'SourceSpan').path === client,
    );
  assert(match);
  return match;
});
for (const [index, title] of [
  'View project tasks',
  'Create a task',
  'Complete or reopen tasks',
].entries()) {
  const callable = browserCallables[index];
  const id = fixture.record(
    'Operation',
    'logical-boundary',
    [frontend, callable.id],
    callable.evidenceIds,
    { descriptiveName: title },
  );
  fixture.link('ExposesOperation', frontend, id);
  fixture.link('ImplementedBy', id, callable.id);
}
const controls = fixture.record(
  'frontend.UserInterfaceElement',
  'source-occurrence',
  [client, pageEvidence],
  [pageEvidence],
  { descriptiveName: 'Project task controls' },
);
fixture.link('frontend.HasInterfaceElement', frontend, controls);
for (const [index, method] of ['GET', 'POST', 'PATCH'].entries()) {
  const callable = browserCallables[index];
  const call = fixture
    .all('CallSite')
    .find((item) => item.callerId === callable.id && fixture.excerpt(item).startsWith('fetch('));
  assert(call);
  const eventEvidence = [
    fixture.span(client, 'void listTasks(projectId).then'),
    fixture.span(client, 'await createTask(projectId, title)'),
    fixture.span(client, 'const summary = await submitOperations(projectId'),
  ][index];
  const action = fixture.record(
    'frontend.UserAction',
    'source-occurrence',
    [controls, method],
    [eventEvidence],
    { descriptiveName: ['Load tasks', 'Submit a new task', 'Submit status changes'][index] },
  );
  fixture.link('frontend.OffersUserAction', controls, action);
  const path = fixture.record(
    'BehaviorPath',
    'contextual-finding',
    [action, callable.id, call.id],
    call.evidenceIds,
    {
      descriptiveName: `${method} same-origin request`,
      callableId: callable.id,
      leadingCallSiteId: call.id,
      requiredFalseGuardIds: [],
      requiredTrueGuardIds: [],
      selectedBindingIds: [],
    },
  );
  const written = fixture.record(
    'frontend.WrittenRequestDestination',
    'source-occurrence',
    [call.id, 'fetch destination'],
    call.evidenceIds,
    {
      extensions: {
        'frontend.writtenDestinationExpression': [
          fixture.excerpt(call).split(',')[0].slice('fetch('.length),
        ],
      },
    },
  );
  const writtenAddress = fixture.excerpt(call).split(',')[0].slice('fetch('.length);
  assert.equal(writtenAddress, `\`/api/projects/\${encodeURIComponent(projectId)}/tasks\``);
  const destination = fixture.record(
    'frontend.ResolvedRequestDestination',
    'contextual-finding',
    [written, host],
    [...call.evidenceIds, pageEvidence],
    {
      extensions: {
        'frontend.resolvedDestinationAddress': [specifier],
        'frontend.resolvedDestinationContext': [
          'Same-origin TaskBoard app; projectId is encoded as one segment.',
        ],
      },
    },
  );
  const outbound = fixture.record(
    'frontend.OutboundHttpRequest',
    'source-occurrence',
    [call.id, 'fetch'],
    call.evidenceIds,
    {
      extensions: {
        'frontend.requestCallSite': [call.id],
        'frontend.outboundRequestMethod': [method],
        'frontend.writtenRequestDestination': [written],
        'frontend.resolvedRequestDestination': [destination],
        'frontend.destinationResolution': ['resolved-relative'],
      },
    },
  );
  fixture.link('frontend.HasBrowserBehaviorPath', action, path);
  fixture.link('frontend.CanInitiateOutboundRequest', path, outbound);
  const op = fixture.get(apis[index], 'Operation');
  fixture.record(
    'frontend_backend_bridge.ReceiverAssessment',
    'contextual-finding',
    [outbound, path, host, op.id],
    [...call.evidenceIds, pageEvidence, ...op.evidenceIds],
    {
      descriptiveName: 'Same-origin Next.js route receiver',
      extensions: {
        'frontend_backend_bridge.assessedRequest': [outbound],
        'frontend_backend_bridge.selectedBrowserPath': [path],
        'frontend_backend_bridge.receiverResolution': ['resolved'],
        'frontend_backend_bridge.receivingApplication': [host],
        'frontend_backend_bridge.receivingOperation': [op.id],
        'frontend_backend_bridge.requestEvidence': call.evidenceIds,
        'frontend_backend_bridge.applicationContextEvidence': [pageEvidence],
        'frontend_backend_bridge.receivingOperationEvidence': op.evidenceIds,
      },
    },
  );
}
const patch = fixture.named('Callable', 'PATCH');
const accessGuard = fixture
  .all('Decision')
  .find(
    (item) => item.ownerId === patch.id && fixture.excerpt(item).startsWith('if (!access.mayEdit'),
  );
assert(accessGuard?.guardId);
const lookupEvidence = fixture.span(
  authorization,
  'SELECT can_edit FROM project_members WHERE project_id = ? AND user_id = ?',
);
const gate = fixture.record(
  'auth.AuthorizationGate',
  'source-occurrence',
  [patch.id, accessGuard.id],
  [...accessGuard.evidenceIds, lookupEvidence],
  { descriptiveName: 'Check project edit access' },
);
const condition = fixture.record(
  'auth.AuthorizationCondition',
  'source-occurrence',
  [gate, accessGuard.guardId],
  [lookupEvidence],
  {
    descriptiveName: 'Editable membership',
    extensions: {
      'auth.conditionDescription': ['A project membership with can_edit = 1 is required.'],
    },
  },
);
const protectedPatch = fixture.record(
  'auth.ProtectedOperation',
  'contextual-finding',
  [apis[2], gate],
  patch.evidenceIds,
  { descriptiveName: 'Apply task operations' },
);
fixture.link('auth.EvaluatesCondition', gate, condition);
fixture.link('auth.HasAuthorizationGuard', condition, accessGuard.guardId);
fixture.link('auth.HasGateBehavior', gate, accessGuard.id);
fixture.link('auth.GuardsOperation', gate, protectedPatch);
const sessionEvidence = fixture.span(
  authorization,
  'SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?',
);
const identityCheck = fixture.record(
  'auth.RequestIdentityBinding',
  'source-occurrence',
  [patch.id, sessionEvidence],
  [authEvidence, sessionEvidence],
  {
    descriptiveName: 'Request user from an unexpired cookie session',
    extensions: { 'auth.bindingSite': [authEvidence], 'auth.bindingResolution': ['unresolved'] },
  },
);
fixture.link('auth.EvaluatesRequestIdentity', gate, identityCheck);
const importEvidence = fixture.span(route, "import { ProjectAccess } from '../../../../../auth';");
const imported = fixture.record(
  'WrittenModuleReference',
  'source-occurrence',
  [fixture.sourceModule(route), importEvidence],
  [importEvidence],
  {
    moduleId: fixture.sourceModule(route),
    moduleSpecifier: '../../../../../auth',
    writtenLocalName: 'ProjectAccess',
    referencedExportName: 'ProjectAccess',
    moduleReferenceKind: 'import',
    moduleReferenceUsage: 'value',
  },
);
fixture.record(
  'ModuleReferenceResolution',
  'contextual-finding',
  [imported, fixture.sourceModule(authorization)],
  [importEvidence, authEvidence],
  {
    referenceId: imported,
    locatedModuleId: fixture.sourceModule(authorization),
    outcome: 'resolved',
  },
);

for (const table of ['users', 'sessions', 'projects', 'project_members', 'tasks']) {
  const evidence = fixture.span(databaseFile, `CREATE TABLE ${table} (`);
  const id = fixture.record('sql_database.Table', 'logical-boundary', [data, table], [evidence], {
    descriptiveName: table,
    extensions: { 'sql_database.declaredName': [table] },
  });
  fixture.link('StructuralPart', data, id);
}

const tasksTable = fixture.named('sql_database.Table', 'tasks');
for (const [action, sql] of [
  [
    'read',
    'SELECT id, title, completed FROM tasks WHERE project_id = ? ORDER BY id',
    'findByProjectId',
  ],
  ['insert', 'INSERT INTO tasks (id, project_id, title) VALUES (?, ?, ?)', 'create'],
  ['update', 'UPDATE tasks SET completed = ? WHERE id = ? AND project_id = ?', 'saveAll'],
] as const) {
  const evidence = fixture.span(databaseFile, sql);
  const def = fixture.record(
    'sql_database.SqlStatementDefinition',
    'source-declaration',
    [fixture.sourceModule(databaseFile), evidence],
    [evidence],
    { descriptiveName: sql, writtenExpression: sql },
  );
  const target = fixture.record(
    'sql_database.TargetReference',
    'source-occurrence',
    [def, tasksTable.id],
    [evidence],
    {
      extensions: {
        'sql_database.writtenTargetExpression': ['tasks'],
        'sql_database.resolvesTo': [tasksTable.id],
      },
    },
  );
  const effect = fixture.record(
    'sql_database.StatementEffect',
    'contextual-finding',
    [def, action, target],
    [evidence],
    {
      extensions: {
        'sql_database.actionKind': [action],
        'sql_database.actionTargetReference': [target],
      },
    },
  );
  fixture.link('sql_database.SpecifiesStatementEffect', def, effect);
}
const handler = fixture.describeBody('PATCH', 'PATCH request body');
handler('CallSite', 'access.resolveSession', 'Resolve session');
handler('Assignment', 'command =', 'Validate task operations');
handler('Assignment', '{ projectId } = await params', 'Read project identity');
handler('CallSite', 'access.mayEdit', 'Check project access');
handler('CallSite', 'apply.execute', 'Apply task operations service');
handler('Assignment', 'result = await apply.execute', 'Request task operations');
handler('Await', 'await apply.execute', 'Await application service');
handler('Return', 'return new Response(null, { status: 401', 'Return unauthorized');
handler('Return', 'return new Response(null, { status: 400', 'Return validation error');
handler('Return', 'return new Response(null, { status: 403', 'Return forbidden');
handler('Return', 'return Response.json(result)', 'Return processing result');

const applicationService = fixture.describeBody('execute', 'Task-operation service body');
const operationLoop = applicationService(
  'CollectionIteration',
  'for (const operation',
  'Process requested operations',
);
const loopBody = fixture
  .all('Sequence')
  .find((item) => item.placement.kind === 'child' && item.placement.parentId === operationLoop.id);
assert(loopBody);
fixture.replace(loopBody.id, { ...loopBody, descriptiveName: 'Per-operation body' });
const invalidOperation = applicationService(
  'Decision',
  'if (!task',
  'Missing task or invalid operation?',
);
const skipBranch = fixture
  .all('BranchRegion')
  .find(
    (branch) =>
      branch.placement.kind === 'child' && branch.placement.parentId === invalidOperation.id,
  );
assert(skipBranch);
fixture.replace(skipBranch.id, { ...skipBranch, descriptiveName: 'Skip invalid operation' });
applicationService('Continue', 'continue', 'Continue with next operation');
applicationService('MultiWaySelection', 'switch (operation.type)', 'Select operation type');
applicationService('CallSite', 'changedTasks.set', 'Register changed task');
const serviceOwner = fixture.named('Callable', 'execute').id;
const caseExits = fixture
  .all('ControlFlowTransition')
  .filter(({ ownerId, transitionKind }) => ownerId === serviceOwner && transitionKind === 'break');
assert.equal(caseExits.length, 2);
assert.equal(caseExits[0]?.targetId, caseExits[1]?.targetId);
const caseJoin = fixture.find(caseExits[0]?.targetId ?? '');
assert(caseJoin);
fixture.replace(caseJoin.id, { ...caseJoin, descriptiveName: 'Operation cases rejoin' });
applicationService('CallSite', 'task.complete', 'Complete task');
applicationService('CallSite', 'task.reopen', 'Reopen task');
const persistence = applicationService('Decision', 'if (processed > 0', 'Changes to persist?');
const persistBranch = fixture
  .all('BranchRegion')
  .find(
    (branch) => branch.placement.kind === 'child' && branch.placement.parentId === persistence.id,
  );
assert(persistBranch);
fixture.replace(persistBranch.id, { ...persistBranch, descriptiveName: 'Persist changed tasks' });
applicationService('Await', 'await this.repository.saveAll', 'Await persistence');
applicationService('CallSite', 'this.repository.saveAll', 'Save changed tasks');

const service = fixture.named('Callable', 'execute');
const serviceRoot = fixture
  .all('Sequence')
  .find((item) => item.ownerId === service.id && item.placement.kind === 'root');
assert(serviceRoot);
const iteration = fixture.all('CollectionIteration').find((item) => item.ownerId === service.id);
assert(iteration);
fixture.record(
  'BehaviorGroup',
  'contextual-finding',
  [serviceRoot.id, iteration.id],
  iteration.evidenceIds,
  {
    descriptiveName: 'Apply requested operations',
    regionId: serviceRoot.id,
    memberIds: [iteration.id],
    basis: 'source-supported',
  },
);
fixture.record(
  'SemanticRoleClaim',
  'contextual-finding',
  [service.id, 'application service'],
  service.evidenceIds,
  {
    subjectId: service.id,
    roleIri: 'urn:uuid:7c5125dd-df1e-5f49-bebf-7c48760d42a3',
    basis: 'source-supported',
  },
);
const requestInput = fixture.record(
  'OperationInput',
  'contextual-finding',
  [apis[2], 'operations payload'],
  fixture.named('Callable', 'parseOperations').evidenceIds,
  {
    inputName: 'Operations and dry-run flag',
  },
);
fixture.link('OperationHasInput', apis[2], requestInput);
for (const status of [401, 400, 403]) {
  const match = fixture
    .all('Return')
    .find(
      (item) => item.ownerId === patch.id && fixture.excerpt(item).includes(`status: ${status}`),
    );
  assert(match);
  const outcome = fixture.record(
    'DeclaredOutcome',
    'contextual-finding',
    [apis[2], String(status)],
    match.evidenceIds,
    {
      descriptiveName: `HTTP ${status}`,
    },
  );
  fixture.link('OperationHasOutcome', apis[2], outcome);
}

const { snapshotId: _seedId, ...body } = seed;
const relations = fixture.associations();
const construction = {
  ...body,
  ontology: {
    ...seed.ontology,
    modules: [
      'software',
      'backend',
      'frontend',
      'frontend_backend_bridge',
      'auth',
      'sql_database',
    ] as const,
  },
  records: [...fixture.records()],
  associations: relations,
  provenance: { ...seed.provenance, runs: [...seed.provenance.runs, fixtureRun] },
};
const structural = { ...construction, snapshotId: CanonicalIdentity.snapshotId(construction) };
const assertions = new Map(
  seed.provenance.facts.map((fact) => [
    SirRdfStatements.key({
      subject: fact.subjectId,
      predicate: fact.predicateIri,
      object: fact.object,
    }),
    fact,
  ]),
);
const relationshipKeys = new Set(
  relations.map((item) => SirRdfStatements.key(SirRdfStatements.association(item))),
);
const relationshipSupport = new Map(
  seed.provenance.associations.map((item) => [item.associationId, item]),
);
const completed = {
  ...construction,
  provenance: {
    ...construction.provenance,
    facts: SirRdfStatements.assertedBy(structural).flatMap((statement) => {
      const key = SirRdfStatements.key(statement);
      if (relationshipKeys.has(key)) return [];
      const original = assertions.get(key);
      if (original) return [original];
      const subject = fixture.find(statement.subject);
      assert(subject, statement.subject);
      return [
        {
          subjectId: subject.id,
          predicateIri: statement.predicate,
          object: statement.object,
          supports: fixture.supports(subject.evidenceIds),
        } as FactProvenance,
      ];
    }),
    associations: relations.map(
      (item) =>
        relationshipSupport.get(item.id) ?? {
          associationId: item.id,
          supports: fixture.supports([
            ...(fixture.find(item.sourceId)?.evidenceIds ?? []),
            ...(fixture.find(item.targetId)?.evidenceIds ?? []),
          ]),
        },
    ),
  },
};
const snapshot: Snapshot = new SirSnapshotSchema().decode(
  JSON.stringify({ ...completed, snapshotId: CanonicalIdentity.snapshotId(completed) }),
);
const draft = SirDraft.reconstruct(snapshot);
const count = draft.verifyEvidence({ read: (_origin, path) => source.get(path) }, origin, []);
const jena = process.env.NARYS_JENA_BIN;
if (!jena) throw new Error('NARYS_JENA_BIN is required for canonical fixture validation.');
class TaskBoardOntologyVerification {
  readonly #jena: string;
  readonly #root: string;

  public constructor(jena: string, root: string) {
    this.#jena = jena;
    this.#root = root;
  }

  public async verify(snapshot: Snapshot): Promise<void> {
    const modules = Object.fromEntries(
      snapshot.ontology.modules.map((name) => [
        name,
        {
          graph: this.#asset(`${name}/ontology.ttl`),
          shapes: this.#asset(`${name}/shapes.ttl`),
          integrity: readdirSync(join(this.#root, name, 'queries'))
            .filter((file) => {
              if (!file.endsWith('violations.rq')) return false;
              // A conformance query over a negative test report is not an instance integrity query.
              const query = readFileSync(join(this.#root, name, 'queries', file), 'utf8').replace(
                /^\s*#.*$/gmu,
                '',
              );
              return /\bSELECT\b/iu.test(query) && !query.includes('sh:ValidationReport');
            })
            .map((file) => this.#asset(`${name}/queries/${file}`)),
        },
      ]),
    );
    await new JenaSirOntology(this.#jena, this.#root, modules).verify(
      snapshot.ontology,
      SirRdfStatements.assertedBy(snapshot),
    );
  }

  #asset(path: string): PinnedOntologyAsset {
    return { path, sha256: CanonicalIdentity.sha256(readFileSync(join(this.#root, path))) };
  }
}

await new TaskBoardOntologyVerification(jena, ontologyRoot).verify(snapshot);
const artifact = JSON.stringify(snapshot);
const destination = new URL('../src/taskboard/taskboard.draft4.sir.json', import.meta.url);
const artifactDigest = CanonicalIdentity.sha256(artifact);
if (process.argv.includes('--check')) {
  assert.equal(CanonicalIdentity.sha256(readFileSync(destination)), artifactDigest);
} else writeFileSync(destination, artifact);
console.log(
  JSON.stringify(
    {
      snapshotId: snapshot.snapshotId,
      artifactDigest,
      files: source.size,
      records: snapshot.records.length,
      relationships: relations.length,
      spans: count,
      modules: snapshot.ontology.modules,
    },
    null,
    2,
  ),
);
