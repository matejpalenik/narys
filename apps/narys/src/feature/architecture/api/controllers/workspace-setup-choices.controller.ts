import { NextResponse } from 'next/server';

import { repositorySelectionId } from '@narys/shared/architecture/repository-selection-contract';

import type {
  WorkspaceSetupChoicesQuery,
  WorkspaceSetupSelection,
} from '../../application/workspace-setup-choices';

/** Maps picker choices to the private HTTP response contract. */
export class WorkspaceSetupChoicesController {
  readonly #choices: WorkspaceSetupChoicesQuery;

  public constructor(choices: WorkspaceSetupChoicesQuery) {
    this.#choices = choices;
  }

  public async get(workspaceId: string, request: Request): Promise<NextResponse> {
    const repositoryId = new URL(request.url).searchParams.get('repositoryId');
    const outcome = await this.#choices.list({
      workspaceId,
      selection: WorkspaceSetupChoicesController.#selection(repositoryId),
      signal: request.signal,
    });
    switch (outcome.kind) {
      case 'repositories':
        return WorkspaceSetupChoicesController.#json({ repositories: outcome.repositories });
      case 'branches':
        return WorkspaceSetupChoicesController.#json({ branches: outcome.branches });
      case 'invalid-repository':
        return WorkspaceSetupChoicesController.#json({}, 400);
      case 'denied':
        return WorkspaceSetupChoicesController.#json({}, 404);
      case 'unavailable':
        return WorkspaceSetupChoicesController.#json({}, 503);
    }
  }

  static #selection(repositoryId: string | null): WorkspaceSetupSelection {
    if (repositoryId === null) return { kind: 'all' };
    const parsed = repositorySelectionId.safeParse(repositoryId);
    return parsed.success ? { kind: 'repository', repositoryId: parsed.data } : { kind: 'invalid' };
  }

  static #json(body: object, status = 200): NextResponse {
    return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
  }
}
