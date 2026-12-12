import { NextResponse } from 'next/server';
import { z } from 'zod';

import type { AccessGrant, WorkspaceAccessPort } from '@narys/shared/architecture';
import { BoundedBody } from '@narys/shared/architecture/infrastructure/adapters/http/bounded-body';

import type { WorkspacePublicationCommands } from '../../application/workspace-publication-settings';

const publicationChangeSchema = z
  .strictObject({ published: z.boolean(), generation: z.int().positive() })
  .readonly();
type WorkspacePublicationTarget = {
  readonly workspaceId: string | undefined;
  readonly repositoryId: string | undefined;
  readonly targetSaved: boolean;
  readonly sessionId: string | undefined;
  readonly configuredUrl: string;
};

/** Exposes the current opt-in and accepts a maintainer's versioned change. */
export class WorkspacePublicationController {
  static readonly #maximumBodyBytes: number = 4_096;

  readonly #target: WorkspacePublicationTarget;
  readonly #access: WorkspaceAccessPort;
  readonly #commands: WorkspacePublicationCommands;

  public constructor(
    target: WorkspacePublicationTarget,
    access: WorkspaceAccessPort,
    commands: WorkspacePublicationCommands,
  ) {
    this.#target = target;
    this.#access = access;
    this.#commands = commands;
  }

  public async get(workspaceId: string, signal: AbortSignal): Promise<NextResponse> {
    const grant = await this.#maintainer(workspaceId, signal);
    const setting = grant === undefined ? undefined : await this.#commands.current(grant);
    return setting === undefined
      ? WorkspacePublicationController.#unavailable(404)
      : WorkspacePublicationController.#response(setting);
  }

  public async patch(workspaceId: string, request: Request): Promise<NextResponse> {
    const grant = await this.#maintainer(workspaceId, request.signal);
    if (grant === undefined) return WorkspacePublicationController.#unavailable(404);
    if (request.headers.get('origin') !== new URL(this.#target.configuredUrl).origin) {
      return WorkspacePublicationController.#unavailable(403);
    }
    let raw: unknown;
    try {
      const body = await BoundedBody.read(
        request.body,
        WorkspacePublicationController.#maximumBodyBytes,
        request.signal,
      );
      raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
    } catch {
      return WorkspacePublicationController.#response({ error: 'invalid-request' }, 400);
    }
    const change = publicationChangeSchema.safeParse(raw);
    if (!change.success) {
      return WorkspacePublicationController.#response({ error: 'invalid-request' }, 400);
    }
    const outcome = await this.#commands.change(grant, change.data, request.signal);
    switch (outcome.kind) {
      case 'updated':
        return WorkspacePublicationController.#response({ published: outcome.published });
      case 'denied':
        return WorkspacePublicationController.#unavailable(404);
      case 'verification-unavailable':
        return WorkspacePublicationController.#unavailable(503);
      case 'conflict':
      case 'not-eligible':
        return WorkspacePublicationController.#unavailable(409);
    }
  }

  async #maintainer(workspaceId: string, signal: AbortSignal): Promise<AccessGrant | undefined> {
    const { repositoryId, sessionId, targetSaved } = this.#target;
    if (
      workspaceId !== this.#target.workspaceId ||
      !targetSaved ||
      repositoryId === undefined ||
      sessionId === undefined
    ) {
      return undefined;
    }
    const access = await this.#access.authorize({
      workspaceId,
      repositoryId,
      sessionId,
      permission: 'configure',
      signal,
    });
    return access.kind === 'allow' && access.grant.role === 'maintainer' ? access.grant : undefined;
  }

  static #response(data: object, status = 200): NextResponse {
    return NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
  }

  static #unavailable(status: number): NextResponse {
    return WorkspacePublicationController.#response({ error: 'unavailable' }, status);
  }
}
