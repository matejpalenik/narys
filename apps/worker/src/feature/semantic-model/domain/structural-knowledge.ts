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
} from '@narys/semantic-model';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import {
  sirPins,
  sirPredicates,
  sirSchemaVersion,
} from '@narys/semantic-model/domain/generated/sir-pins';
import { OntologySelection, type OntologyModule } from './ontology-selection';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { SirIntegrityError } from '@narys/semantic-model/domain/sir-integrity-error';
import { SirRdfStatements } from '@narys/semantic-model/domain/sir-rdf-statements';
import { RecordKinds } from '@narys/semantic-model/vocabulary';

type AssociationEndpoints = {
  [Kind in Association['kind']]: Omit<Extract<Association, { kind: Kind }>, 'id'>;
}[Association['kind']];

/** Assembles a deterministic producer's software records, associations and explicit coverage. */
export class StructuralKnowledge {
  static readonly #predicates: ReadonlySet<string> = new Set(sirPredicates);
  readonly #records: Map<RecordId, SirRecord> = new Map<RecordId, SirRecord>();
  readonly #relations: Map<Association['id'], Association> = new Map();
  readonly #contexts: Map<string, Context> = new Map<string, Context>();
  readonly #coverage: Map<string, Coverage> = new Map<string, Coverage>();
  readonly #modules: Set<OntologyModule> = new Set(['software']);
  public readonly revision: Record_SourceRevision;
  readonly #origin: SourceOrigin;
  readonly #run: AnalysisRun;

  public constructor(origin: SourceOrigin, run: AnalysisRun) {
    this.#origin = origin;
    this.#run = run;

    const identity = CanonicalIdentity.revisionKey(origin);
    this.revision = {
      kind: RecordKinds.SourceRevision,
      id: CanonicalIdentity.recordId<typeof RecordKinds.SourceRevision>(origin, identity),
      identity,
      repositoryIdentifier: origin.repository,
      revisionIdentifier: origin.revision,
      evidenceIds: [],
    };
    this.establish(this.revision);
  }

  /** Reuses an identical record while rejecting competing data for the same canonical identity. */
  public establish(record: SirRecord): void {
    const existing = this.#records.get(record.id);
    if (
      existing !== undefined &&
      CanonicalIdentity.serialize(existing) !== CanonicalIdentity.serialize(record)
    ) {
      throw new SirIntegrityError(record.id, 'Conflicting deterministic record data');
    }
    this.#records.set(record.id, record);
  }

  /** Resolves a record that this producer has established in any compiler program. */
  public find(id: RecordId): SirRecord | undefined {
    return this.#records.get(id);
  }

  /** Reuses one ordinary association for its predicate and canonical endpoints. */
  public associate(association: Association): void {
    this.#relations.set(association.id, association);
  }

  /** Establishes a registered relationship from its typed endpoints. */
  public relate(relation: AssociationEndpoints): void {
    this.associate({
      ...relation,
      id: CanonicalIdentity.associationId(relation.kind, relation.sourceId, relation.targetId),
    });
  }

  /** Records the source context that qualifies an established binding. */
  public resolveIn(context: Context): void {
    this.#contexts.set(context.id, context);
  }

  /** Records the scope and actual completeness established by this producer. */
  public assess(coverage: Coverage): void {
    const key = CanonicalIdentity.tuple([coverage.subjectId, coverage.analysis]);
    const existing = this.#coverage.get(key);
    if (
      existing !== undefined &&
      CanonicalIdentity.serialize(existing) !== CanonicalIdentity.serialize(coverage)
    )
      throw new SirIntegrityError(coverage.subjectId, 'Conflicting deterministic coverage');
    this.#coverage.set(key, coverage);
  }

  /** Records a verified limitation as a source-backed gap for the assessed subject. */
  public discloseCoverageGap(
    subjectId: Coverage['subjectId'],
    analysis: Coverage['analysis'],
    reason: string,
    evidenceIds: readonly RecordId<typeof RecordKinds.SourceSpan>[],
  ): void {
    const identity = {
      policy: 'contextual-finding' as const,
      key: CanonicalIdentity.tuple([subjectId, analysis, reason]),
    };
    const id = CanonicalIdentity.recordId<typeof RecordKinds.AnalysisGap>(this.#origin, identity);
    this.establish({ kind: RecordKinds.AnalysisGap, id, identity, subjectId, reason, evidenceIds });
    this.assess({ subjectId, analysis, status: 'partial', gapIds: [id] });
  }

  /** Includes a specialist ontology with facts established by this deterministic producer. */
  public useOntology(module: OntologyModule): void {
    this.#modules.add(module);
  }

  /** Builds canonical assertions and provenance directly from the established structural records. */
  public assemble(): SirDraft {
    const body = {
      schemaVersion: sirSchemaVersion,
      sourceRevisionId: this.revision.id,
      analysisMode: 'repository-static',
      ontology: {
        ...sirPins,
        modules: OntologySelection.closureFor(this.#modules).validationModules,
      },
      records: [...this.#records.values()],
      associations: [...this.#relations.values()],
      contexts: [...this.#contexts.values()],
      coverage: [...this.#coverage.values()],
      provenance: { runs: [this.#run], facts: [], associations: [] },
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
      if (!StructuralKnowledge.#isRegistered(predicate))
        throw new SirIntegrityError(statement.subject, 'Unregistered assertion predicate');
      return [
        {
          subjectId: record.id,
          predicateIri: predicate,
          object: statement.object,
          supports: [
            {
              runId: this.#run.id,
              basis: 'deterministic' as const,
              evidenceIds: record.evidenceIds,
              ...(record.contextId === undefined ? {} : { contextId: record.contextId }),
            },
          ],
        },
      ];
    });
    const provenance = {
      runs: [this.#run],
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
              runId: this.#run.id,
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

  static #isRegistered(predicate: string): predicate is FactProvenance['predicateIri'] {
    return StructuralKnowledge.#predicates.has(predicate);
  }
}
