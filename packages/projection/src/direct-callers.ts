import type { Context, RecordId, SnapshotId } from '@narys/semantic-model';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';
import type { ContextSelection, RelationContribution } from '../contract/generated/model';
import pins from '../contract/scoped/generated/policy-pins.json';
import { ProjectionContextError, ProjectionContextPolicy } from './projection-context';
import { ProjectionKeys } from './projection-keys';
import { ProjectionRelations } from './projection-relations';
import {
  StructureClosure,
  StructureReadError,
  type StructureFactSet,
  type StructureFactsReader,
  type StructureReadControl,
  type StructureReadResult,
} from './structural-projection-read';

/** Selects a canonical callable in one authorized snapshot and analysis context. */
export interface DirectCallerQuery {
  readonly snapshotId: SnapshotId;
  readonly context: ContextSelection;
  readonly targetId: RecordId;
}

interface Site {
  readonly id: RecordId<'CallSite'>;
  readonly evidenceIds: readonly RecordId<'SourceSpan'>[];
  readonly contributions: readonly RelationContribution[];
}

interface Caller {
  readonly id: RecordId<'Callable'>;
  readonly name: string;
  readonly operations: readonly { readonly id: string; readonly supportId: string }[];
  readonly sites: readonly Site[];
}

/** Known, direct static relationships only. A site can support multiple binding levels. */
export interface DirectCallerResult extends DirectCallerQuery {
  readonly scopeId: string;
  readonly name: string;
  readonly callers: readonly Caller[];
}

/** Reverse index over the same witnessed invocations used by forward architecture scenes. */
export class DirectCallers {
  private constructor() {}

  /** Resolves a complete admitted snapshot or a checked offline fixture. */
  public static project(
    snapshot: ReadableSirSnapshot,
    query: DirectCallerQuery,
  ): DirectCallerResult {
    if (snapshot.snapshotId !== query.snapshotId) throw new StructureReadError('unavailable');
    if (snapshot.schemaVersion !== '0.1.0-draft.4') throw new StructureReadError('outside-pilot');
    return this.#derive(query, snapshot, snapshot.contexts);
  }

  /** Requires a complete candidate bucket. Work limits and missing indexes never mean zero. */
  public static async read(
    reader: StructureFactsReader,
    query: DirectCallerQuery,
    control: StructureReadControl,
  ): Promise<StructureReadResult<DirectCallerResult>> {
    try {
      control.charge('items', 1);
      if (reader.snapshot.snapshotId !== query.snapshotId)
        return { kind: 'failed', reason: 'unavailable' };
      if (reader.snapshot.schemaVersion !== '0.1.0-draft.4' || !reader.incomingCalls)
        return { kind: 'failed', reason: 'outside-pilot' };
      const { context, targetId } = query;
      const contexts = context.kind === 'selected' ? await reader.contexts(context.ids) : [];
      ProjectionContextPolicy.resolve(context, contexts);
      const scope = new StructureClosure(reader, control);
      const [target] = await reader.records([targetId]);
      if (target?.id !== targetId || target.kind !== RecordKinds.Callable)
        return { kind: 'failed', reason: 'invalid-selection' };
      scope.add([target]);
      const calls = await reader.incomingCalls(targetId);
      const owners = [
        ...new Set(
          calls.flatMap((call) =>
            call.kind === RecordKinds.CallSite && call.callerId ? [call.callerId] : [],
          ),
        ),
      ];
      await scope.load(owners);
      await scope.invocationPremises(calls);
      const implementations = await scope.relations('in', owners, [AssociationKinds.ImplementedBy]);
      await scope.load(implementations.map((link) => link.sourceId));
      const provenance = await reader.provenance({
        subjectIds: [...scope.records.keys()].sort(),
        associationIds: [...scope.associations.keys()].sort(),
      });
      control.charge('items', provenance.facts.length + provenance.associations.length);
      const value = this.#derive(
        query,
        { ...scope.navigationInput(), coverage: [], provenance },
        contexts,
      );
      control.charge('items', value.callers.length);
      return { kind: 'ready', value };
    } catch (error) {
      if (error instanceof StructureReadError || error instanceof ProjectionContextError)
        return { kind: 'failed', reason: error.reason };
      throw error;
    }
  }

  static #derive(
    query: DirectCallerQuery,
    input: StructureFactSet,
    contexts: readonly Context[],
  ): DirectCallerResult {
    const { targetId, context, snapshotId } = query;
    const { facts } = ProjectionContextPolicy.resolve(context, contexts).knowledge(input);
    const knowledge = ProjectionRelations.knowledge(
      new Map(facts.records.map((record) => [record.id, record])),
      facts.provenance.facts,
      facts.provenance.associations,
    );
    const { records, bases } = knowledge;
    const target = records.get(targetId);
    if (target?.kind !== RecordKinds.Callable || !bases(targetId).length)
      throw new StructureReadError('invalid-selection');

    const sites = new Map<RecordId<'Callable'>, Site[]>();
    for (const call of facts.records) {
      if (call.kind !== RecordKinds.CallSite || !call.callerId || !call.evidenceIds.length)
        continue;
      const contributions = ProjectionRelations.invocations(call, knowledge, (caller) =>
        caller === targetId ? 'internal' : 'incoming',
      ).filter((c) => c.targetId === targetId);
      if (!contributions.length) continue;
      const group = sites.get(call.callerId) ?? [];
      group.push({ id: call.id, evidenceIds: call.evidenceIds.toSorted(), contributions });
      sites.set(call.callerId, group);
    }
    const aliases = new Map<string, { id: string; supportId: string }[]>();
    for (const link of facts.associations) {
      if (
        link.kind !== AssociationKinds.ImplementedBy ||
        !sites.has(link.targetId) ||
        records.get(link.sourceId)?.kind !== RecordKinds.Operation ||
        !bases(link.sourceId).length ||
        !bases(link.id).length
      )
        continue;
      const group = aliases.get(link.targetId) ?? [];
      group.push({ id: link.sourceId, supportId: link.id });
      aliases.set(link.targetId, group);
    }
    const callers = [...sites.keys()].sort().map((id) => {
      const caller = records.get(id);
      if (caller?.kind !== RecordKinds.Callable) throw new StructureReadError('unavailable');
      return {
        id,
        name: caller.callableName ?? caller.descriptiveName ?? caller.kind,
        operations: (aliases.get(id) ?? []).sort((a, b) => a.id.localeCompare(b.id)),
        sites: (sites.get(id) ?? []).sort((a, b) => a.id.localeCompare(b.id)),
      };
    });
    return {
      snapshotId,
      context,
      targetId,
      name: target.callableName ?? target.descriptiveName ?? target.kind,
      scopeId: ProjectionKeys.key('scope', [
        'direct-callers/1',
        pins.policyDigest,
        snapshotId,
        context,
        targetId,
      ]),
      callers,
    };
  }
}
