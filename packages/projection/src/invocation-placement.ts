import type { Association, SirRecord } from '@narys/semantic-model';
import type { Scope } from '../contract/generated/model';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';

interface CallablePlacement {
  readonly ownerId: string;
  readonly supportIds: readonly string[];
}

/** Resolves invocation endpoints to a unique displayed architecture responsibility. */
export class InvocationPlacement {
  readonly #candidates: Map<string, Map<string, Set<string>>> = new Map<
    string,
    Map<string, Set<string>>
  >();
  readonly #visible: ReadonlySet<string>;

  public constructor(
    visible: ReadonlySet<string>,
    records: ReadonlyMap<string, SirRecord>,
    associations: Iterable<Association>,
  ) {
    this.#visible = visible;

    const exposures = new Map<string, Association[]>();
    const implementations = [];
    for (const association of associations) {
      const { sourceId, targetId, kind } = association;
      if (kind === AssociationKinds.ImplementedBy) implementations.push(association);
      const owner = records.get(sourceId);
      if (!visible.has(sourceId)) continue;
      if (
        kind === AssociationKinds.StructuralPart &&
        records.get(targetId)?.kind === RecordKinds.Callable
      ) {
        if (
          InvocationPlacement.responsibility(owner) ||
          owner?.kind === RecordKinds.ClassDeclaration ||
          owner?.kind === RecordKinds.InterfaceDeclaration
        ) {
          this.#add(targetId, sourceId, [sourceId, association.id]);
        }
      } else if (
        kind === AssociationKinds.ExposesOperation &&
        InvocationPlacement.responsibility(owner) &&
        records.get(targetId)?.kind === RecordKinds.Operation
      ) {
        const links = exposures.get(targetId) ?? [];
        links.push(association);
        exposures.set(targetId, links);
      }
    }
    for (const { id, sourceId, targetId } of implementations) {
      if (
        records.get(sourceId)?.kind !== RecordKinds.Operation ||
        records.get(targetId)?.kind !== RecordKinds.Callable
      )
        continue;
      if (visible.has(sourceId)) {
        this.#add(targetId, sourceId, [sourceId, id]);
      } else {
        for (const exposure of exposures.get(sourceId) ?? [])
          this.#add(targetId, exposure.sourceId, [exposure.sourceId, exposure.id, sourceId, id]);
      }
    }
  }

  /** Uses responsibility routes in the architecture overview with its member placements. */
  public static supports(scope: Pick<Scope, 'lens' | 'perspective'>): boolean {
    return (
      scope.lens === 'structure' &&
      (scope.perspective === 'architecture' || scope.perspective === 'implementation')
    );
  }

  /** Identifies records that can own architecture responsibilities. */
  public static responsibility(record: SirRecord | undefined): boolean {
    return (
      record?.kind === RecordKinds.System ||
      record?.kind === RecordKinds.Application ||
      record?.kind === RecordKinds.Component
    );
  }

  /** Prefers the exact displayed callable, then a uniquely supported displayed owner. */
  public owner(callable: string): CallablePlacement | undefined {
    if (this.#visible.has(callable)) return { ownerId: callable, supportIds: [] };
    const owners = this.#candidates.get(callable);
    if (owners?.size !== 1) return undefined;
    for (const [ownerId, support] of owners) return { ownerId, supportIds: [...support].sort() };
    return undefined;
  }

  /** Retains competing route premises so replay cannot promote an ambiguous ownership. */
  public premises(callable: string): readonly string[] {
    if (this.#visible.has(callable)) return [];
    return [
      ...new Set([...(this.#candidates.get(callable)?.values() ?? [])].flatMap((ids) => [...ids])),
    ].sort();
  }

  #add(callable: string, owner: string, support: readonly string[]): void {
    const owners = this.#candidates.get(callable) ?? new Map<string, Set<string>>();
    const ids = owners.get(owner) ?? new Set<string>();
    for (const id of support) ids.add(id);
    owners.set(owner, ids);
    this.#candidates.set(callable, owners);
  }
}
