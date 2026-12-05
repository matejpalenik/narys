import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strict as assert } from 'node:assert';
import { TypeScriptSirAnalysis } from '../../../../../apps/narys/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { CanonicalIdentity } from '../../../../../apps/narys/src/feature/semantic-model/domain/canonical-identity';
import { SirDraft } from '../../../../../apps/narys/src/feature/semantic-model/domain/sir-draft';
import { SirRdfStatements } from '../../../../../apps/narys/src/feature/semantic-model/domain/sir-rdf-statements';
import { SirSnapshotSchema } from '../../../../../apps/narys/src/feature/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { JenaSirOntology } from '../../../../../apps/narys/src/feature/semantic-model/infrastructure/ontology/jena-sir-ontology';
import type {
  Snapshot,
  SirRecord,
  Association,
  RecordKind,
  RecordId,
  IdentityKey,
  FactProvenance,
  Record_ControlFlowTransition,
} from '../../../../sir/executable/generated/model';

const sourceRoot = fileURLToPath(new URL('../taskboard/', import.meta.url));
const ontologyRoot = fileURLToPath(new URL('../../../../ontology/', import.meta.url));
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

const records = new Map<string, SirRecord>(seed.records.map((record) => [record.id, record]));
const relations: Association[] = [...seed.associations];
const fixtureRun = {
  id: 'taskboard-authored',
  producer: 'TaskBoard source-backed fixture',
  producerVersion: '1',
  inputSha256: revision,
  startedAt: '2026-12-05T00:00:00Z',
};
type Kind<K extends RecordKind> = Extract<SirRecord, { kind: K }>;
type Contents<K extends RecordKind> = Omit<Kind<K>, 'kind' | 'id' | 'identity' | 'evidenceIds'>;

function span(path: string, needle: string, length = needle.length) {
  const bytes = source.get(path);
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
  const identity = CanonicalIdentity.spanKey(origin, {
    path,
    startByte,
    endByteExclusive,
    granularity,
  });
  const id = CanonicalIdentity.recordId<'SourceSpan'>(origin, identity);
  const lines = text.slice(0, start).split('\n');
  const endLines = text.slice(0, end).split('\n');
  records.set(id, {
    kind: 'SourceSpan',
    id,
    identity,
    evidenceIds: [],
    revisionId: seed.sourceRevisionId,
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

function record<K extends RecordKind>(
  kind: K,
  policy: IdentityKey['policy'],
  key: readonly string[],
  evidenceIds: readonly RecordId<'SourceSpan'>[],
  fields: Contents<K>,
) {
  const identity = { policy, key: CanonicalIdentity.tuple(key) };
  const id = CanonicalIdentity.recordId<K>(origin, identity);
  // The generated wire schema checks this generic construction against the registered discriminators.
  records.set(id, { ...fields, kind, id, identity, evidenceIds } as unknown as Kind<K>);
  return id;
}
function link<K extends Association['kind']>(
  kind: K,
  sourceId: Extract<Association, { kind: K }>['sourceId'],
  targetId: Extract<Association, { kind: K }>['targetId'],
) {
  const id = CanonicalIdentity.associationId(kind, sourceId, targetId);
  relations.push({ kind, id, sourceId, targetId } as Extract<Association, { kind: K }>);
}
function get<K extends RecordKind>(id: RecordId<K>, kind: K): Kind<K> {
  const item = records.get(id);
  assert(item?.kind === kind, `Missing ${kind}: ${id}`);
  return item as Kind<K>;
}
function all<K extends RecordKind>(kind: K) {
  return [...records.values()].filter((item): item is Kind<K> => item.kind === kind);
}
function excerpt(record: SirRecord) {
  const id = record.evidenceIds[0];
  if (!id) return '';
  const evidence = get(id, 'SourceSpan');
  return (
    source
      .get(evidence.path)
      ?.subarray(evidence.startByte, evidence.endByteExclusive)
      .toString('utf8') ?? ''
  );
}
function named<K extends RecordKind>(kind: K, name: string) {
  const found = all(kind).find(
    (rec) => rec.descriptiveName === name || ('callableName' in rec && rec.callableName === name),
  );
  assert(found, `Missing ${kind} ${name}`);
  return found;
}

const route = 'src/app/api/projects/[projectId]/tasks/route.ts';
const taskFile = 'src/tasks.ts';
const page = 'src/app/projects/[projectId]/page.tsx';
const client = 'src/TaskBoard.tsx';
const databaseFile = 'src/database.ts';
const specifier = '/api/projects/{projectId}/tasks';
const authorization = 'src/auth.ts';
const pageEvidence = span(page, '<TaskBoard projectId={projectId} />');
const handlerEvidence = named('Callable', 'PATCH').evidenceIds[0];
const databaseEvidence = span(databaseFile, "new DatabaseSync(':memory:')");
const authEvidence = named('Callable', 'resolveSession').evidenceIds[0];

const root = record(
  'System',
  'logical-boundary',
  ['taskboard', pageEvidence, handlerEvidence],
  [pageEvidence, handlerEvidence, databaseEvidence],
  { descriptiveName: 'TaskBoard' },
);
const host = record(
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
link('StructuralPart', root, host);
const frontend = record('Application', 'logical-boundary', ['browser', host], [pageEvidence], {
  descriptiveName: 'Frontend',
  facets: [{ kind: 'frontend.WebFrontend', evidenceIds: [pageEvidence] }],
});
const backend = record('Component', 'logical-boundary', ['requests', host], [handlerEvidence], {
  descriptiveName: 'Backend',
});
const auth = record('Component', 'logical-boundary', ['access', host], [authEvidence], {
  descriptiveName: 'Authentication',
});
const data = record('DataResource', 'logical-boundary', ['sqlite', host], [databaseEvidence], {
  descriptiveName: 'Database',
});
for (const part of [frontend, backend, auth, data]) link('StructuralPart', host, part);
link('DependsOn', frontend, backend);
link('DependsOn', backend, auth);
link('DependsOn', backend, data);
link('DependsOn', auth, data);

function operation(parent: typeof backend, title: string, name: string, method?: string) {
  const callable = named('Callable', name);
  const id = record('Operation', 'logical-boundary', [parent, callable.id], callable.evidenceIds, {
    descriptiveName: title,
    ...(method
      ? {
          writtenExpression: `${method} ${specifier}`,
          facets: [{ kind: 'backend.HttpOperation', evidenceIds: callable.evidenceIds }],
          extensions: {
            'backend.httpMethod': [method],
            'backend.mountedPathTemplate': [specifier],
          },
        }
      : {}),
  });
  link('ExposesOperation', parent, id);
  link('ImplementedBy', id, callable.id);
  return id;
}
const apis = [
  operation(backend, 'Retrieve project tasks', 'GET', 'GET'),
  operation(backend, 'Create task', 'POST', 'POST'),
  operation(backend, 'Apply task operations', 'PATCH', 'PATCH'),
];
const mount = record(
  'backend.MountContext',
  'contextual-finding',
  [host, route, 'root mount'],
  [handlerEvidence],
  { extensions: { 'backend.mountPrefix': [''] } },
);
for (const [index, method] of ['GET', 'POST', 'PATCH'].entries()) {
  const handler = named('Callable', method);
  const declaration = record(
    'backend.RouteDeclaration',
    'source-declaration',
    [route, handler.id],
    handler.evidenceIds,
    {
      extensions: { 'backend.declaresHttpMethod': [method], 'backend.routeFragment': [specifier] },
    },
  );
  const registration = record(
    'backend.RouteRegistration',
    'contextual-finding',
    [host, declaration, mount],
    handler.evidenceIds,
    { extensions: { 'backend.mountContext': [mount] } },
  );
  link('backend.HasRouteRegistration', host, registration);
  link('backend.RegistersRoute', registration, declaration);
  link('backend.ExposesHttpOperation', registration, apis[index]);
}
operation(auth, 'Resolve session', 'resolveSession');
operation(auth, 'Check project access', 'mayEdit');
const browserCallables = ['listTasks', 'createTask', 'submitOperations'].map((name) => {
  const match = all('Callable').find(
    (callable) =>
      callable.callableName === name && get(callable.evidenceIds[0], 'SourceSpan').path === client,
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
  const id = record(
    'Operation',
    'logical-boundary',
    [frontend, callable.id],
    callable.evidenceIds,
    { descriptiveName: title },
  );
  link('ExposesOperation', frontend, id);
  link('ImplementedBy', id, callable.id);
}
const controls = record(
  'frontend.UserInterfaceElement',
  'source-occurrence',
  [client, pageEvidence],
  [pageEvidence],
  { descriptiveName: 'Project task controls' },
);
link('frontend.HasInterfaceElement', frontend, controls);
for (const [index, method] of ['GET', 'POST', 'PATCH'].entries()) {
  const callable = browserCallables[index];
  const call = all('CallSite').find(
    (item) => item.callerId === callable.id && excerpt(item).startsWith('fetch('),
  );
  assert(call);
  const eventEvidence = [
    span(client, 'void listTasks(projectId).then'),
    span(client, 'await createTask(projectId, title)'),
    span(client, 'const summary = await submitOperations(projectId'),
  ][index];
  const action = record(
    'frontend.UserAction',
    'source-occurrence',
    [controls, method],
    [eventEvidence],
    { descriptiveName: ['Load tasks', 'Submit a new task', 'Submit status changes'][index] },
  );
  link('frontend.OffersUserAction', controls, action);
  const path = record(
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
  const written = record(
    'frontend.WrittenRequestDestination',
    'source-occurrence',
    [call.id, 'fetch destination'],
    call.evidenceIds,
    {
      extensions: {
        'frontend.writtenDestinationExpression': [
          excerpt(call).split(',')[0].slice('fetch('.length),
        ],
      },
    },
  );
  const writtenAddress = excerpt(call).split(',')[0].slice('fetch('.length);
  assert.equal(writtenAddress, `\`/api/projects/\${encodeURIComponent(projectId)}/tasks\``);
  const destination = record(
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
  const outbound = record(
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
  link('frontend.HasBrowserBehaviorPath', action, path);
  link('frontend.CanInitiateOutboundRequest', path, outbound);
  const op = get(apis[index], 'Operation');
  record(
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
const patch = named('Callable', 'PATCH');
const accessGuard = all('Decision').find(
  (item) => item.ownerId === patch.id && excerpt(item).startsWith('if (!access.mayEdit'),
);
assert(accessGuard?.guardId);
const lookupEvidence = span(
  authorization,
  'SELECT can_edit FROM project_members WHERE project_id = ? AND user_id = ?',
);
const gate = record(
  'auth.AuthorizationGate',
  'source-occurrence',
  [patch.id, accessGuard.id],
  [...accessGuard.evidenceIds, lookupEvidence],
  { descriptiveName: 'Check project edit access' },
);
const condition = record(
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
const protectedPatch = record(
  'auth.ProtectedOperation',
  'contextual-finding',
  [apis[2], gate],
  patch.evidenceIds,
  { descriptiveName: 'Apply task operations' },
);
link('auth.EvaluatesCondition', gate, condition);
link('auth.HasAuthorizationGuard', condition, accessGuard.guardId);
link('auth.HasGateBehavior', gate, accessGuard.id);
link('auth.GuardsOperation', gate, protectedPatch);
const sessionEvidence = span(
  authorization,
  'SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?',
);
const identityCheck = record(
  'auth.RequestIdentityBinding',
  'source-occurrence',
  [patch.id, sessionEvidence],
  [authEvidence, sessionEvidence],
  {
    descriptiveName: 'Request user from an unexpired cookie session',
    extensions: { 'auth.bindingSite': [authEvidence], 'auth.bindingResolution': ['unresolved'] },
  },
);
link('auth.EvaluatesRequestIdentity', gate, identityCheck);

const sourceModule = (path: string) => {
  const module = all('SourceModule').find(
    (item) => get(item.evidenceIds[0], 'SourceSpan').path === path,
  );
  assert(module, path);
  return module.id;
};
const importEvidence = span(route, "import { ProjectAccess } from '../../../../../auth';");
const imported = record(
  'WrittenModuleReference',
  'source-occurrence',
  [sourceModule(route), importEvidence],
  [importEvidence],
  {
    moduleId: sourceModule(route),
    moduleSpecifier: '../../../../../auth',
    writtenLocalName: 'ProjectAccess',
    referencedExportName: 'ProjectAccess',
    moduleReferenceKind: 'import',
    moduleReferenceUsage: 'value',
  },
);
record(
  'ModuleReferenceResolution',
  'contextual-finding',
  [imported, sourceModule(authorization)],
  [importEvidence, authEvidence],
  {
    referenceId: imported,
    locatedModuleId: sourceModule(authorization),
    outcome: 'resolved',
  },
);

for (const table of ['users', 'sessions', 'projects', 'project_members', 'tasks']) {
  const evidence = span(databaseFile, `CREATE TABLE ${table} (`);
  const id = record('sql_database.Table', 'logical-boundary', [data, table], [evidence], {
    descriptiveName: table,
    extensions: { 'sql_database.declaredName': [table] },
  });
  link('StructuralPart', data, id);
}

const tasksTable = named('sql_database.Table', 'tasks');
for (const [action, sql] of [
  [
    'read',
    'SELECT id, title, completed FROM tasks WHERE project_id = ? ORDER BY id',
    'findByProjectId',
  ],
  ['insert', 'INSERT INTO tasks (id, project_id, title) VALUES (?, ?, ?)', 'create'],
  ['update', 'UPDATE tasks SET completed = ? WHERE id = ? AND project_id = ?', 'saveAll'],
] as const) {
  const evidence = span(databaseFile, sql);
  const def = record(
    'sql_database.SqlStatementDefinition',
    'source-declaration',
    [sourceModule(databaseFile), evidence],
    [evidence],
    { descriptiveName: sql, writtenExpression: sql },
  );
  const target = record(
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
  const effect = record(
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
  link('sql_database.SpecifiesStatementEffect', def, effect);
}

type Flow = Record_ControlFlowTransition;
type Endpoint = Flow['sourceId'];
function flow(name: string) {
  const callable = named('Callable', name);
  const ownerId = callable.id;
  const root = all('Sequence').find(
    (item) => item.ownerId === ownerId && item.placement.kind === 'root',
  );
  assert(root, name);
  records.set(root.id, {
    ...root,
    descriptiveName: name === 'PATCH' ? 'PATCH request body' : 'Task-operation service body',
  });

  function node<K extends RecordKind>(kind: K, starts: string, title?: string, at = 0) {
    const item = all(kind)
      .filter(
        (rec) => 'ownerId' in rec && rec.ownerId === ownerId && excerpt(rec).startsWith(starts),
      )
      .sort(
        (a, b) =>
          get(a.evidenceIds[0], 'SourceSpan').startByte -
          get(b.evidenceIds[0], 'SourceSpan').startByte,
      )[at];
    assert(item, `${name} · ${kind} · ${starts}`);
    if (title) records.set(item.id, { ...item, descriptiveName: title });
    return item;
  }
  function point(
    region: Kind<'Sequence' | 'Decision' | 'CollectionIteration' | 'MultiWaySelection'>,
    pointKind: Kind<'ControlPoint'>['pointKind'],
    label: string,
    evidenceIds = region.evidenceIds,
  ) {
    return record(
      'ControlPoint',
      'synthetic-control',
      [ownerId, region.id, pointKind, label],
      evidenceIds,
      { ownerId, regionId: region.id, pointKind, descriptiveName: label },
    );
  }
  function add(
    from: Endpoint,
    to: Endpoint,
    transitionKind: Flow['transitionKind'] = 'normal',
    qualifier: Pick<Flow, 'guardId' | 'caseExpression'> = {},
  ) {
    const evidence = [
      ...(records.get(from)?.evidenceIds ?? []),
      ...(records.get(to)?.evidenceIds ?? []),
    ];
    record(
      'ControlFlowTransition',
      'synthetic-control',
      [ownerId, from, to, transitionKind, qualifier.guardId ?? '', qualifier.caseExpression ?? ''],
      [...new Set(evidence)],
      { ownerId, sourceId: from, targetId: to, transitionKind, ...qualifier },
    );
  }
  function decision(starts: string, title: string) {
    const region = node('Decision', starts, title);
    assert(region.guardId);
    return { region, test: point(region, 'test', title), guardId: region.guardId };
  }
  function when(from: Endpoint, to: Endpoint, truth: boolean, guardId: Flow['guardId']) {
    assert(guardId);
    add(from, to, truth ? 'true' : 'false', { guardId });
  }
  function line(...ids: Endpoint[]) {
    for (let i = 1; i < ids.length; i++) add(ids[i - 1], ids[i]);
  }
  function guard(path: string, expression: string, anchor = expression) {
    const evidence = span(path, anchor, expression.length);
    return record('GuardCondition', 'contextual-finding', [ownerId, evidence], [evidence], {
      checkedInputIds: [],
      guardExpression: expression,
    });
  }
  return {
    root,
    ownerId,
    node,
    point,
    add,
    decision,
    when,
    line,
    guard,
    entry: point(root, 'entry', 'Callable entry'),
    exit: point(root, 'exit', 'Return exit'),
  };
}
{
  const { entry, exit, node, decision, line, when, add } = flow('PATCH');
  const session = node('CallSite', 'access.resolveSession', 'Resolve session');
  node('Assignment', 'user = access.resolveSession', 'Resolve request identity');
  const request = node('Assignment', 'command =', 'Validate task operations');
  const project = node('Assignment', '{ projectId } = await params', 'Read project identity');
  const apply = node('CallSite', 'apply.execute', 'Apply task operations service');
  node('Assignment', 'result = await apply.execute', 'Request task operations');
  const completion = node('Await', 'await apply.execute', 'Await application service');

  const complete = node('Return', 'return Response.json(result)', 'Return processing result');
  const checks = [
    [
      decision('if (!user)', 'Session missing?'),
      request.id,
      node('Return', 'return new Response(null, { status: 401', 'Return unauthorized').id,
    ],
    [
      decision('if (!command)', 'Task operations invalid?'),
      project.id,
      node('Return', 'return new Response(null, { status: 400', 'Return validation error').id,
    ],
    [
      decision('if (!access.mayEdit', 'Project access denied?'),
      apply.id,
      node('Return', 'return new Response(null, { status: 403', 'Return forbidden').id,
    ],
  ] as const;
  const accessCheck = node('CallSite', 'access.mayEdit', 'Check project access');
  line(entry, session.id, checks[0][0].test);
  line(request.id, checks[1][0].test);
  line(project.id, accessCheck.id, checks[2][0].test);
  for (const [check, proceed, reject] of checks) {
    when(check.test, reject, true, check.guardId);
    when(check.test, proceed, false, check.guardId);
    add(reject, exit, 'return');
  }
  line(apply.id, completion.id, complete.id);
  add(complete.id, exit, 'return');
}
{
  const { entry, exit, node, decision, line, when, add, guard, point } = flow('execute');
  const tasks = node('Assignment', 'tasks =', 'Load project tasks');
  const changed = node('Assignment', 'changedTasks =', 'Track changed tasks');
  const processed = node('Assignment', 'processed =', 'Initialize processed count');
  const skipped = node('Assignment', 'skipped =', 'Initialize skipped count');
  const loop = node('CollectionIteration', 'for (const operation', 'Process requested operations');
  const iterationBody = all('Sequence').find(
    (item) => item.placement.kind === 'child' && item.placement.parentId === loop.id,
  );
  assert(iterationBody);
  records.set(iterationBody.id, { ...iterationBody, descriptiveName: 'Per-operation body' });

  const iteration = point(loop, 'entry', 'Next requested operation');
  const lookup = node('Assignment', 'task:', 'Find referenced task');
  const invalid = decision('if (!task', 'Missing task or invalid operation?');
  const skip = all('BranchRegion').find(
    (item) => item.placement.kind === 'child' && item.placement.parentId === invalid.region.id,
  );
  assert(skip);
  records.set(skip.id, { ...skip, descriptiveName: 'Skip invalid operation' });

  const applicable = node('CallSite', 'task.canApply', 'Check allowed status transition');
  const taskExists = guard(taskFile, '!task', '!task ||');
  const cannotApply = guard(taskFile, '!task.canApply(operation.type)');
  const check = point(
    invalid.region,
    'test',
    'Task missing?',
    get(taskExists, 'GuardCondition').evidenceIds,
  );
  const skippedStep = node('Assignment', 'skipped++', 'Increment skipped count');
  const continueStep = node('Continue', 'continue', 'Continue with next operation');
  const select = node('MultiWaySelection', 'switch (operation.type)', 'Select operation type');
  for (const branch of all('BranchRegion')) {
    if (
      branch.placement.kind === 'child' &&
      branch.placement.parentId === select.id &&
      branch.caseExpression
    )
      records.set(branch.id, {
        ...branch,
        descriptiveName: `${branch.caseExpression.replaceAll("'", '')} case`,
      });
  }

  const dispatch = point(select, 'dispatch', 'Requested operation');
  const complete = node('CallSite', 'task.complete', 'Complete task');
  const reopen = node('CallSite', 'task.reopen', 'Reopen task');
  const breakComplete = node('Break', 'break', 'Exit complete case', 0);
  const breakReopen = node('Break', 'break', 'Exit reopen case', 1);
  const join = point(select, 'join', 'Operation cases rejoin');
  const register = node('CallSite', 'changedTasks.set', 'Register changed task');
  const increment = node('Assignment', 'processed++', 'Increment processed count');
  const persist = decision('if (processed > 0', 'Changes to persist?');
  const persistenceBranch = all('BranchRegion').find(
    (item) => item.placement.kind === 'child' && item.placement.parentId === persist.region.id,
  );
  assert(persistenceBranch);
  records.set(persistenceBranch.id, {
    ...persistenceBranch,
    descriptiveName: 'Persist changed tasks',
  });

  const processedGuard = guard(taskFile, 'processed > 0', 'processed > 0 &&');
  const liveGuard = guard(taskFile, '!command.dryRun');
  const dryRun = point(
    persist.region,
    'test',
    'Is this a live run?',
    get(liveGuard, 'GuardCondition').evidenceIds,
  );
  const saving = node('Await', 'await this.repository.saveAll', 'Await persistence');
  node('CallSite', 'this.repository.saveAll', 'Save changed tasks');
  const returning = node('Return', 'return { processed', 'Return processing result');

  line(entry, tasks.id, changed.id, processed.id, skipped.id, iteration);
  add(iteration, lookup.id, 'iteration-next');
  add(iteration, persist.test, 'iteration-exhausted');
  line(lookup.id, check);
  when(check, skippedStep.id, true, taskExists);
  when(check, applicable.id, false, taskExists);
  line(applicable.id, invalid.test);
  when(invalid.test, skippedStep.id, true, cannotApply);
  when(invalid.test, dispatch, false, cannotApply);
  line(skippedStep.id, continueStep.id);
  add(continueStep.id, iteration, 'continue');
  add(dispatch, complete.id, 'case', { caseExpression: "'COMPLETE'" });
  add(dispatch, reopen.id, 'case', { caseExpression: "'REOPEN'" });
  line(complete.id, breakComplete.id);
  line(reopen.id, breakReopen.id);
  add(breakComplete.id, join, 'break');
  add(breakReopen.id, join, 'break');
  line(join, register.id, increment.id, iteration);
  when(persist.test, dryRun, true, processedGuard);
  when(persist.test, returning.id, false, processedGuard);
  when(dryRun, saving.id, true, liveGuard);
  when(dryRun, returning.id, false, liveGuard);
  line(saving.id, returning.id);
  add(returning.id, exit, 'return');
}

const service = named('Callable', 'execute');
const serviceRoot = all('Sequence').find(
  (item) => item.ownerId === service.id && item.placement.kind === 'root',
);
assert(serviceRoot);
const iteration = all('CollectionIteration').find((item) => item.ownerId === service.id);
assert(iteration);
record(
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
record(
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
const requestInput = record(
  'OperationInput',
  'contextual-finding',
  [apis[2], 'operations payload'],
  named('Callable', 'parseOperations').evidenceIds,
  {
    inputName: 'Operations and dry-run flag',
  },
);
link('OperationHasInput', apis[2], requestInput);
for (const status of [401, 400, 403]) {
  const match = all('Return').find(
    (item) => item.ownerId === patch.id && excerpt(item).includes(`status: ${status}`),
  );
  assert(match);
  const outcome = record(
    'DeclaredOutcome',
    'contextual-finding',
    [apis[2], String(status)],
    match.evidenceIds,
    {
      descriptiveName: `HTTP ${status}`,
    },
  );
  link('OperationHasOutcome', apis[2], outcome);
}

for (const gap of all('AnalysisGap')) {
  if (gap.subjectId === patch.id || gap.subjectId === service.id)
    records.set(gap.id, {
      ...gap,
      reason:
        'The fixture covers the shown explicit transfers. Implicit exceptions and rejected promises have not been established.',
    });
}

const { snapshotId: _seedId, ...body } = seed;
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
  records: [...records.values()],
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
const supports = (evidenceIds: readonly RecordId<'SourceSpan'>[]) => [
  { runId: fixtureRun.id, basis: 'fixture' as const, evidenceIds: [...new Set(evidenceIds)] },
];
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
      const subject = records.get(statement.subject);
      assert(subject, statement.subject);
      return [
        {
          subjectId: subject.id,
          predicateIri: statement.predicate,
          object: statement.object,
          supports: supports(subject.evidenceIds),
        } as FactProvenance,
      ];
    }),
    associations: relations.map(
      (item) =>
        relationshipSupport.get(item.id) ?? {
          associationId: item.id,
          supports: supports([
            ...(records.get(item.sourceId)?.evidenceIds ?? []),
            ...(records.get(item.targetId)?.evidenceIds ?? []),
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
const asset = (path: string) => ({
  path,
  sha256: CanonicalIdentity.sha256(readFileSync(join(ontologyRoot, path))),
});
const modules = Object.fromEntries(
  snapshot.ontology.modules.map((name) => [
    name,
    {
      graph: asset(`${name}/ontology.ttl`),
      shapes: asset(`${name}/shapes.ttl`),
      integrity: readdirSync(join(ontologyRoot, name, 'queries'))
        .filter((file) => {
          if (!file.endsWith('violations.rq')) return false;
          // A conformance query over a negative test report is not an instance integrity query.
          const query = readFileSync(join(ontologyRoot, name, 'queries', file), 'utf8').replace(
            /^\s*#.*$/gmu,
            '',
          );
          return /\bSELECT\b/iu.test(query) && !query.includes('sh:ValidationReport');
        })
        .map((file) => asset(`${name}/queries/${file}`)),
    },
  ]),
);
await new JenaSirOntology(jena, ontologyRoot, modules).verify(
  snapshot.ontology,
  SirRdfStatements.assertedBy(snapshot),
);
const artifact = JSON.stringify(snapshot);
const destination = new URL('../src/taskboard/taskboard.sir.json', import.meta.url);
if (process.argv.includes('--check')) assert.equal(readFileSync(destination, 'utf8'), artifact);
else writeFileSync(destination, artifact);
console.log(
  JSON.stringify(
    {
      snapshotId: snapshot.snapshotId,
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
