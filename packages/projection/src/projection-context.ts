import type { AssertionSupport, Context, SirRecord } from '@narys/semantic-model';
import type { ContextSelection } from '../contract/generated/model';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import type { StructureFactSet } from './projection-facts';

/** Supplies applicable canonical facts and the visible subjects of any withheld premises. */
export interface ContextualProjectionKnowledge {
  readonly facts: StructureFactSet;
  readonly withheld: ReadonlySet<string>;
  readonly excludedRecords: ReadonlySet<string>;
}

/** Explains why an explicit context cannot establish an applicable projection. */
export type ProjectionContextFailure =
  'unknown-context' | 'unsupported-context' | 'incompatible-contexts';

/** Reports context eligibility independently of request syntax and source availability. */
export class ProjectionContextError extends Error {
  public constructor(readonly reason: ProjectionContextFailure) {
    super('The selected projection context is unavailable');
    this.name = 'ProjectionContextError';
  }
}

/** Resolves applicable records and evidence within one exact projection context. */
export class ProjectionContextPolicy {
  readonly #contextId: string | undefined;

  private constructor(contextId: string | undefined) {
    this.#contextId = contextId;
  }

  /** Resolves global support or one explicit admitted application-resolution context. */
  public static resolve(
    selection: ContextSelection,
    definitions: readonly Context[],
  ): ProjectionContextPolicy {
    if (selection.kind === 'contextless') return new ProjectionContextPolicy(undefined);
    const [contextId] = selection.ids;
    if (contextId === undefined) throw new ProjectionContextError('unknown-context');
    if (selection.ids.length !== 1) throw new ProjectionContextError('incompatible-contexts');
    const context = definitions.find(({ id }) => id === contextId);
    if (context === undefined) throw new ProjectionContextError('unknown-context');
    if (context.kind !== 'application-resolution')
      throw new ProjectionContextError('unsupported-context');
    return new ProjectionContextPolicy(context.id);
  }

  /** Tests whether a record is global or specific to the effective selection. */
  public allows(record: Pick<SirRecord, 'contextId'>): boolean {
    return record.contextId === undefined || record.contextId === this.#contextId;
  }

  /** Keeps support that is applicable to the selected context. */
  public supports(premises: readonly AssertionSupport[]): readonly AssertionSupport[] {
    return premises.filter((premise) => this.allows(premise));
  }

  /** Excludes records with unproved fields and relationships without applicable support. */
  public knowledge(knowledge: StructureFactSet): ContextualProjectionKnowledge {
    const withheld = new Set<string>();
    const facts = knowledge.provenance.facts.flatMap((fact) => {
      const supports = this.supports(fact.supports);
      if (supports.length > 0) return [{ ...fact, supports }];
      withheld.add(fact.subjectId);
      return [];
    });
    const records = knowledge.records.filter(
      (record) => this.allows(record) && !withheld.has(record.id),
    );
    const available: ReadonlySet<string> = new Set(records.map(({ id }) => id));
    const excludedRecords = new Set(
      knowledge.records.filter(({ id }) => !available.has(id)).map(({ id }) => id),
    );
    for (const record of records) {
      if (
        record.kind === RecordKinds.CallSite &&
        record.applicableBindingIds.some((id) => excludedRecords.has(id))
      )
        withheld.add(record.id);
    }
    const associationSupports = new Map(
      knowledge.provenance.associations.map((assertion) => [
        assertion.associationId,
        this.supports(assertion.supports),
      ]),
    );
    const associations = knowledge.associations.filter(({ id, sourceId, targetId }) => {
      if (
        available.has(sourceId) &&
        available.has(targetId) &&
        (associationSupports.get(id)?.length ?? 0) > 0
      )
        return true;
      withheld.add(sourceId);
      withheld.add(targetId);
      return false;
    });
    const coverage = knowledge.coverage.filter(({ subjectId, gapIds }) => {
      if (available.has(subjectId) && gapIds.every((id) => available.has(id))) return true;
      withheld.add(subjectId);
      return false;
    });
    return {
      facts: {
        records,
        associations,
        coverage,
        provenance: {
          facts: facts.filter(({ subjectId }) => available.has(subjectId)),
          associations: associations.map(({ id }) => ({
            associationId: id,
            supports: associationSupports.get(id) ?? [],
          })),
          runs: knowledge.provenance.runs,
        },
      },
      withheld,
      excludedRecords,
    };
  }
}
