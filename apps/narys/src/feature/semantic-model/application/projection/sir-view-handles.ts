import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { SnapshotId } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';

const handleLifetimeMs = 15 * 60_000;
export const sirComparisonSide = z.strictObject({
  pairId: z.string().regex(/^pair:[a-f0-9]{64}$/),
  side: z.enum(['baseline', 'target']),
});
export type SirComparisonSide = z.infer<typeof sirComparisonSide>;

const claims = z.strictObject({
  workspaceId: z.string().min(1).max(256),
  snapshotId: z.string().regex(/^urn:narys:sir:snapshot:[a-f0-9]{64}$/),
  payloadVersion: z.string().regex(/^(0|[1-9][0-9]{0,18})$/),
  scopeId: z.string().regex(/^scope:[a-f0-9]{64}$/),
  resultId: z.string().regex(/^result:[a-f0-9]{64}$/),
  completeness: z.enum(['exact', 'limited']),
  comparison: sirComparisonSide.optional(),
  expiresAt: z.number().int().positive(),
});

/** Identifies the recorded view whose scope and result must be reproduced. */
export interface SirViewIdentity {
  readonly workspaceId: string;
  readonly snapshotId: SnapshotId;
  readonly payloadVersion: string;
  readonly scopeId: string;
  readonly resultId: string;
  readonly completeness: 'exact' | 'limited';
  readonly comparison?: SirComparisonSide;
}

/** Binds a handle to inspection or to the registered continuation position. */
type HandlePurpose = 'inspect' | 'continue';

/** Authenticates temporary handles without replacing current workspace authorization. */
export class SirViewHandles {
  readonly #secret: string;
  readonly #publicationGeneration: number | undefined;

  public constructor(secret: string, publicationGeneration?: number) {
    this.#secret = secret;
    this.#publicationGeneration = publicationGeneration;
  }

  /** Issues a handle for one registered result and one purpose. */
  public issue(
    purpose: HandlePurpose,
    binding: SirViewIdentity,
    now: number,
  ): {
    readonly handle: string;
    readonly expiresAt: number;
  } {
    const expiresAt = now + handleLifetimeMs;
    const checked = claims.parse({ ...binding, expiresAt });
    const encoded = Buffer.from(CanonicalIdentity.serialize(checked, 'preserve')).toString(
      'base64url',
    );
    return {
      handle: `${encoded}.${this.#sign(purpose, encoded).toString('base64url')}`,
      expiresAt,
    };
  }

  /** Returns claims only for the current workspace, expected purpose, and valid expiration. */
  public verify(
    purpose: HandlePurpose,
    workspaceId: string,
    handle: string,
    now: number,
  ): (SirViewIdentity & { readonly expiresAt: number }) | undefined {
    if (handle.length > 4096) return undefined;
    const [encoded, signature, extra] = handle.split('.');
    if (!encoded || !signature || extra !== undefined) return undefined;
    const mac = Buffer.from(signature, 'base64url');
    const proof = this.#sign(purpose, encoded);
    if (
      mac.length !== proof.length ||
      mac.toString('base64url') !== signature ||
      !timingSafeEqual(mac, proof)
    )
      return undefined;
    const payload = Buffer.from(encoded, 'base64url');
    if (payload.toString('base64url') !== encoded) return undefined;
    try {
      const value: unknown = JSON.parse(payload.toString('utf8'));
      const checked = claims.safeParse(value);
      if (
        !checked.success ||
        checked.data.workspaceId !== workspaceId ||
        checked.data.expiresAt <= now
      )
        return undefined;
      const { comparison, ...binding } = checked.data;
      return {
        ...binding,
        snapshotId: CanonicalIdentity.decodeSnapshotId(checked.data.snapshotId),
        ...(comparison === undefined ? {} : { comparison }),
      };
    } catch {
      return undefined;
    }
  }

  #sign(purpose: HandlePurpose, encoded: string): Buffer {
    const binding =
      this.#publicationGeneration === undefined
        ? ['narys-scoped-view-v1', purpose, encoded]
        : ['narys-public-view-v1', String(this.#publicationGeneration), purpose, encoded];
    return createHmac('sha256', this.#secret).update(CanonicalIdentity.tuple(binding)).digest();
  }
}
