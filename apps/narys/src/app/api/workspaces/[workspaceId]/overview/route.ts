import type { NextResponse } from 'next/server';
import { workspaceReadEndpoint } from '../read-endpoint';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Opens a signed-in workspace overview or continues a page on its pinned revision. */
export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly workspaceId: string }> },
): Promise<NextResponse> {
  const { workspaceId } = await context.params;
  return workspaceReadEndpoint.overview(request, workspaceId);
}
