import type {
  Cleanup,
  Record_ControlFlowTransition,
  RecordId,
  SirRecord,
} from '@narys/semantic-model';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import { CanonicalIdentity } from './canonical-identity';
import { SirIntegrityError } from './sir-integrity-error';

/** Enforces the same-callable ownership and qualified transition rules for executable SIR. */
export class SirControlFlow {
  /** Checks whether the record is a proper descendant of the canonical executable region. */
  public static contains(
    records: ReadonlyMap<string, SirRecord>,
    region: string,
    member: string,
  ): boolean {
    const visited = new Set([member]);
    let node = records.get(member);
    while (node !== undefined && 'placement' in node && node.placement?.kind === 'child') {
      const { parentId } = node.placement;
      if (visited.has(parentId)) return false;
      if (parentId === region) return true;
      visited.add(parentId);
      node = records.get(parentId);
    }
    return false;
  }
  readonly #records: ReadonlyMap<RecordId, SirRecord>;

  public constructor(records: ReadonlyMap<RecordId, SirRecord>) {
    this.#records = records;
  }

  /** Validates placed occurrences, control endpoints, guards, and pending completions. */
  public verify(): void {
    const cleanupEntries = new Set<string>();
    const roots = new Set<RecordId>();
    const children = new Map<RecordId, Set<number>>();
    for (const record of this.#records.values()) {
      if (
        record.kind === RecordKinds.ControlFlowTransition &&
        record.transitionKind === 'finally-enter' &&
        record.cleanup !== undefined
      ) {
        cleanupEntries.add(this.#completionKey(record.ownerId, record.cleanup));
      }
    }
    for (const record of this.#records.values()) {
      if (
        'ownerId' in record &&
        record.ownerId !== undefined &&
        this.#records.get(record.ownerId)?.kind !== RecordKinds.Callable
      ) {
        throw new SirIntegrityError(record.id, 'Executable knowledge requires a callable owner');
      }
      if ('placement' in record && record.placement !== undefined) {
        const owner = record.ownerId;
        if (owner === undefined)
          throw new SirIntegrityError(record.id, 'Placed behaviour requires an owner');
        if (record.placement.kind === 'root') {
          if (roots.has(owner)) throw new SirIntegrityError(record.id, 'Duplicate callable body');
          roots.add(owner);
        } else {
          const { parentId, sourceOrder } = record.placement;
          if (this.#ownerOf(parentId) !== owner)
            throw new SirIntegrityError(
              record.id,
              'Behavioural containment crosses callable owners',
            );
          const occupied = children.get(parentId) ?? new Set<number>();
          if (occupied.has(sourceOrder))
            throw new SirIntegrityError(record.id, 'Duplicate sibling source order');
          occupied.add(sourceOrder);
          children.set(parentId, occupied);
        }
      }
      if (
        record.kind === RecordKinds.ControlPoint &&
        this.#ownerOf(record.regionId) !== record.ownerId
      ) {
        throw new SirIntegrityError(record.id, 'Control point crosses callable owners');
      }
      if (record.kind === RecordKinds.ControlFlowTransition)
        this.#verifyTransition(record, cleanupEntries);
    }
  }

  #verifyTransition(record: Record_ControlFlowTransition, entries: ReadonlySet<string>): void {
    if (
      this.#ownerOf(record.sourceId) !== record.ownerId ||
      this.#ownerOf(record.targetId) !== record.ownerId
    ) {
      throw new SirIntegrityError(record.id, 'Control flow crosses callable owners');
    }
    const { transitionKind, cleanup, guardId, caseExpression } = record;
    if (
      (transitionKind === 'true' || transitionKind === 'false') &&
      (guardId === undefined || this.#records.get(guardId)?.kind !== RecordKinds.GuardCondition)
    ) {
      throw new SirIntegrityError(record.id, 'Conditional flow requires a canonical guard');
    }
    if (transitionKind === 'case' && !caseExpression?.trim()) {
      throw new SirIntegrityError(record.id, 'Case transition requires a written expression');
    }
    const isCleanup = transitionKind === 'finally-enter' || transitionKind === 'finally-resume';
    if (isCleanup !== (cleanup !== undefined)) {
      throw new SirIntegrityError(record.id, 'Cleanup requires an explicit completion and token');
    }
    if (cleanup === undefined) return;
    const boundary = this.#records.get(cleanup.boundaryId);
    if (boundary?.kind !== RecordKinds.ExceptionBoundary || boundary.ownerId !== record.ownerId) {
      throw new SirIntegrityError(record.id, 'Cleanup requires a boundary in the same callable');
    }
    if (
      transitionKind === 'finally-resume' &&
      !entries.has(this.#completionKey(record.ownerId, cleanup))
    ) {
      throw new SirIntegrityError(record.id, 'Cleanup resume has no corresponding entry');
    }
  }

  #ownerOf(id: RecordId): RecordId<typeof RecordKinds.Callable> | undefined {
    const record = this.#records.get(id);
    return record !== undefined && 'ownerId' in record ? record.ownerId : undefined;
  }

  #completionKey(owner: RecordId, cleanup: Cleanup): string {
    return CanonicalIdentity.tuple([
      owner,
      cleanup.boundaryId,
      cleanup.completionKind,
      cleanup.token,
    ]);
  }
}
