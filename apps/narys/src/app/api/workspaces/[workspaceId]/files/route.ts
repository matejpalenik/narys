import type { NextResponse } from 'next/server';
import { SirReadEndpoint } from '@/feature/semantic-model/api/sir-read-endpoint';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Returns the authorized Files page at the workspace's pinned repository revision. */
export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly workspaceId: string }> },
): Promise<NextResponse> {
  const { workspaceId } = await context.params;
  return SirReadEndpoint.files(request, workspaceId);
}
