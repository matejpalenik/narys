import { z } from 'zod';
import {
  WorkspaceSetupOutcomeSchema,
  type WorkspaceSetup,
} from '@narys/ui/legacy/workspace/workspace-setup';
import { RepositoryChoiceSchema } from '@narys/workspace/architecture/repository-selection-contract';

const setupResult = z.object({ kind: WorkspaceSetupOutcomeSchema });

/** Loads private GitHub choices and requests canonical repository setup. */
export class WorkspaceSetupClient {
  static async repositories(workspaceId: string, signal: AbortSignal) {
    const raw = await this.choices(workspaceId, '', signal);
    return z.object({ repositories: z.array(RepositoryChoiceSchema) }).parse(raw).repositories;
  }

  static async branches(workspaceId: string, repositoryId: string, signal: AbortSignal) {
    const raw = await this.choices(
      workspaceId,
      `?${new URLSearchParams({ repositoryId })}`,
      signal,
    );
    return z.object({ branches: z.array(z.string()) }).parse(raw).branches;
  }

  static async submit(workspaceId: string, input: Parameters<WorkspaceSetup['submit']>[1]) {
    const response = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/setup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
      cache: 'no-store',
    });
    const decoded: unknown = await response.json();
    return setupResult.parse(decoded).kind;
  }

  private static async choices(
    workspaceId: string,
    query: string,
    signal: AbortSignal,
  ): Promise<unknown> {
    const response = await fetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/setup/choices${query}`,
      {
        signal,
        cache: 'no-store',
      },
    );
    if (!response.ok) throw new Error('Workspace access is unavailable.');
    return response.json() as Promise<unknown>;
  }
}
