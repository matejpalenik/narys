import type {
  AnalysisRun,
  Association,
  Context,
  Coverage,
  FactProvenance,
  RecordId,
  Record_SourceRevision,
  SirRecord,
  Snapshot,
} from '@narys/sir';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/workspace/semantic-model/domain/canonical-identity';
import {
  sirPins,
  sirPredicates,
  sirSchemaVersion,
} from '@narys/workspace/semantic-model/domain/generated/sir-pins';
import { OntologySelection, type OntologyModule } from './ontology-selection';
import { SirDraft } from '@narys/workspace/semantic-model/domain/sir-draft';
import { SirIntegrityError } from '@narys/workspace/semantic-model/domain/sir-integrity-error';
import { SirRdfStatements } from '@narys/workspace/semantic-model/domain/sir-rdf-statements';

type AssociationEndpoints = {
  [Kind in Association['kind']]: Omit<Extract<Association, { kind: Kind }>, 'id'>;
}[Association['kind']];

/** Assembles a deterministic producer's software records, associations and explicit coverage. */
export class StructuralKnowledge {
  private static readonly predicates: ReadonlySet<string> = new Set(sirPredicates);
  private readonly records = new Map<RecordId, SirRecord>();
  private readonly relations = new Map<Association['id'], Association>();
  private readonly contexts = new Map<string, Context>();
  private readonly coverage = new Map<string, Coverage>();
  private readonly modules = new Set<OntologyModule>(['software']);
  readonly revision: Record_SourceRevision;

  constructor(
    private readonly origin: SourceOrigin,
    private readonly run: AnalysisRun,
  ) {
    const identity = CanonicalIdentity.revisionKey(origin);
    this.revision = {
      kind: 'SourceRevision',
      id: CanonicalIdentity.recordId<'SourceRevision'>(origin, identity),
      identity,
      repositoryIdentifier: origin.repository,
      revisionIdentifier: origin.revision,
      evidenceIds: [],
    };
    this.establish(this.revision);
  }

  /** Reuses an identical record while rejecting competing data for the same canonical identity. */
  establish(record: SirRecord): void {
    const existing = this.records.get(record.id);
    if (
      existing !== undefined &&
      CanonicalIdentity.serialize(existing) !== CanonicalIdentity.serialize(record)
    ) {
      throw new SirIntegrityError(record.id, 'Conflicting deterministic record data');
    }
    this.records.set(record.id, record);
  }

  /** Resolves a record that this producer has established in any compiler program. */
  find(id: RecordId): SirRecord | undefined {
    return this.records.get(id);
  }

  /** Reuses one ordinary association for its predicate and canonical endpoints. */
  associate(association: Association): void {
    this.relations.set(association.id, association);
  }

  /** Establishes a registered relationship from its typed endpoints. */
  relate(relation: AssociationEndpoints): void {
    this.associate({
      ...relation,
      id: CanonicalIdentity.associationId(relation.kind, relation.sourceId, relation.targetId),
    });
  }

  /** Records the source context that qualifies an established binding. */
  resolveIn(context: Context): void {
    this.contexts.set(context.id, context);
  }

  /** Records the scope and actual completeness established by this producer. */
  assess(coverage: Coverage): void {
    const key = CanonicalIdentity.tuple([coverage.subjectId, coverage.analysis]);
    const existing = this.coverage.get(key);
    if (
      existing !== undefined &&
      CanonicalIdentity.serialize(existing) !== CanonicalIdentity.serialize(coverage)
    )
      throw new SirIntegrityError(coverage.subjectId, 'Conflicting deterministic coverage');
    this.coverage.set(key, coverage);
  }

  /** Records a verified limitation as a source-backed gap for the assessed subject. */
  discloseCoverageGap(
    subjectId: Coverage['subjectId'],
    analysis: Coverage['analysis'],
    reason: string,
    evidenceIds: readonly RecordId<'SourceSpan'>[],
  ): void {
    const identity = {
      policy: 'contextual-finding' as const,
      key: CanonicalIdentity.tuple([subjectId, analysis, reason]),
    };
    const id = CanonicalIdentity.recordId<'AnalysisGap'>(this.origin, identity);
    this.establish({ kind: 'AnalysisGap', id, identity, subjectId, reason, evidenceIds });
    this.assess({ subjectId, analysis, status: 'partial', gapIds: [id] });
  }

  /** Includes a specialist ontology with facts established by this deterministic producer. */
  useOntology(module: OntologyModule): void {
    this.modules.add(module);
  }

  /** Builds canonical assertions and provenance directly from the established structural records. */
  assemble(): SirDraft {
    const body = {
      schemaVersion: sirSchemaVersion,
      sourceRevisionId: this.revision.id,
      analysisMode: 'repository-static',
      ontology: {
        ...sirPins,
        modules: OntologySelection.closureFor(this.modules).validationModules,
      },
      records: [...this.records.values()],
      associations: [...this.relations.values()],
      contexts: [...this.contexts.values()],
      coverage: [...this.coverage.values()],
      provenance: { runs: [this.run], facts: [], associations: [] },
    } as const satisfies Omit<Snapshot, 'snapshotId'>;
    const seed = { ...body, snapshotId: CanonicalIdentity.snapshotId(body) };
    const ids = new Map<string, SirRecord>(body.records.map((record) => [record.id, record]));
    const associations = new Set(
      body.associations.map((relation) =>
        SirRdfStatements.key(SirRdfStatements.association(relation)),
      ),
    );
    const facts = SirRdfStatements.assertedBy(seed).flatMap((statement) => {
      if (associations.has(SirRdfStatements.key(statement))) return [];
      const record = ids.get(statement.subject);
      if (record === undefined)
        throw new SirIntegrityError(statement.subject, 'Assertion subject was not established');
      const { predicate } = statement;
      if (!StructuralKnowledge.isRegistered(predicate))
        throw new SirIntegrityError(statement.subject, 'Unregistered assertion predicate');
      return [
        {
          subjectId: record.id,
          predicateIri: predicate,
          object: statement.object,
          supports: [
            {
              runId: this.run.id,
              basis: 'deterministic' as const,
              evidenceIds: record.evidenceIds,
              ...(record.contextId === undefined ? {} : { contextId: record.contextId }),
            },
          ],
        },
      ];
    });
    const provenance = {
      runs: [this.run],
      facts,
      associations: body.associations.map((relation) => {
        const evidence = [
          ...(ids.get(relation.sourceId)?.evidenceIds ?? []),
          ...(ids.get(relation.targetId)?.evidenceIds ?? []),
        ];
        return {
          associationId: relation.id,
          supports: [
            {
              runId: this.run.id,
              basis: 'deterministic' as const,
              evidenceIds: [...new Set(evidence)],
            },
          ],
        };
      }),
    };
    const completed = { ...body, provenance };
    return SirDraft.reconstruct({
      ...completed,
      snapshotId: CanonicalIdentity.snapshotId(completed),
    });
  }

  private static isRegistered(predicate: string): predicate is FactProvenance['predicateIri'] {
    return this.predicates.has(predicate);
  }
}
