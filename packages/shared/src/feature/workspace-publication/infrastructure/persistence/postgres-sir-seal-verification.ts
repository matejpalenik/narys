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
import {
  sealVerifierVersion,
  type VerifiedSirSeal,
} from '../../application/verified-sir-seal.contract';
import type { PostgresSirPages } from './postgres-sir-pages';
import type { PostgresSirRows } from './postgres-sir-rows';

// Retain the former export for callers using the PostgreSQL adapter entry point.
export type { VerifiedSirSeal } from '../../application/verified-sir-seal.contract';

type Executor = Pick<NarysDatabase, 'execute'>;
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
  readonly storage: number;
  readonly recordVersion: number;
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
  readonly verifierVersion: VerifiedSirSeal['verifierVersion'];
  readonly storedHeaderDigest: string | null;
};

/** Verifies complete stored production seals and owns the corresponding durable proof. */
export class PostgresSirSealVerification {
  readonly #rows: PostgresSirRows;

  public constructor(rows: PostgresSirRows) {
    this.#rows = rows;
  }

  /** Reuses the canonical receipt definition for fresh admission and historical verification. */
  public static receipt(snapshot: ReadableSirSnapshot): string {
    return CanonicalIdentity.sha256(
      CanonicalIdentity.serialize({ snapshotId: snapshot.snapshotId, ontology: snapshot.ontology }),
    );
  }

  /** Reads a proof only if it matches the exact sealed header and current payload version. */
  public static async current(
    executor: Executor,
    workspaceId: string,
    snapshotId: SnapshotId,
  ): Promise<VerifiedSirSeal | undefined> {
    const row = await PostgresSirSealVerification.#header(executor, workspaceId, snapshotId);
    if (row === undefined) return undefined;
    const proof = PostgresSirSealVerification.#proof(row);
    return proof?.headerDigest === row.storedHeaderDigest ? proof : undefined;
  }

  /** Checks the full stored digest before inserting proof on the caller's transaction. */
  public async verifyAndStamp(
    transaction: NarysTransaction,
    input: VerifyStoredSirSeal,
    pages?: PostgresSirPages,
  ): Promise<VerifiedSirSeal> {
    const before = await PostgresSirSealVerification.#header(
      transaction,
      input.workspaceId,
      input.snapshotId,
    );
    const proof = before === undefined ? undefined : PostgresSirSealVerification.#proof(before);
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

    // The canonical digest cannot attest to private directories. Issue their
    // first proof only against the writer's expectations in this transaction.
    if (pages) {
      if (
        authority.kind !== 'fresh-admission' ||
        before.storage !== 2 ||
        before.recordVersion !== 3 ||
        pages.workspace !== proof.workspaceId ||
        pages.key !== proof.snapshotKey ||
        pages.snapshotId !== proof.snapshotId
      )
        throw new SirIntegrityError(input.snapshotId, 'Mismatched directory publication');
      await pages.verify(transaction);
    } else if (before.storage === 2 && before.storedHeaderDigest !== proof.headerDigest) {
      throw new SirIntegrityError(
        input.snapshotId,
        'A missing directory proof requires fresh publication',
      );
    }

    const payload = await this.#rows.read(transaction, input.snapshotKey);
    if (
      payload.snapshotId !== proof.snapshotId ||
      payload.schemaVersion !== proof.schemaVersion ||
      PostgresSirSealVerification.receipt(payload) !== before.receipt
    )
      throw new SirIntegrityError(
        input.snapshotId,
        'The stored payload does not match its production receipt',
      );

    const after = await PostgresSirSealVerification.#header(
      transaction,
      input.workspaceId,
      input.snapshotId,
    );
    const checked = after === undefined ? undefined : PostgresSirSealVerification.#proof(after);
    if (
      checked?.snapshotKey !== proof.snapshotKey ||
      checked.headerDigest !== proof.headerDigest ||
      checked.payloadVersion !== proof.payloadVersion
    )
      throw new SirIntegrityError(
        input.snapshotId,
        'The stored seal changed during full verification',
      );

    if (!pages && before.storage === 2) {
      if (after?.storedHeaderDigest !== proof.headerDigest)
        throw new SirIntegrityError(
          input.snapshotId,
          'The directory proof changed during verification',
        );
      return proof;
    }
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

  static #header(
    executor: Executor,
    workspaceId: string,
    snapshotId: SnapshotId,
  ): Promise<SealRow | undefined> {
    return PostgresQuery.first<SealRow>(
      executor,
      sql`
      SELECT s.storage_version AS storage,s.record_version AS "recordVersion",s.workspace_id AS "workspaceId", s.snapshot_pk::text AS "snapshotKey",
        s.snapshot_id AS "snapshotId", s.schema_version AS "schemaVersion",
        s.source_revision_id AS "sourceRevisionId", s.revision_identifier AS revision,
        s.analysis_mode AS "analysisMode", s.ontology_json::text AS ontology,
        s.admission_receipt_digest AS receipt, s.sealed_at::text AS "sealedAt",
        COALESCE(v.version, 0)::text AS "payloadVersion", p.header_digest AS "storedHeaderDigest",
        COALESCE(p.verifier_version, CASE WHEN s.storage_version=1 THEN 2 WHEN s.record_version=1 THEN 3 WHEN s.record_version=2 THEN 4 ELSE ${sealVerifierVersion}::integer END) AS "verifierVersion"
      FROM sir_snapshot s
      LEFT JOIN sir_snapshot_payload_version v ON v.snapshot_pk = s.snapshot_pk
      LEFT JOIN LATERAL (
        SELECT header_digest, verifier_version FROM sir_snapshot_verification
        WHERE snapshot_pk = s.snapshot_pk AND workspace_id = s.workspace_id
          AND snapshot_id = s.snapshot_id AND schema_version = s.schema_version
          AND payload_version = COALESCE(v.version, 0)
          AND ((s.storage_version=1 AND verifier_version IN (1,2)) OR (s.storage_version=2 AND s.record_version=1 AND verifier_version=3) OR (s.record_version=2 AND verifier_version=4) OR (s.record_version=3 AND verifier_version=${sealVerifierVersion}))
        ORDER BY verifier_version DESC LIMIT 1
      ) p ON true
      WHERE s.workspace_id = ${workspaceId} AND s.snapshot_id = ${snapshotId}
        AND s.admission_mode = 'production' AND s.state = 'sealed'`,
    );
  }

  static #proof(row: SealRow): VerifiedSirSeal | undefined {
    const { workspaceId, snapshotKey, snapshotId, schemaVersion, payloadVersion } = row;
    // The directory and retained bindings are checked at initial publication.
    // Re-verifying the SIR digest alone cannot authorize later maintenance edits.
    if (row.recordVersion !== 1 && (![2, 3].includes(row.recordVersion) || row.storage !== 2))
      return undefined;
    if (row.storage === 2 && payloadVersion !== '0') return undefined;
    if (row.storage !== 1 && (row.storage !== 2 || schemaVersion !== '0.1.0-draft.4'))
      return undefined;
    if (schemaVersion !== '0.1.0-draft.3' && schemaVersion !== '0.1.0-draft.4') return undefined;
    return {
      workspaceId,
      snapshotKey,
      snapshotId: CanonicalIdentity.decodeSnapshotId(snapshotId),
      schemaVersion,
      sourceRevisionId: row.sourceRevisionId,
      payloadVersion,
      verifierVersion: row.verifierVersion,
      headerDigest: CanonicalIdentity.sha256(
        CanonicalIdentity.serialize({
          ...(row.recordVersion >= 2 ? { recordVersion: row.recordVersion } : {}),
          ...(row.storage === 2 ? { storageVersion: row.storage } : {}),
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
