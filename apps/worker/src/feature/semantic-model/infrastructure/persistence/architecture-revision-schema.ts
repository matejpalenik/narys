import { z } from 'zod';
import {
  architectureKinds,
  architecturePredicates,
  type ArchitectureRevision,
} from '@narys/semantic-model/domain/architecture-comparison';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';

const record = z
  .string()
  .regex(/^urn:narys:sir:record:[a-f0-9]{64}$/)
  .transform((id) => CanonicalIdentity.decodeRecordId(id));
const digest = z
  .string()
  .regex(/^[a-f0-9]{64}$/)
  .transform((value) => CanonicalIdentity.decodeSha256(value));
const schema = z.strictObject({
  snapshotId: z
    .string()
    .regex(/^urn:narys:sir:snapshot:[a-f0-9]{64}$/)
    .transform((id) => CanonicalIdentity.decodeSnapshotId(id)),
  repository: z.string().min(1),
  revision: z.string().min(1),
  compatibility: z.string().min(1),
  scopeId: record,
  subjects: z.array(
    z.strictObject({
      id: record,
      kind: z.enum(architectureKinds),
      label: z.string().min(1),
      anchor: z
        .strictObject({
          path: z.string().min(1),
          symbol: z.string().min(1),
          rule: z.enum(['declaration', 'source-anchored-role']),
        })
        .optional(),
      shape: digest,
      source: digest.optional(),
      evidenceIds: z.array(record),
    }),
  ),
  relationships: z.array(
    z.strictObject({
      id: z.string().regex(/^urn:narys:sir:association:[a-f0-9]{64}$/),
      kind: z.enum(architecturePredicates),
      sourceId: record,
      targetId: record,
      evidenceIds: z.array(record),
    }),
  ),
  completeKinds: z.array(z.enum(architectureKinds)),
  completePredicates: z.array(z.enum(architecturePredicates)),
  sourceInventory: z
    .strictObject({
      digest,
      entries: z
        .array(
          z.strictObject({
            path: z.string().min(1).nullable(),
            mode: z.enum(['040000', '100644', '100755', '120000', '160000']),
            objectId: z.string().regex(/^[a-f0-9]{40}$/),
          }),
        )
        .max(8_000),
    })
    .optional(),
});

/** Revalidates exact stored comparison descriptors before the worker evaluates a pair. */
export class ArchitectureRevisionSchema {
  public static read(value: unknown): ArchitectureRevision {
    const { sourceInventory, ...checked } = schema.parse(value);
    return {
      ...checked,
      ...(sourceInventory === undefined ? {} : { sourceInventory }),
      subjects: checked.subjects.map(({ anchor, source, ...observation }) => ({
        ...observation,
        ...(anchor === undefined ? {} : { anchor }),
        ...(source === undefined ? {} : { source }),
      })),
      relationships: checked.relationships.map(({ id, ...relation }) => {
        const canonical = CanonicalIdentity.associationId(
          relation.kind,
          relation.sourceId,
          relation.targetId,
        );
        if (id !== canonical)
          throw new TypeError('Comparison association disagrees with its endpoints');
        return { ...relation, id: canonical };
      }),
    };
  }
}
