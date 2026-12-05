import type { NextResponse } from 'next/server';
import { SirReadEndpoint } from '@/feature/semantic-model/api/sir-read-endpoint';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Returns the default projection of an authorized workspace's active or selected snapshot. */
export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly workspaceId: string }> },
): Promise<NextResponse> {
  const { workspaceId } = await context.params;
  return SirReadEndpoint.initial(request, workspaceId);
}

/** Returns the typed projection of an admitted snapshot owned by this workspace. */
export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly workspaceId: string }> },
): Promise<NextResponse> {
  const { workspaceId } = await context.params;
  return SirReadEndpoint.project(request, workspaceId);
}
