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
  const kind = params.get('kind');
  const comparisonId = params.get('comparisonId');
  const side = params.get('side');
  const commit = params.get('commit');
  const scopeId = params.get('scopeId');
  let input: unknown;
  if (kind === 'summary') {
    input = { kind: 'summary' };
  } else if (kind === 'files') {
    input = {
      kind,
      commit,
      parent: params.get('parent') ?? undefined,
      cursor: params.get('cursor') ?? undefined,
      search: params.get('search') ?? undefined,
    };
  } else if (kind === 'components') {
    input = {
      kind,
      publicationId: params.get('publicationId'),
      scopeId,
      commit,
      cursor: params.get('cursor') ?? undefined,
    };
  } else if (kind === 'coverage-paths') {
    input = {
      kind,
      commit,
      groupId: params.get('groupId'),
      cursor: params.get('cursor') ?? undefined,
    };
  } else if (kind === 'component-search') {
    input = {
      kind,
      commit,
      publicationId: params.get('publicationId'),
      search: params.get('search'),
      cursor: params.get('cursor') ?? undefined,
    };
  } else if (kind === 'canvas') {
    input = { kind, context: { comparisonId, side, commit: commit ?? undefined }, scopeId };
  } else if (kind === 'observation') {
    input = {
      kind,
      context:
        comparisonId === null && side === null
          ? { kind: 'map', commit, publicationId: params.get('publicationId') ?? undefined }
          : { kind: 'comparison', comparisonId, side, commit },
      scopeId,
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
