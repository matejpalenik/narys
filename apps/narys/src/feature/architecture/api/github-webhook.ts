import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import {
  type GitHubIntakeTarget,
  type GitHubSignal,
  GitHubSignalKind,
} from '@narys/shared/architecture';

const maxDeliveryBytes = 2_000_000;
const sha = z.string().regex(/^[a-f0-9]{40}$/);
const deletedSha = '0'.repeat(40);
const envelope = z.object({
  installation: z.object({ id: z.number().int().positive() }).optional(),
  repository: z
    .object({ full_name: z.string(), default_branch: z.string().min(1).max(255) })
    .optional(),
});
const push = z.object({
  ref: z.string(),
  before: sha,
  after: sha,
  forced: z.boolean(),
  deleted: z.boolean(),
});
const pullRequest = z.object({
  action: z.string(),
  number: z.number().int().positive(),
  pull_request: z.object({
    merged: z.boolean().optional(),
    merge_commit_sha: sha.nullable().optional(),
    base: z.object({ ref: z.string() }),
  }),
});

/** Checks the raw signature and validates the configured GitHub target before accepting a signal. */
export class GitHubDeliveryReceiver {
  readonly #target:
    | GitHubIntakeTarget
    | (() => GitHubIntakeTarget | undefined | Promise<GitHubIntakeTarget | undefined>);
  readonly #secret: string;
  readonly #write: (signal: GitHubSignal) => void | Promise<void>;

  public constructor(
    target:
      | GitHubIntakeTarget
      | (() => GitHubIntakeTarget | undefined | Promise<GitHubIntakeTarget | undefined>),
    secret: string,
    write: (signal: GitHubSignal) => void | Promise<void>,
  ) {
    this.#target = target;
    this.#secret = secret;
    this.#write = write;
  }

  /** Acknowledges a qualifying delivery only after its durable writer returns. */
  public async receive(request: Request): Promise<number> {
    const signature = request.headers.get('x-hub-signature-256');
    if (signature === null || !/^sha256=[a-f0-9]{64}$/.test(signature)) return 401;
    const raw = await this.#readBytes(request);
    if (raw === undefined) return 413;
    const expected = createHmac('sha256', this.#secret).update(raw).digest();
    if (!timingSafeEqual(Buffer.from(signature.slice(7), 'hex'), expected)) return 401;

    const deliveryId = request.headers.get('x-github-delivery');
    const event = request.headers.get('x-github-event');
    if (deliveryId === null || !/^[A-Za-z0-9-]{1,100}$/.test(deliveryId)) return 400;
    if (event !== 'push' && event !== 'pull_request') return 204;
    let rawPayload: unknown;
    try {
      rawPayload = JSON.parse(raw.toString('utf8'));
    } catch {
      return 400;
    }
    const payload = envelope.safeParse(rawPayload);
    if (!payload.success) return 400;
    const { installation, repository } = payload.data;
    const target = typeof this.#target === 'function' ? await this.#target() : this.#target;
    if (
      target === undefined ||
      installation === undefined ||
      String(installation.id) !== target.installationId ||
      repository === undefined ||
      repository.full_name.toLowerCase() !== target.repositoryId
    )
      return 204;

    const { trackedBranch, ...scope } = target;
    const branch = trackedBranch ?? repository.default_branch;
    const identity = { ...scope, branch, deliveryId };
    let signal: GitHubSignal;
    if (event === 'push') {
      const parsed = push.safeParse(rawPayload);
      if (!parsed.success) return 400;
      const { ref, before, after, forced, deleted } = parsed.data;
      if (
        ref !== `refs/heads/${branch}` ||
        deleted ||
        before === deletedSha ||
        after === deletedSha ||
        before === after
      )
        return 204;
      signal = {
        ...identity,
        kind: GitHubSignalKind.branchPush,
        revisions: { before, after },
        forced,
      };
    } else {
      const parsed = pullRequest.safeParse(rawPayload);
      if (!parsed.success) return 400;
      const { action, number, pull_request } = parsed.data;
      if (action !== 'closed' || pull_request.merged !== true || pull_request.base.ref !== branch)
        return 204;
      const mergeCommit = pull_request.merge_commit_sha;
      signal = {
        ...identity,
        kind: GitHubSignalKind.mergedPr,
        number,
        ...(mergeCommit == null ? {} : { mergeCommit }),
      };
    }
    try {
      await this.#write(signal);
      return 202;
    } catch {
      return 503;
    }
  }

  async #readBytes(request: Request): Promise<Buffer | undefined> {
    const length = request.headers.get('content-length');
    if (length !== null && Number(length) > maxDeliveryBytes) return undefined;
    const reader = request.body?.getReader();
    if (reader === undefined) return Buffer.alloc(0);
    const chunks: Buffer[] = [];
    let size = 0;
    try {
      for (;;) {
        const result = await reader.read();
        if (result.done) return Buffer.concat(chunks, size);
        size += result.value.byteLength;
        if (size > maxDeliveryBytes) {
          await reader.cancel();
          return undefined;
        }
        chunks.push(Buffer.from(result.value));
      }
    } catch {
      return undefined;
    } finally {
      reader.releaseLock();
    }
  }
}
