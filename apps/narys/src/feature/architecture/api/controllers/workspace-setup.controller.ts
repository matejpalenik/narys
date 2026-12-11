import { NextResponse } from 'next/server';
import { z } from 'zod';

import {
  BodyByteLimitError,
  BoundedBody,
} from '@narys/shared/architecture/infrastructure/adapters/http/bounded-body';
import { RepositorySetupSelectionSchema } from '@narys/shared/architecture/repository-selection-contract';

import type { WorkspaceSetupCommands } from '../../application/configure-canonical-workspace';

const setupBodySchema = z.strictObject({ path: z.string().min(1).max(240) }).readonly();
const branchSetupSchema = z.strictObject({ branch: z.string().min(1).max(255) }).readonly();

type WorkspaceSetupTarget = {
  readonly configuredUrl: string;
  readonly workspaceId: string | undefined;
  readonly repositoryId: string | undefined;
  readonly branch: string | undefined;
  readonly usesRepositoryPicker: boolean;
  readonly sessionId: string | null;
};

/** Validates the setup request and invokes the maintainer-only workspace command. */
export class WorkspaceSetupController {
  static readonly #maximumBodyBytes: number = 4_096;

  readonly #commands: WorkspaceSetupCommands;
  readonly #target: WorkspaceSetupTarget;

  public constructor(commands: WorkspaceSetupCommands, target: WorkspaceSetupTarget) {
    this.#commands = commands;
    this.#target = target;
  }

  public async post(
    request: Request,
    params: Promise<{ readonly workspaceId: string }>,
  ): Promise<NextResponse> {
    if (!this.#hasTrustedOrigin(request)) {
      return WorkspaceSetupController.#response({ kind: 'denied' }, 403);
    }
    const { workspaceId } = await params;
    const { repositoryId, branch, usesRepositoryPicker, sessionId } = this.#target;
    const contentType = request.headers.get('content-type');
    if (
      workspaceId !== this.#target.workspaceId ||
      contentType?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json'
    ) {
      return WorkspaceSetupController.#response({ kind: 'denied' }, 404);
    }

    const maximumBytes = WorkspaceSetupController.#maximumBodyBytes;
    const length = Number(request.headers.get('content-length') ?? 0);
    if (Number.isFinite(length) && length > maximumBytes) {
      return WorkspaceSetupController.#response({ kind: 'invalid-path' }, 413);
    }

    let bytes: Uint8Array;
    try {
      bytes = await BoundedBody.read(request.body, maximumBytes, request.signal);
    } catch (error: unknown) {
      if (error instanceof BodyByteLimitError) {
        return WorkspaceSetupController.#response({ kind: 'invalid-path' }, 413);
      }
      throw error;
    }

    let raw: unknown;
    try {
      raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
      return WorkspaceSetupController.#response({ kind: 'invalid-path' }, 400);
    }
    if (usesRepositoryPicker) {
      const selection = RepositorySetupSelectionSchema.safeParse(raw);
      if (!selection.success) {
        return WorkspaceSetupController.#response({ kind: 'invalid-branch' }, 400);
      }
      const result = await this.#commands.configure({
        sessionId,
        workspaceId,
        ...selection.data,
        selected: true,
        signal: request.signal,
      });
      return WorkspaceSetupController.#response(result);
    }

    if (repositoryId === undefined) {
      return WorkspaceSetupController.#response({ kind: 'denied' }, 404);
    }
    const body = (branch === undefined ? setupBodySchema : branchSetupSchema).safeParse(raw);
    if (!body.success) {
      return WorkspaceSetupController.#response(
        { kind: branch === undefined ? 'invalid-path' : 'invalid-branch' },
        400,
      );
    }
    const result = await this.#commands.configure({
      sessionId,
      workspaceId,
      repositoryId,
      ...body.data,
      signal: request.signal,
    });
    return WorkspaceSetupController.#response(result);
  }

  #hasTrustedOrigin(request: Request): boolean {
    const origin = request.headers.get('origin');
    if (origin === null) return false;
    try {
      return new URL(origin).origin === new URL(this.#target.configuredUrl).origin;
    } catch {
      return false;
    }
  }

  static #response(body: object, status = 200): NextResponse {
    return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
  }
}
