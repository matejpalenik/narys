import { sql } from 'drizzle-orm';
import type { SnapshotId } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirIntegrityError } from '@narys/semantic-model/domain/sir-integrity-error';
import type { ReadableSirSnapshot, SirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import type {
  NarysDatabase,
  NarysTransaction,
} from '../../../architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresQuery } from '../../../architecture/infrastructure/adapters/postgres/postgres-query';
import type { PostgresSirRows } from './postgres-sir-rows';

type Executor = Pick<NarysDatabase, 'execute'>;
const verifierVersion = 1;

/** Identifies the persisted payload certified by full verification of an admitted seal. */
export interface VerifiedSirSeal {
  readonly workspaceId: string;
  readonly snapshotKey: string;
  readonly snapshotId: SnapshotId;
  readonly schemaVersion: ReadableSirSnapshot['schemaVersion'];
  readonly sourceRevisionId: string;
  readonly headerDigest: string;
  readonly payloadVersion: string;
  readonly verifierVersion: typeof verifierVersion;
}

/** Supplies the original source of production seal authority. */
export type SirSealVerificationAuthority =
  | { readonly kind: 'fresh-admission'; readonly snapshot: SirSnapshot }
  | { readonly kind: 'trusted-history'; readonly expectedReceipt: string };

/** Requests a proof for an exact previously admitted seal. */
export interface VerifyStoredSirSeal {
  readonly workspaceId: string;
  readonly snapshotKey: string;
  readonly snapshotId: SnapshotId;
  readonly authority: SirSealVerificationAuthority;
}

type SealRow = {
  readonly workspaceId: string;
  readonly snapshotKey: string;
  readonly snapshotId: string;
  readonly schemaVersion: string;
  readonly sourceRevisionId: string;
  readonly revision: string;
  readonly analysisMode: string;
  readonly ontology: string;
  readonly receipt: string;
  readonly sealedAt: string;
  readonly payloadVersion: string;
  readonly storedHeaderDigest: string | null;
};

/** Verifies complete stored production seals and owns the corresponding durable proof. */
export class PostgresSirSealVerification {
  constructor(private readonly rows: PostgresSirRows) {}

  /** Reuses the canonical receipt definition for fresh admission and historical verification. */
  static receipt(snapshot: ReadableSirSnapshot): string {
    return CanonicalIdentity.sha256(
      CanonicalIdentity.serialize({ snapshotId: snapshot.snapshotId, ontology: snapshot.ontology }),
    );
  }

  /** Reads a proof only if it matches the exact sealed header and current payload version. */
  static async current(
    executor: Executor,
    workspaceId: string,
    snapshotId: SnapshotId,
  ): Promise<VerifiedSirSeal | undefined> {
    const row = await this.header(executor, workspaceId, snapshotId);
    if (row === undefined) return undefined;
    const proof = this.proof(row);
    return proof?.headerDigest === row.storedHeaderDigest ? proof : undefined;
  }

  /** Checks the full stored digest before inserting proof on the caller's transaction. */
  async verifyAndStamp(
    transaction: NarysTransaction,
    input: VerifyStoredSirSeal,
  ): Promise<VerifiedSirSeal> {
    const before = await PostgresSirSealVerification.header(
      transaction,
      input.workspaceId,
      input.snapshotId,
    );
    const proof = before === undefined ? undefined : PostgresSirSealVerification.proof(before);
    if (before === undefined || proof?.snapshotKey !== input.snapshotKey)
      throw new SirIntegrityError(
        input.snapshotId,
        'The production seal is unavailable for verification',
      );

    const authority = input.authority;
    const expectedReceipt =
      authority.kind === 'trusted-history'
        ? authority.expectedReceipt
        : PostgresSirSealVerification.receipt(authority.snapshot.serialize());
    if (
      before.receipt !== expectedReceipt ||
      (authority.kind === 'fresh-admission' &&
        authority.snapshot.serialize().snapshotId !== proof.snapshotId)
    )
      throw new SirIntegrityError(
        input.snapshotId,
        'The stored seal does not match its production authority',
      );

    const payload = await this.rows.read(transaction, input.snapshotKey);
    if (
      payload.snapshotId !== proof.snapshotId ||
      payload.schemaVersion !== proof.schemaVersion ||
      PostgresSirSealVerification.receipt(payload) !== before.receipt
    )
      throw new SirIntegrityError(
        input.snapshotId,
        'The stored payload does not match its production receipt',
      );

    const after = await PostgresSirSealVerification.header(
      transaction,
      input.workspaceId,
      input.snapshotId,
    );
    const checked = after === undefined ? undefined : PostgresSirSealVerification.proof(after);
    if (
      checked?.snapshotKey !== proof.snapshotKey ||
      checked.headerDigest !== proof.headerDigest ||
      checked.payloadVersion !== proof.payloadVersion
    )
      throw new SirIntegrityError(
        input.snapshotId,
        'The stored seal changed during full verification',
      );

    await transaction.execute(sql`
      INSERT INTO sir_snapshot_verification
        (snapshot_pk, workspace_id, snapshot_id, schema_version, payload_version, verifier_version, header_digest)
      VALUES (${proof.snapshotKey}, ${proof.workspaceId}, ${proof.snapshotId}, ${proof.schemaVersion},
        ${proof.payloadVersion}, ${proof.verifierVersion}, ${proof.headerDigest})
      ON CONFLICT (snapshot_pk, payload_version, verifier_version) DO NOTHING`);
    const recorded = await PostgresSirSealVerification.current(
      transaction,
      proof.workspaceId,
      proof.snapshotId,
    );
    if (
      recorded?.headerDigest !== proof.headerDigest ||
      recorded.payloadVersion !== proof.payloadVersion
    )
      throw new SirIntegrityError(
        input.snapshotId,
        'The stored seal verification conflicts with the exact proof',
      );
    return proof;
  }

  private static header(
    executor: Executor,
    workspaceId: string,
    snapshotId: SnapshotId,
  ): Promise<SealRow | undefined> {
    return PostgresQuery.first<SealRow>(
      executor,
      sql`
      SELECT s.workspace_id AS "workspaceId", s.snapshot_pk::text AS "snapshotKey",
        s.snapshot_id AS "snapshotId", s.schema_version AS "schemaVersion",
        s.source_revision_id AS "sourceRevisionId", s.revision_identifier AS revision,
        s.analysis_mode AS "analysisMode", s.ontology_json::text AS ontology,
        s.admission_receipt_digest AS receipt, s.sealed_at::text AS "sealedAt",
        COALESCE(v.version, 0)::text AS "payloadVersion", p.header_digest AS "storedHeaderDigest"
      FROM sir_snapshot s
      LEFT JOIN sir_snapshot_payload_version v ON v.snapshot_pk = s.snapshot_pk
      LEFT JOIN sir_snapshot_verification p ON p.snapshot_pk = s.snapshot_pk
        AND p.workspace_id = s.workspace_id AND p.snapshot_id = s.snapshot_id
        AND p.schema_version = s.schema_version AND p.payload_version = COALESCE(v.version, 0)
        AND p.verifier_version = ${verifierVersion}
      WHERE s.workspace_id = ${workspaceId} AND s.snapshot_id = ${snapshotId}
        AND s.admission_mode = 'production' AND s.state = 'sealed'`,
    );
  }

  private static proof(row: SealRow): VerifiedSirSeal | undefined {
    const { workspaceId, snapshotKey, snapshotId, schemaVersion, payloadVersion } = row;
    if (schemaVersion !== '0.1.0-draft.3' && schemaVersion !== '0.1.0-draft.4') return undefined;
    return {
      workspaceId,
      snapshotKey,
      snapshotId: CanonicalIdentity.decodeSnapshotId(snapshotId),
      schemaVersion,
      sourceRevisionId: row.sourceRevisionId,
      payloadVersion,
      verifierVersion,
      headerDigest: CanonicalIdentity.sha256(
        CanonicalIdentity.serialize({
          workspaceId,
          snapshotKey,
          snapshotId,
          schemaVersion,
          sourceRevisionId: row.sourceRevisionId,
          revision: row.revision,
          analysisMode: row.analysisMode,
          ontology: row.ontology,
          receipt: row.receipt,
          sealedAt: row.sealedAt,
        }),
      ),
    };
  }
}
