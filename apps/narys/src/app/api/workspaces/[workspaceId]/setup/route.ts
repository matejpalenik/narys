import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createWorkspaceRequestServices } from '@/feature/architecture/infrastructure/runtime/workspace-runtime';
import { RepositorySetupSelectionSchema } from '@narys/workspace/architecture/repository-selection-contract';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const setupBodySchema = z.object({ path: z.string().min(1).max(240) }).strict();
const branchSetupSchema = z.object({ branch: z.string().min(1).max(255) }).strict();
const maximumBodyBytes = 4_096;

/** Queues one private workspace setup after same-origin and maintainer authorization. */
export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly workspaceId: string }> },
) {
  const services = await createWorkspaceRequestServices(request.headers);
  if (!hasTrustedOrigin(request, services.environment.BETTER_AUTH_URL)) {
    return privateJson({ kind: 'denied' }, 403);
  }
  const { workspaceId } = await context.params;
  if (
    workspaceId !== services.workspaceId ||
    !hasJsonContentType(request.headers.get('content-type'))
  )
    return privateJson({ kind: 'denied' }, 404);

  const length = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(length) && length > maximumBodyBytes)
    return privateJson({ kind: 'invalid-path' }, 413);
  const bytes = await readBoundedBody(request);
  if (bytes === undefined) return privateJson({ kind: 'invalid-path' }, 413);
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return privateJson({ kind: 'invalid-path' }, 400);
  }
  const sessionId = services.session?.sessionId ?? null;
  if (services.usesRepositoryPicker) {
    const selection = RepositorySetupSelectionSchema.safeParse(raw);
    if (!selection.success) return privateJson({ kind: 'invalid-branch' }, 400);
    const result = await services.commands.configure({
      sessionId,
      workspaceId,
      ...selection.data,
      selected: true,
      signal: request.signal,
    });
    return privateJson(result);
  }

  if (services.repositoryId === undefined) return privateJson({ kind: 'denied' }, 404);
  const branch = services.branch;
  const body = (branch === undefined ? setupBodySchema : branchSetupSchema).safeParse(raw);
  if (!body.success)
    return privateJson({ kind: branch === undefined ? 'invalid-path' : 'invalid-branch' }, 400);

  const result = await services.commands.configure({
    sessionId,
    workspaceId,
    repositoryId: services.repositoryId,
    ...body.data,
    signal: request.signal,
  });
  return privateJson(result);
}

function hasTrustedOrigin(request: Request, configuredUrl: string): boolean {
  const origin = request.headers.get('origin');
  if (origin === null) return false;
  try {
    return new URL(origin).origin === new URL(configuredUrl).origin;
  } catch {
    return false;
  }
}

function hasJsonContentType(contentType: string | null): boolean {
  return contentType?.split(';', 1)[0]?.trim().toLowerCase() === 'application/json';
}

async function readBoundedBody(request: Request): Promise<Uint8Array | undefined> {
  const reader = request.body?.getReader();
  if (reader === undefined) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const result = await reader.read();
    if (result.done) break;
    totalBytes += result.value.byteLength;
    if (totalBytes > maximumBodyBytes) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(result.value);
  }
  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function privateJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}
