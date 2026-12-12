import type {
  AssertionSupport,
  RecordId,
  Record_SourceSpan,
  SirRecord,
  Snapshot,
} from '@narys/semantic-model';
import {
  architectureKinds,
  architecturePredicates,
  type ArchitectureKind,
  type ArchitectureObservation,
  type ArchitecturePredicate,
  type ArchitectureRevision,
} from '@narys/semantic-model/domain/architecture-comparison';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { AssociationKinds, ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';
import type { RevisionDeclaration } from './revision-comparison';

type ArchitectureRecord = Extract<SirRecord, { kind: ArchitectureKind }>;
interface ContextlessArchitectureFacts {
  readonly records: ReadonlyMap<RecordId, SirRecord>;
  readonly associations: Snapshot['associations'];
  readonly supports: ReadonlyMap<
    Snapshot['associations'][number]['id'],
    readonly AssertionSupport[]
  >;
}
const kinds: ReadonlySet<string> = new Set(architectureKinds);
const predicates: ReadonlySet<string> = new Set(architecturePredicates);

/** Freezes comparison observations from the admitted snapshot and checked source in the worker. */
export class SirArchitectureRevision {
  /** Selects globally applicable declaration, membership and relationship premises. */
  public static contextlessFacts(snapshot: Snapshot): ContextlessArchitectureFacts {
    const withheld = new Set(
      snapshot.provenance.facts.flatMap(({ subjectId, supports }) =>
        supports.some(({ contextId }) => contextId === undefined) ? [] : [subjectId],
      ),
    );
    const records = new Map<RecordId, SirRecord>(
      snapshot.records.flatMap((record) =>
        record.contextId === undefined && !withheld.has(record.id) ? [[record.id, record]] : [],
      ),
    );
    const supports = new Map(
      snapshot.provenance.associations.map(({ associationId, supports }) => [
        associationId,
        supports.filter(({ contextId }) => contextId === undefined),
      ]),
    );
    const associations = snapshot.associations.filter(
      ({ id, sourceId, targetId }) =>
        records.has(sourceId) && records.has(targetId) && (supports.get(id)?.length ?? 0) > 0,
    );
    return { records, associations, supports };
  }

  public static collect(
    snapshot: Snapshot,
    source: ReadonlyMap<string, Uint8Array>,
    repository: string,
    revision: string,
    declarations: readonly RevisionDeclaration[],
    facts: ContextlessArchitectureFacts,
  ): ArchitectureRevision {
    const { records, associations, supports } = facts;
    const declarationsById = new Map(declarations.map((record) => [record.id, record]));
    const contract = new Map<RecordId, string[]>();
    const declaredTypes = new Set<RecordId>();
    for (const { id, kind, sourceId, targetId } of associations) {
      const eligible = supports.get(id) ?? [];
      const source = records.get(sourceId);
      const target = records.get(targetId);
      if (target === undefined || source === undefined) continue;
      if (
        kind === AssociationKinds.Declares &&
        source.kind === RecordKinds.SourceModule &&
        target.identity.policy === 'source-declaration' &&
        eligible.some(({ basis }) => basis === 'deterministic')
      )
        declaredTypes.add(targetId);
      if (
        ((kind === AssociationKinds.CallableHasOutcome ||
          kind === AssociationKinds.OperationHasOutcome) &&
          target.kind === RecordKinds.DeclaredOutcome) ||
        (kind === AssociationKinds.StructuralPart &&
          (source.kind === RecordKinds.ClassDeclaration ||
            source.kind === RecordKinds.InterfaceDeclaration) &&
          target.kind === RecordKinds.Callable)
      ) {
        const entries = contract.get(sourceId) ?? [];
        entries.push(
          CanonicalIdentity.tuple([
            kind,
            target.descriptiveName ?? null,
            declarationsById.get(targetId)?.signature ?? null,
          ]),
        );
        contract.set(sourceId, entries);
      }
    }
    const subjects = [...records.values()].flatMap((record) => {
      if (!SirArchitectureRevision.#isArchitectureRecord(record)) return [];
      const evidence = record.evidenceIds
        .flatMap((id) => {
          const span = records.get(id);
          return span?.kind === RecordKinds.SourceSpan &&
            span.revisionId === snapshot.sourceRevisionId
            ? [span]
            : [];
        })
        .sort(SirArchitectureRevision.#byLocation);
      return [
        SirArchitectureRevision.#observe(
          record,
          evidence,
          source,
          declarationsById.get(record.id),
          declaredTypes.has(record.id),
          contract.get(record.id) ?? [],
        ),
      ];
    });
    const visible = new Set(subjects.map(({ id }) => id));
    const relationships = associations.flatMap(({ id, kind, sourceId, targetId }) => {
      const applicable = supports.get(id) ?? [];
      if (
        !SirArchitectureRevision.#isPredicate(kind) ||
        applicable.length === 0 ||
        !visible.has(sourceId) ||
        !visible.has(targetId)
      )
        return [];
      return [
        {
          id,
          kind,
          sourceId,
          targetId,
          evidenceIds: [...new Set(applicable.flatMap(({ evidenceIds }) => evidenceIds))].sort(),
        },
      ];
    });
    const producerVersions = [
      ...new Set(
        snapshot.provenance.runs.map(({ producer, producerVersion }) =>
          CanonicalIdentity.tuple([producer, producerVersion]),
        ),
      ),
    ].sort();
    const structureComplete =
      records.size === snapshot.records.length &&
      snapshot.contexts.length === 0 &&
      snapshot.coverage.some(
        ({ subjectId, analysis, status }) =>
          subjectId === snapshot.sourceRevisionId &&
          analysis === 'structure' &&
          status === 'complete',
      );
    return {
      snapshotId: snapshot.snapshotId,
      repository,
      revision,
      compatibility: CanonicalIdentity.sha256(
        CanonicalIdentity.serialize(
          [
            snapshot.schemaVersion,
            snapshot.ontology.federationSha256,
            snapshot.analysisMode,
            producerVersions,
          ],
          'preserve',
        ),
      ),
      scopeId: snapshot.sourceRevisionId,
      subjects,
      relationships,
      completeKinds: structureComplete ? [RecordKinds.SourceModule] : [],
      completePredicates: [],
    };
  }

  static #observe(
    record: ArchitectureRecord,
    evidence: readonly Record_SourceSpan[],
    source: ReadonlyMap<string, Uint8Array>,
    declaration?: RevisionDeclaration,
    declaredType = false,
    contract: readonly string[] = [],
  ): ArchitectureObservation {
    const first = evidence[0];
    const fingerprints = evidence.map(({ path, startByte, endByteExclusive }) => {
      const bytes = source.get(path);
      if (bytes === undefined) throw new Error('Admitted comparison source is unavailable');
      return CanonicalIdentity.sha256(bytes.subarray(startByte, endByteExclusive));
    });
    const sourceDigest =
      declaration?.digest ??
      (fingerprints.length > 0
        ? CanonicalIdentity.sha256(CanonicalIdentity.serialize(fingerprints, 'preserve'))
        : undefined);
    const label = record.descriptiveName?.trim() || record.kind;
    const anchor =
      first === undefined
        ? undefined
        : declaration !== undefined
          ? {
              path: declaration.path,
              symbol: CanonicalIdentity.tuple([declaration.symbol, declaration.signature]),
              rule: 'declaration' as const,
            }
          : record.kind === RecordKinds.SourceModule
            ? { path: first.path, symbol: 'source-module', rule: 'declaration' as const }
            : declaredType &&
                record.descriptiveName !== undefined &&
                (record.kind === RecordKinds.ClassDeclaration ||
                  record.kind === RecordKinds.InterfaceDeclaration ||
                  record.kind === RecordKinds.TypeDeclaration)
              ? { path: first.path, symbol: record.descriptiveName, rule: 'declaration' as const }
              : sourceDigest !== undefined
                ? {
                    path: first.path,
                    symbol: sourceDigest,
                    rule: 'source-anchored-role' as const,
                  }
                : undefined;
    const shape = CanonicalIdentity.sha256(
      CanonicalIdentity.serialize({
        kind: record.kind,
        label: record.kind === RecordKinds.SourceModule ? null : label,
        facets: [
          ...new Set(('facets' in record ? (record.facets ?? []) : []).map(({ kind }) => kind)),
        ].sort(),
        description: 'semanticDescription' in record ? (record.semanticDescription ?? null) : null,
        callable: declaration?.signature ?? null,
        contract: [...new Set(contract)].sort(),
        http:
          record.kind === RecordKinds.Operation
            ? {
                method: record.extensions?.[ExtensionFields.Backend.HttpMethod] ?? [],
                path: record.extensions?.[ExtensionFields.Backend.MountedPathTemplate] ?? [],
              }
            : null,
      }),
    );
    return {
      id: record.id,
      kind: record.kind,
      label,
      ...(anchor === undefined ? {} : { anchor }),
      shape,
      ...(sourceDigest === undefined ? {} : { source: sourceDigest }),
      evidenceIds: evidence.map(({ id }) => id),
    };
  }

  static #isArchitectureRecord(record: SirRecord): record is ArchitectureRecord {
    return kinds.has(record.kind);
  }

  static #isPredicate(kind: string): kind is ArchitecturePredicate {
    return predicates.has(kind);
  }

  static #byLocation(this: void, left: Record_SourceSpan, right: Record_SourceSpan): number {
    return (
      (left.path < right.path ? -1 : Number(left.path > right.path)) ||
      left.startByte - right.startByte ||
      left.endByteExclusive - right.endByteExclusive ||
      (left.id < right.id ? -1 : Number(left.id > right.id))
    );
  }
}
