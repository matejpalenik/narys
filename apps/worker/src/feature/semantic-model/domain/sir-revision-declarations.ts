import type { RecordId, Record_Callable, Record_SourceSpan, Snapshot } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import type { RevisionComparisonInput, RevisionDeclaration } from './revision-comparison';
import { SirIntegrityError } from '@narys/semantic-model/domain/sir-integrity-error';
import { SirArchitectureRevision } from './sir-architecture-revision';
import { GitTreePath, type TrackedRepositoryEntry } from '@narys/shared/architecture';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';

const maximumComparisonInventoryEntries = 8_000;

/** Builds conservative correspondence descriptors from verified source and canonical declarations. */
export class SirRevisionDeclarations {
  public static collect(
    snapshot: Snapshot,
    source: ReadonlyMap<string, Uint8Array>,
    inventory?: { readonly digest: string; readonly entries: readonly TrackedRepositoryEntry[] },
  ): RevisionComparisonInput {
    const knowledge = SirArchitectureRevision.contextlessFacts(snapshot);
    const { records, associations } = knowledge;
    const ancestors = new Map<RecordId, Set<RecordId>>();
    const inputs = new Map<RecordId, string[]>();
    const applicable = new Set(associations.map(({ id }) => id));
    const unprovedInputs = new Set(
      snapshot.associations.flatMap((association) =>
        association.kind === AssociationKinds.CallableHasInput && !applicable.has(association.id)
          ? [association.sourceId]
          : [],
      ),
    );
    for (const edge of associations) {
      if (
        edge.kind === AssociationKinds.Declares ||
        edge.kind === AssociationKinds.StructuralPart
      ) {
        const parents = ancestors.get(edge.targetId) ?? new Set<RecordId>();
        parents.add(edge.sourceId);
        ancestors.set(edge.targetId, parents);
      }
      if (edge.kind === AssociationKinds.CallableHasInput) {
        const parameter = records.get(edge.targetId);
        if (parameter?.kind !== RecordKinds.OperationInput) continue;
        const type =
          parameter.declaredInputTypeId === undefined
            ? undefined
            : records.get(parameter.declaredInputTypeId);
        if (parameter.declaredInputTypeId !== undefined && type === undefined) {
          unprovedInputs.add(edge.sourceId);
          continue;
        }
        const signatures = inputs.get(edge.sourceId) ?? [];
        signatures.push(
          CanonicalIdentity.tuple([parameter.inputName ?? null, type?.descriptiveName ?? null]),
        );
        inputs.set(edge.sourceId, signatures);
      }
    }
    const revision = records.get(snapshot.sourceRevisionId);
    if (revision?.kind !== RecordKinds.SourceRevision)
      throw new SirIntegrityError(snapshot.snapshotId, 'Comparison has no primary revision');
    const declarations: RevisionDeclaration[] = [];
    const text = new Map<string, string>();
    for (const record of records.values()) {
      if (record.kind !== RecordKinds.Callable || record.callableName === undefined) continue;
      if (unprovedInputs.has(record.id)) continue;
      const candidates = record.evidenceIds.flatMap((id) => {
        const span = records.get(id);
        return span?.kind === RecordKinds.SourceSpan &&
          span.revisionId === snapshot.sourceRevisionId
          ? [span]
          : [];
      });
      const span = SirRevisionDeclarations.#declarationSpan(record, candidates, source, text);
      if (span === undefined) continue;
      const owners = [...(ancestors.get(record.id) ?? [])].flatMap((id) => {
        const owner = records.get(id);
        if (
          owner?.kind !== RecordKinds.SourceModule &&
          owner?.kind !== RecordKinds.ClassDeclaration &&
          owner?.kind !== RecordKinds.InterfaceDeclaration
        )
          return [];
        return owner.evidenceIds.some((id) => {
          const location = records.get(id);
          return (
            location?.kind === RecordKinds.SourceSpan &&
            location.revisionId === span.revisionId &&
            location.path === span.path &&
            location.startByte <= span.startByte &&
            location.endByteExclusive >= span.endByteExclusive
          );
        })
          ? [owner]
          : [];
      });
      const lexicalTypes = owners.filter(({ kind }) => kind !== RecordKinds.SourceModule);
      const eligible = lexicalTypes.length > 0 ? lexicalTypes : owners;
      const [owner] = eligible;
      if (eligible.length !== 1 || owner === undefined) continue;
      const contents = source.get(span.path);
      if (contents === undefined)
        throw new SirIntegrityError(span.id, 'Comparison source is unavailable');
      declarations.push({
        id: record.id,
        path: span.path,
        startByte: span.startByte,
        symbol: CanonicalIdentity.tuple([
          owner.kind,
          owner.kind === RecordKinds.SourceModule ? null : (owner.descriptiveName ?? null),
          record.callableName,
        ]),
        signature: CanonicalIdentity.tuple([
          record.callableKind ?? null,
          ...(inputs.get(record.id) ?? []).sort(),
        ]),
        digest: CanonicalIdentity.sha256(contents.subarray(span.startByte, span.endByteExclusive)),
      });
    }
    const architecture = SirArchitectureRevision.collect(
      snapshot,
      source,
      revision.repositoryIdentifier,
      revision.revisionIdentifier,
      declarations,
      knowledge,
    );
    return {
      snapshotId: snapshot.snapshotId,
      repository: revision.repositoryIdentifier,
      completeness: 'partial',
      records: declarations,
      architecture:
        inventory === undefined || inventory.entries.length > maximumComparisonInventoryEntries
          ? architecture
          : {
              ...architecture,
              sourceInventory: {
                digest: inventory.digest,
                entries: inventory.entries.map(({ path, ...entry }) => ({
                  ...entry,
                  path: GitTreePath.toText(path) ?? null,
                })),
              },
            },
    };
  }

  static #declarationSpan(
    declaration: Record_Callable,
    candidates: readonly Record_SourceSpan[],
    source: ReadonlyMap<string, Uint8Array>,
    text: Map<string, string>,
  ): Record_SourceSpan | undefined {
    if (candidates.length <= 1) return candidates[0];
    if (declaration.identity.policy !== 'source-declaration') return undefined;
    let identity: unknown;
    try {
      identity = JSON.parse(declaration.identity.key);
    } catch {
      return undefined;
    }
    if (!Array.isArray(identity) || identity.length !== 4) return undefined;
    const fields: readonly unknown[] = identity;
    const [path, start, end] = fields;
    if (
      typeof path !== 'string' ||
      typeof start !== 'number' ||
      typeof end !== 'number' ||
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      end <= start
    )
      return undefined;
    let contents = text.get(path);
    if (contents === undefined) {
      const bytes = source.get(path);
      if (bytes === undefined) return undefined;
      contents = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
      text.set(path, contents);
    }
    if (end > contents.length) return undefined;
    const startByte = Buffer.byteLength(contents.slice(0, start));
    const endByte = Buffer.byteLength(contents.slice(0, end));
    return candidates.find(
      (span) =>
        span.path === path &&
        span.granularity === 'column' &&
        span.startByte === startByte &&
        span.endByteExclusive === endByte,
    );
  }
}
