import type {
  RepositoryChoiceSource,
  WorkspaceRepositorySelectionAccess,
} from '@narys/shared/architecture';

import type { RepositoryChoice } from '@narys/shared/architecture/repository-selection-contract';

type WorkspaceSetupChoicesTarget = {
  readonly workspaceId: string | undefined;
  readonly installationId: string | undefined;
  readonly sessionId: string | undefined;
  readonly usesRepositoryPicker: boolean;
  readonly targetSaved: boolean;
};

export type WorkspaceSetupSelection =
  | { readonly kind: 'all' }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'repository'; readonly repositoryId: string };

type WorkspaceSetupChoicesRequest = {
  readonly workspaceId: string;
  readonly selection: WorkspaceSetupSelection;
  readonly signal: AbortSignal;
};

type WorkspaceSetupChoicesResult =
  | { readonly kind: 'repositories'; readonly repositories: readonly RepositoryChoice[] }
  | { readonly kind: 'branches'; readonly branches: readonly string[] }
  | { readonly kind: 'denied' | 'invalid-repository' | 'unavailable' };

export interface WorkspaceSetupChoicesQuery {
  list(request: WorkspaceSetupChoicesRequest): Promise<WorkspaceSetupChoicesResult>;
}

/** Authorizes setup choices and rechecks access after each remote read. */
export class WorkspaceSetupChoices implements WorkspaceSetupChoicesQuery {
  readonly #target: WorkspaceSetupChoicesTarget;
  readonly #access: WorkspaceRepositorySelectionAccess;
  readonly #repository: RepositoryChoiceSource;

  public constructor(
    target: WorkspaceSetupChoicesTarget,
    access: WorkspaceRepositorySelectionAccess,
    repository: RepositoryChoiceSource,
  ) {
    this.#target = Object.freeze({ ...target });
    this.#access = access;
    this.#repository = repository;
  }

  public async list(request: WorkspaceSetupChoicesRequest): Promise<WorkspaceSetupChoicesResult> {
    const { workspaceId, selection, signal } = request;
    const { sessionId, installationId, usesRepositoryPicker, targetSaved } = this.#target;
    if (
      sessionId === undefined ||
      workspaceId !== this.#target.workspaceId ||
      !usesRepositoryPicker ||
      targetSaved ||
      installationId === undefined ||
      !(await this.#access.canSelectRepository(workspaceId, sessionId))
    ) {
      return Object.freeze({ kind: 'denied' });
    }

    if (selection.kind === 'invalid') return Object.freeze({ kind: 'invalid-repository' });

    try {
      const repositories = await this.#repository.listRepositoryChoices(installationId, signal);
      if (!(await this.#access.canSelectRepository(workspaceId, sessionId)))
        return Object.freeze({ kind: 'denied' });
      if (selection.kind === 'all') return Object.freeze({ kind: 'repositories', repositories });
      if (!repositories.some((choice) => choice.repositoryId === selection.repositoryId)) {
        return Object.freeze({ kind: 'denied' });
      }

      const branches = await this.#repository.listBranchChoices(selection.repositoryId, signal);
      if (!(await this.#access.canSelectRepository(workspaceId, sessionId)))
        return Object.freeze({ kind: 'denied' });
      return Object.freeze({ kind: 'branches', branches });
    } catch {
      return Object.freeze({ kind: 'unavailable' });
    }
  }
}
