import { headers } from 'next/headers';
import { appAuth } from '@/feature/architecture/infrastructure/runtime/app-auth';
import { createWorkspaceRequestServices } from '@/feature/architecture/infrastructure/runtime/workspace-runtime';
import { SessionShell } from './session-shell';
import type { WorkspaceEntry } from './workspace';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

class WorkspaceHome {
  private constructor() {}
  public static async open(requestHeaders: Headers): Promise<WorkspaceEntry | undefined> {
    const services = await createWorkspaceRequestServices(requestHeaders);
    const { workspaceId, repositoryId, session, targetSaved, access, branch } = services;
    if (!workspaceId || !session || !services.canonicalReads.scopedStructureEnabled)
      return undefined;
    if (!targetSaved && services.usesRepositoryPicker) {
      if (
        !services.installationId ||
        !(await access.canSelectRepository(workspaceId, session.sessionId))
      )
        return undefined;
      return { workspaceId, target: { kind: 'picker' } };
    }
    if (!repositoryId) return undefined;
    const permission = await access.authorize({
      sessionId: session.sessionId,
      workspaceId,
      repositoryId,
      permission: targetSaved ? 'read' : 'configure',
      signal: AbortSignal.timeout(10000),
    });
    if (permission.kind !== 'allow') return undefined;
    if (targetSaved)
      return { workspaceId, target: { kind: 'saved', revision: services.initialRevision } };
    return { workspaceId, target: { kind: 'configured', repositoryId, ...(branch && { branch }) } };
  }
}

export default async function HomePage() {
  const requestHeaders = await headers();
  let signedIn = false;
  let entry: WorkspaceEntry | undefined;
  if (requestHeaders.has('cookie')) {
    try {
      signedIn = Boolean(await appAuth().api.getSession({ headers: requestHeaders }));
      if (signedIn) entry = await WorkspaceHome.open(requestHeaders);
    } catch {
      // Keep session controls available if the workspace store or access check fails.
    }
  }
  return <SessionShell signedIn={signedIn} entry={entry} />;
}
