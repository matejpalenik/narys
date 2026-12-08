import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createWorkspaceRequestServices } from '@/feature/architecture/infrastructure/runtime/workspace-runtime';
import { BoundedBody } from '@narys/shared/architecture/infrastructure/adapters/http/bounded-body';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const input = z.strictObject({ published: z.boolean(), generation: z.int().positive() });

function response(data: object, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

async function maintainer(
  request: Request,
  context: { readonly params: Promise<{ readonly workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  const services = await createWorkspaceRequestServices(request.headers);
  if (
    services.workspaceId !== workspaceId ||
    services.repositoryId === undefined ||
    !services.targetSaved ||
    services.session === undefined
  )
    return undefined;
  const access = await services.access.authorize({
    workspaceId,
    repositoryId: services.repositoryId,
    sessionId: services.session.sessionId,
    permission: 'configure',
    signal: request.signal,
  });
  return access.kind === 'allow' && access.grant.role === 'maintainer'
    ? { services, grant: access.grant }
    : undefined;
}

/** Returns the current publication setting and its generation to a maintainer. */
export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly workspaceId: string }> },
) {
  const operator = await maintainer(request, context);
  const state = await operator?.services.publicationSettings.load(operator.grant.workspaceId);
  return state === undefined
    ? response({ error: 'unavailable' }, 404)
    : response({ published: state.published, generation: state.generation });
}

/** Opts in only after checking current public GitHub visibility and maintainer authorization. */
export async function PATCH(
  request: Request,
  context: { readonly params: Promise<{ readonly workspaceId: string }> },
) {
  const operator = await maintainer(request, context);
  if (operator === undefined) return response({ error: 'unavailable' }, 404);
  const { services, grant } = operator;
  if (request.headers.get('origin') !== new URL(services.environment.BETTER_AUTH_URL).origin)
    return response({ error: 'unavailable' }, 403);
  let raw: unknown;
  try {
    const body = await BoundedBody.read(request.body, 4096, request.signal);
    raw = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return response({ error: 'invalid-request' }, 400);
  }
  const change = input.safeParse(raw);
  if (!change.success) return response({ error: 'invalid-request' }, 400);
  if (change.data.published) {
    if (!services.canonicalReads.scopedStructureEnabled)
      return response({ error: 'unavailable' }, 409);
    const visibility = await services.publication.refreshVisibility(
      grant.repositoryId,
      request.signal,
    );
    if (visibility !== 'public')
      return response({ error: 'unavailable' }, visibility === 'unavailable' ? 503 : 409);
  }
  const changed = await services.publicationSettings.set(
    grant,
    change.data.published,
    change.data.generation,
  );
  return changed
    ? response({ published: change.data.published })
    : response({ error: 'unavailable' }, 409);
}
