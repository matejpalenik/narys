import type { RepositoryPath } from '../../domain/identity';
import { ObservationStatus, type StartingMap } from '../../domain/observations';
import { CheckedSourceMap, type SourceMapIdentity } from './checked-source-map';
import type { OwnerDeclaration, SourceRevision } from './source-revision';

/** One unique, same-file declaration shape with an earlier name and a replacement name. */
export interface DeclarationRename {
  readonly before: OwnerDeclaration;
  readonly after: OwnerDeclaration;
}

/** Supplies the context in which earlier graph identities may be carried forward. */
interface DeclarationInterval extends SourceMapIdentity {
  readonly before: SourceRevision;
  readonly after: SourceRevision;
  readonly path: RepositoryPath | undefined;
  readonly priorMap?: StartingMap;
  readonly publishedAfter?: StartingMap;
}

/** Resolves stable declaration identity over exactly one independently checked interval. */
export class DeclarationContinuity {
  private constructor(
    readonly beforeIds: ReadonlyMap<string, string>,
    readonly afterIds: ReadonlyMap<string, string>,
    readonly renames: readonly DeclarationRename[],
    readonly priorKeys: ReadonlySet<string>,
  ) {}

  /** Matches unchanged declarations and unique replacements, then reserves their existing IDs. */
  static check(input: DeclarationInterval): DeclarationContinuity {
    const priorIds = this.publishedIds(input, input.before, input.priorMap);
    const beforeIds = this.allocate(input.before, priorIds);
    const renames = this.renames(input);
    // The original comparison may have omitted a declaration from its focused before map.
    const stableAfter = this.publishedIds(input, input.after, input.publishedAfter);
    const reservedAfter = new Set(stableAfter.values());
    for (const [key, id] of beforeIds) {
      if (input.after.declarations.has(key) && !stableAfter.has(key) && !reservedAfter.has(id))
        stableAfter.set(key, id);
    }
    for (const rename of renames) {
      const existing = beforeIds.get(rename.before.key);
      if (
        existing !== undefined &&
        !stableAfter.has(rename.after.key) &&
        !reservedAfter.has(existing)
      )
        stableAfter.set(rename.after.key, existing);
    }
    return new DeclarationContinuity(
      beforeIds,
      this.allocate(input.after, stableAfter),
      renames,
      new Set(priorIds.keys()),
    );
  }

  private static renames({ before, after, path }: DeclarationInterval): DeclarationRename[] {
    if (!path || !before.valid || !after.valid || before.revision === after.revision) return [];
    const earlier = this.shapes(before, path);
    const current = this.shapes(after, path);
    const result: DeclarationRename[] = [];
    for (const [signature, prior] of earlier) {
      const next = current.get(signature);
      if (prior.length !== 1 || next?.length !== 1) continue;
      const [from] = prior;
      const [to] = next;
      if (
        !from ||
        !to ||
        !from.canPinBody ||
        !to.canPinBody ||
        from.key === to.key ||
        before.declarations.has(to.key) ||
        after.declarations.has(from.key)
      )
        continue;
      result.push({ before: from, after: to });
    }
    return result;
  }

  private static shapes(source: SourceRevision, selected: RepositoryPath) {
    const groups = new Map<string, OwnerDeclaration[]>();
    for (const declaration of source.declarations.values()) {
      const signature = declaration.renameFingerprint;
      if (!signature || !selected.contains(declaration.path)) continue;
      const group = groups.get(signature) ?? [];
      group.push(declaration);
      groups.set(signature, group);
    }
    return groups;
  }

  private static publishedIds(
    { selectedPath, repository, workspaceId }: SourceMapIdentity,
    source: SourceRevision,
    map: StartingMap | undefined,
  ): Map<string, string> {
    if (
      !map ||
      map.commit !== source.revision ||
      map.path !== selectedPath ||
      map.repositoryId !== repository.id ||
      map.workspaceId !== workspaceId
    )
      return new Map();

    const observations = new Map(
      map.observations.map((observation) => [observation.id, observation]),
    );
    const matches = new Map<string, string[]>();
    for (const element of map.elements) {
      const observation = observations.get(element.evidenceClaimId);
      const evidence = observation?.evidence;
      if (
        element.scopeId !== 'root' ||
        !element.name.endsWith('()') ||
        observation?.status !== ObservationStatus.supported ||
        evidence?.revision !== source.revision ||
        evidence.workspaceId !== workspaceId ||
        evidence.scopeId !== element.scopeId ||
        evidence.claimId !== observation.id
      )
        continue;
      const owner = source.owner(evidence.path, element.name.slice(0, -2));
      if (!owner || owner.kind !== element.kind) continue;
      const identities = matches.get(owner.key) ?? [];
      identities.push(element.id);
      matches.set(owner.key, identities);
    }
    return new Map(
      [...matches].flatMap(([key, ids]) =>
        ids.length === 1 && ids[0] ? [[key, ids[0]] as const] : [],
      ),
    );
  }

  private static allocate(source: SourceRevision, resolved: ReadonlyMap<string, string>) {
    const used = new Set(resolved.values());
    const identities = new Map(resolved);
    for (const owner of source.declarations.values()) {
      if (identities.has(owner.key)) continue;
      const initial = CheckedSourceMap.initialOwnerId(owner);
      const id = used.has(initial)
        ? CheckedSourceMap.id('owner', owner.key, source.revision)
        : initial;
      identities.set(owner.key, id);
      used.add(id);
    }
    return identities;
  }
}
