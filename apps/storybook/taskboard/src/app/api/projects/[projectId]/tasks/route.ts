import { ProjectAccess } from '../../../../../auth';
import { database, SqliteTaskRepository } from '../../../../../database';
import { ApplyTaskOperationsService, TaskQueries, type TaskOperation } from '../../../../../tasks';

const access = new ProjectAccess(database);
const repository = new SqliteTaskRepository(database);
const tasks = new TaskQueries(repository);
const apply = new ApplyTaskOperationsService(repository);
type RouteContext = { readonly params: Promise<{ readonly projectId: string }> };

function isOperation(value: unknown): value is TaskOperation {
  return (
    typeof value === 'object' &&
    value !== null &&
    'taskId' in value &&
    typeof value.taskId === 'string' &&
    'type' in value &&
    (value.type === 'COMPLETE' || value.type === 'REOPEN')
  );
}

function parseOperations(payload: unknown) {
  if (
    typeof payload !== 'object' ||
    payload === null ||
    !('operations' in payload) ||
    !Array.isArray(payload.operations) ||
    !payload.operations.every(isOperation) ||
    !('dryRun' in payload) ||
    typeof payload.dryRun !== 'boolean'
  )
    return undefined;
  return { operations: payload.operations, dryRun: payload.dryRun };
}

export async function GET(request: Request, { params }: RouteContext) {
  const { projectId } = await params;
  const user = access.resolveSession(request);
  if (!user) return new Response(null, { status: 401 });
  if (!access.mayEdit(user, projectId)) return new Response(null, { status: 403 });
  return Response.json(await tasks.list(projectId));
}

export async function POST(request: Request, { params }: RouteContext) {
  const { projectId } = await params;
  const user = access.resolveSession(request);
  if (!user) return new Response(null, { status: 401 });
  if (!access.mayEdit(user, projectId)) return new Response(null, { status: 403 });
  const input: unknown = await request.json().catch(() => undefined);
  if (
    typeof input !== 'object' ||
    input === null ||
    !('title' in input) ||
    typeof input.title !== 'string' ||
    !input.title.trim()
  )
    return new Response(null, { status: 400 });
  return Response.json(await tasks.create(projectId, input.title.trim()), { status: 201 });
}

export async function PATCH(request: Request, { params }: RouteContext) {
  const user = access.resolveSession(request);
  if (!user) return new Response(null, { status: 401 });

  const command = parseOperations(await request.json().catch(() => undefined));
  if (!command) return new Response(null, { status: 400 });

  const { projectId } = await params;
  if (!access.mayEdit(user, projectId)) return new Response(null, { status: 403 });

  const result = await apply.execute({ projectId, ...command });
  return Response.json(result);
}
