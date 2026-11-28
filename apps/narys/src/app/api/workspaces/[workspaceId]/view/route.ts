import { NextResponse } from 'next/server';
import { WorkspaceQuerySchema } from '@/feature/architecture/view-contract';
import { createWorkspaceRequestServices } from '@/feature/architecture/infrastructure/runtime/workspace-runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Returns a no-store private workspace summary or one exact revision-bound observation. */
export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  const services = await createWorkspaceRequestServices(request.headers);
  if (workspaceId !== services.workspaceId) return privateJson({ error: 'unavailable' }, 404);
  const params = new URL(request.url).searchParams;
  let input: unknown;
  if (params.get('kind') === 'summary') {
    input = { kind: 'summary' };
  } else if (params.get('kind') === 'observation') {
    input = {
      kind: 'observation',
      context: { kind: 'map', commit: params.get('commit') },
      scopeId: params.get('scopeId'),
      target: { kind: 'change', id: params.get('claimId') },
    };
  }
  const query = WorkspaceQuerySchema.safeParse(input);
  if (!query.success) return privateJson({ error: 'invalid-query' }, 400);

  const result = await services.queries.read({
    sessionId: services.session?.sessionId ?? null,
    workspaceId,
    ...(services.repositoryId === undefined ? {} : { repositoryId: services.repositoryId }),
    signal: request.signal,
    query: query.data,
  });
  if (result.kind === 'denied') return privateJson({ error: 'unavailable' }, 404);
  return privateJson(result);
}

function privateJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}
