import type { NextResponse } from 'next/server';
import { SirReadEndpoint } from '@/feature/semantic-model/api/sir-read-endpoint';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Returns only the information and source admitted for a server-issued scene selection. */
export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly workspaceId: string }> },
): Promise<NextResponse> {
  const { workspaceId } = await context.params;
  return SirReadEndpoint.inspect(request, workspaceId);
}
