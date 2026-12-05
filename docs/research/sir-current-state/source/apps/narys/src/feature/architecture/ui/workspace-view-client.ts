import { z } from 'zod';
import {
  RepositoryChoiceSchema,
  type RepositorySetupSelection,
} from '../repository-selection-contract';
import {
  WorkspaceReadResultSchema,
  type ObservationView,
  type WorkspaceReadResult,
} from '../view-contract';

const setupResult = z.object({
  kind: z.enum([
    'queued',
    'already-configured',
    'invalid-path',
    'invalid-branch',
    'configuration-conflict',
    'temporarily-unavailable',
    'denied',
  ]),
});

/** Signals that the server cannot authorize a private workspace read. */
export class WorkspaceReadDenied extends Error {
  constructor() {
    super('Workspace access is unavailable.');
  }
}

/** Pins an observation request to the authorized workspace view. */
interface ObservationContext {
  readonly workspaceId: string;
  readonly repository?: string | undefined;
  readonly scopeId: string;
  readonly commit: string;
  readonly claimId: string;
}

/** Decodes the private endpoints used by the Architecture Workspace. */
export class WorkspaceViewClient {
  /** Requests a protected view without retaining it in browser or HTTP caches. */
  static async read(
    workspaceId: string,
    params: URLSearchParams,
    signal: AbortSignal,
  ): Promise<WorkspaceReadResult> {
    const response = await fetch(
      '/api/workspaces/' + encodeURIComponent(workspaceId) + '/view?' + params.toString(),
      { cache: 'no-store', signal },
    );
    if (response.status === 401 || response.status === 403 || response.status === 404) {
      throw new WorkspaceReadDenied();
    }
    if (!response.ok) throw new Error('The workspace view is unavailable.');
    const raw: unknown = await response.json();
    return WorkspaceReadResultSchema.parse(raw);
  }

  /** Discloses an observation only when its identity and source match the requested context. */
  static observation(result: WorkspaceReadResult, context: ObservationContext): ObservationView {
    const { observation } = result;
    if (
      result.map.commit !== context.commit ||
      !observation ||
      'kind' in observation ||
      observation.id !== context.claimId ||
      observation.scopeId !== context.scopeId
    ) {
      return { kind: 'unavailable' };
    }
    if (observation.evidence) {
      const { evidence } = observation;
      const url = new URL(evidence.url);
      const sourcePath = evidence.path.split('/').map(encodeURIComponent).join('/');
      const resource = '/blob/' + context.commit + '/' + sourcePath;
      if (
        evidence.workspaceId !== context.workspaceId ||
        evidence.scopeId !== context.scopeId ||
        evidence.claimId !== context.claimId ||
        evidence.revision !== context.commit ||
        url.origin !== 'https://github.com' ||
        url.hash !== `#L${evidence.startLine}-L${evidence.endLine}` ||
        !url.pathname.endsWith(resource) ||
        (context.repository !== undefined && url.pathname !== '/' + context.repository + resource)
      ) {
        return { kind: 'unavailable' };
      }
    }
    return observation;
  }

  /** Asks the server to configure the selected file or folder. */
  static async setup(workspaceId: string, path: string) {
    return WorkspaceViewClient.submitSetup(workspaceId, { path });
  }

  /** Accepts the configured branch and starts repository analysis at its exact tip. */
  static async setupRepository(workspaceId: string, branch: string) {
    return WorkspaceViewClient.submitSetup(workspaceId, { branch });
  }

  /** Loads choices scoped to the signed-in user and the GitHub App installation. */
  static async repositories(workspaceId: string, signal: AbortSignal) {
    const raw = await WorkspaceViewClient.choices(workspaceId, undefined, signal);
    return z.object({ repositories: z.array(RepositoryChoiceSchema) }).parse(raw).repositories;
  }

  /** Loads branches for the selected repository only. */
  static async branches(workspaceId: string, repositoryId: string, signal: AbortSignal) {
    const raw = await WorkspaceViewClient.choices(workspaceId, repositoryId, signal);
    return z.object({ branches: z.array(z.string()) }).parse(raw).branches;
  }

  /** Saves a chosen repository and branch and requests the first map. */
  static async setUpSelection(workspaceId: string, selection: RepositorySetupSelection) {
    return WorkspaceViewClient.submitSetup(workspaceId, selection);
  }

  private static async choices(
    workspaceId: string,
    repositoryId: string | undefined,
    signal: AbortSignal,
  ): Promise<unknown> {
    const query =
      repositoryId === undefined ? '' : '?' + new URLSearchParams({ repositoryId }).toString();
    const response = await fetch(
      '/api/workspaces/' + encodeURIComponent(workspaceId) + '/setup/choices' + query,
      { cache: 'no-store', signal },
    );
    if (!response.ok) throw new WorkspaceReadDenied();
    return response.json();
  }

  private static async submitSetup(
    workspaceId: string,
    input: { path: string } | { branch: string } | RepositorySetupSelection,
  ) {
    const response = await fetch('/api/workspaces/' + encodeURIComponent(workspaceId) + '/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      cache: 'no-store',
    });
    const raw: unknown = await response.json();
    return setupResult.parse(raw).kind;
  }
}
