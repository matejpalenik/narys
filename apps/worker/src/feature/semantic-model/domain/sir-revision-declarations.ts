import type { SirRecord, Snapshot } from '@narys/sir';
import { CanonicalIdentity } from '@narys/workspace/semantic-model/domain/canonical-identity';
import type { RevisionComparisonInput, RevisionDeclaration } from './revision-comparison';
import { SirIntegrityError } from '@narys/workspace/semantic-model/domain/sir-integrity-error';

/** Builds conservative correspondence descriptors from verified source and canonical declarations. */
export class SirRevisionDeclarations {
  static collect(
    snapshot: Snapshot,
    source: ReadonlyMap<string, Uint8Array>,
  ): RevisionComparisonInput {
    const records = new Map<string, SirRecord>(
      snapshot.records.map((record) => [record.id, record]),
    );
    const ancestor = new Map<string, string>();
    const inputs = new Map<string, string[]>();
    for (const edge of snapshot.associations) {
      if (edge.kind === 'Declares' || edge.kind === 'StructuralPart')
        ancestor.set(edge.targetId, edge.sourceId);
      if (edge.kind === 'CallableHasInput') {
        const parameter = records.get(edge.targetId);
        if (parameter?.kind !== 'OperationInput') continue;
        const type =
          parameter.declaredInputTypeId === undefined
            ? undefined
            : records.get(parameter.declaredInputTypeId);
        const signatures = inputs.get(edge.sourceId) ?? [];
        signatures.push(
          CanonicalIdentity.tuple([parameter.inputName ?? null, type?.descriptiveName ?? null]),
        );
        inputs.set(edge.sourceId, signatures);
      }
    }
    const revision = records.get(snapshot.sourceRevisionId);
    if (revision?.kind !== 'SourceRevision')
      throw new SirIntegrityError(snapshot.snapshotId, 'Comparison has no primary revision');
    const declarations: RevisionDeclaration[] = [];
    for (const record of snapshot.records) {
      if (record.kind !== 'Callable' || record.callableName === undefined) continue;
      const ownerId = ancestor.get(record.id);
      const owner = ownerId === undefined ? undefined : records.get(ownerId);
      if (
        owner?.kind !== 'SourceModule' &&
        owner?.kind !== 'ClassDeclaration' &&
        owner?.kind !== 'InterfaceDeclaration'
      )
        continue;
      const spanId = record.evidenceIds[0];
      const span = spanId === undefined ? undefined : records.get(spanId);
      if (span?.kind !== 'SourceSpan' || span.revisionId !== snapshot.sourceRevisionId) continue;
      const contents = source.get(span.path);
      if (contents === undefined)
        throw new SirIntegrityError(span.id, 'Comparison source is unavailable');
      declarations.push({
        id: record.id,
        path: span.path,
        startByte: span.startByte,
        symbol: CanonicalIdentity.tuple([
          owner.kind,
          owner.kind === 'SourceModule' ? null : (owner.descriptiveName ?? null),
          record.callableName,
        ]),
        signature: CanonicalIdentity.tuple([
          record.callableKind ?? null,
          ...(inputs.get(record.id) ?? []).sort(),
        ]),
        digest: CanonicalIdentity.sha256(contents.subarray(span.startByte, span.endByteExclusive)),
      });
    }
    return {
      snapshotId: snapshot.snapshotId,
      repository: revision.repositoryIdentifier,
      completeness: 'partial',
      records: declarations,
    };
  }
}
