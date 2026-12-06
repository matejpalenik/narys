import { z } from 'zod';

/** Repository fields needed to render the setup picker. */
export interface RepositoryChoice {
  readonly repositoryId: string;
  readonly fullName: string;
  readonly defaultBranch: string;
}

export const WorkspaceSetupOutcomeSchema = z.enum([
  'queued',
  'already-configured',
  'invalid-path',
  'invalid-branch',
  'configuration-conflict',
  'temporarily-unavailable',
  'denied',
]);

export interface WorkspaceSetup {
  repositories(workspaceId: string, signal: AbortSignal): Promise<readonly RepositoryChoice[]>;
  branches(
    workspaceId: string,
    repositoryId: string,
    signal: AbortSignal,
  ): Promise<readonly string[]>;
  submit(
    workspaceId: string,
    selection: { path: string } | { branch: string; repositoryId?: string },
  ): Promise<z.infer<typeof WorkspaceSetupOutcomeSchema>>;
}

export interface WorkspaceSetupNavigation {
  readonly onConfigured: () => void;
}
