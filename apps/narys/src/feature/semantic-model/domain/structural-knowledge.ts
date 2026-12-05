import type {
  AnalysisRun,
  Association,
  Coverage,
  FactProvenance,
  RecordId,
  Record_SourceRevision,
  SirRecord,
  Snapshot,
} from '../../../../../../docs/sir/executable/generated/model';
import { CanonicalIdentity, type SourceOrigin } from './canonical-identity';
import { sirPins, sirPredicates } from './generated/sir-pins';
import { SirDraft } from './sir-draft';
import { SirIntegrityError } from './sir-integrity-error';
import { SirRdfStatements } from './sir-rdf-statements';

/** Assembles a deterministic producer's software records, associations and explicit coverage. */
export class StructuralKnowledge {
  private static readonly predicates: ReadonlySet<string> = new Set(sirPredicates);
  private readonly records = new Map<RecordId, SirRecord>();
  private readonly relations = new Map<Association['id'], Association>();
  private readonly coverage: Coverage[] = [];
  readonly revision: Record_SourceRevision;

  constructor(
    origin: SourceOrigin,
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

  /** Records the scope and actual completeness established by this producer. */
  assess(coverage: Coverage): void {
    this.coverage.push(coverage);
  }

  /** Builds canonical assertions and provenance directly from the established structural records. */
  assemble(): SirDraft {
    const body = {
      schemaVersion: '0.1.0-draft.3',
      sourceRevisionId: this.revision.id,
      analysisMode: 'repository-static',
      ontology: { ...sirPins, modules: ['software'] },
      records: [...this.records.values()],
      associations: [...this.relations.values()],
      contexts: [],
      coverage: this.coverage,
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
