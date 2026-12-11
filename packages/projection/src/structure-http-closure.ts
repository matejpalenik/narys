import type { Association, RecordId, Record_BehaviorPath, SirRecord } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { ProjectionEventBindings } from './projection-event-bindings';
/** Supplies the three exact indexes used by the browser request rule. */
export interface HttpPremiseReader {
  outboundRequests(
    calls: readonly RecordId[],
  ): readonly SirRecord[] | Promise<readonly SirRecord[]>;
  receiverAssessments(
    requests: readonly RecordId[],
  ): readonly SirRecord[] | Promise<readonly SirRecord[]>;
  guardOwners(guards: readonly RecordId[]): readonly SirRecord[] | Promise<readonly SirRecord[]>;
}

interface HttpFactClosure {
  readonly coverageSubjects: Set<RecordId>;
  record(id: string): SirRecord;
  load(ids: readonly RecordId[]): Promise<readonly SirRecord[]>;
  add(records: readonly SirRecord[]): void;
  associationSource(links: readonly Association[]): Promise<readonly RecordId<'SourceSpan'>[]>;
  relations(
    direction: 'in' | 'out',
    endpointIds: readonly RecordId[],
    kinds: readonly Association['kind'][],
    oppositeIds?: readonly RecordId[],
  ): Promise<readonly Association[]>;
}

/** Loads the named browser and registration premises using indexed canonical buckets. */
export class StructureHttpClosure {
  public static async collect(
    scope: HttpFactClosure,
    reader: HttpPremiseReader,
    subjects: readonly RecordId[],
    calls: readonly SirRecord[],
  ): Promise<void> {
    const frontend = subjects.filter((id) => scope.record(id).kind === 'Application');
    const elements = await StructureHttpClosure.#targets(
      scope,
      frontend,
      'frontend.HasInterfaceElement',
    );
    const actions = [
      ...subjects.filter((id) => scope.record(id).kind === 'frontend.UserAction'),
      ...(await StructureHttpClosure.#targets(scope, elements, 'frontend.OffersUserAction')),
    ];
    await StructureHttpClosure.#events(scope, actions);
    const paths = await StructureHttpClosure.#targets(
      scope,
      actions,
      'frontend.HasBrowserBehaviorPath',
    );
    const visiblePaths = await StructureHttpClosure.#paths(scope, paths);
    const requests = await StructureHttpClosure.#targets(
      scope,
      visiblePaths.filter(({ nextPathId }) => nextPathId === undefined).map(({ id }) => id),
      'frontend.CanInitiateOutboundRequest',
    );
    const byCall = await reader.outboundRequests(calls.map(({ id }) => id));
    scope.add(byCall);
    const assessments = (
      await reader.receiverAssessments([...requests, ...byCall.map(({ id }) => id)])
    ).filter((record) => record.kind === 'frontend_backend_bridge.ReceiverAssessment');
    await this.assessments(scope, reader, assessments, subjects);
  }

  static async #events(scope: HttpFactClosure, actions: readonly RecordId[]): Promise<void> {
    const links = await scope.relations('out', actions, ['frontend.HasEventHandlerBinding']);
    const bindings = await scope.load(links.map(({ targetId }) => targetId));
    if (bindings.length === 0) return;
    const offered = await scope.relations('in', actions, ['frontend.OffersUserAction']);
    const participants = await scope.load([
      ...offered.map(({ sourceId }) => sourceId),
      ...bindings.flatMap(ProjectionEventBindings.links),
    ]);
    const owners = await scope.relations(
      'in',
      participants
        .filter(({ kind }) => kind === 'frontend.UserInterfaceElement')
        .map(({ id }) => id),
      ['frontend.HasInterfaceElement'],
    );
    const applications = await scope.load(owners.map(({ sourceId }) => sourceId));
    await scope.load([
      ...[
        ...bindings,
        ...participants,
        ...applications,
        ...actions.map((id) => scope.record(id)),
      ].flatMap(ProjectionEventBindings.sourceIds),
      ...(await scope.associationSource([...links, ...offered, ...owners])),
    ]);
  }

  /** Loads the same route and browser premises for exact workflow-selected assessments. */
  public static async assessments(
    scope: HttpFactClosure,
    reader: HttpPremiseReader,
    assessments: readonly SirRecord[],
    subjects: readonly RecordId[] = [],
  ): Promise<void> {
    if (assessments.length === 0) return;
    scope.add(assessments);
    for (const { id } of assessments) scope.coverageSubjects.add(id);

    const selected = StructureHttpClosure.#ids(
      assessments,
      'frontend_backend_bridge.selectedBrowserPath',
    );
    const browser = await StructureHttpClosure.#paths(scope, selected);
    const actionLinks = await scope.relations('in', selected, ['frontend.HasBrowserBehaviorPath']);
    await scope.load(actionLinks.map(({ sourceId }) => sourceId));
    await StructureHttpClosure.#targets(
      scope,
      browser.filter(({ nextPathId }) => nextPathId === undefined).map(({ id }) => id),
      'frontend.CanInitiateOutboundRequest',
    );
    const guards = browser.flatMap(({ requiredTrueGuardIds, requiredFalseGuardIds }) => [
      ...requiredTrueGuardIds,
      ...requiredFalseGuardIds,
    ]);
    scope.add(await reader.guardOwners(guards));
    const pathRecords = await scope.load([
      ...guards,
      ...browser.flatMap(({ callableId, leadingCallSiteId, selectedBindingIds }) => [
        ...(callableId === undefined ? [] : [callableId]),
        ...(leadingCallSiteId === undefined ? [] : [leadingCallSiteId]),
        ...selectedBindingIds,
      ]),
    ]);
    await scope.load(
      pathRecords.flatMap((record) =>
        record.kind === 'CallSite' ? [record.targetReferenceId] : [],
      ),
    );

    const outbound = await scope.load(
      StructureHttpClosure.#ids(assessments, 'frontend_backend_bridge.assessedRequest'),
    );
    await scope.load([
      ...StructureHttpClosure.#ids(outbound, 'frontend.requestCallSite'),
      ...StructureHttpClosure.#ids(outbound, 'frontend.writtenRequestDestination'),
      ...StructureHttpClosure.#ids(outbound, 'frontend.resolvedRequestDestination'),
    ]);

    const applications = StructureHttpClosure.#ids(
      assessments,
      'frontend_backend_bridge.receivingApplication',
    );
    const operations = StructureHttpClosure.#ids(
      assessments,
      'frontend_backend_bridge.receivingOperation',
    );
    await scope.load(applications);
    const operationLinks = await scope.relations('in', operations, [
      'backend.ExposesHttpOperation',
    ]);
    const registrations = operationLinks.map(({ sourceId }) => sourceId);
    await scope.load(registrations);
    await scope.relations('in', registrations, ['backend.HasRouteRegistration'], applications);
    const displayedExposures = await scope.relations(
      'in',
      operations,
      ['ExposesOperation'],
      subjects,
    );
    await scope.relations(
      'out',
      applications,
      ['StructuralPart'],
      displayedExposures.map(({ sourceId }) => sourceId),
    );
    const handlers = await scope.load(operations);
    const bindings = await scope.load([
      ...StructureHttpClosure.#ids(handlers, 'backend.httpHandlerReference'),
      ...StructureHttpClosure.#ids(handlers, 'backend.httpHandlerBinding'),
    ]);
    await scope.load(
      bindings.flatMap((record) => (record.kind === 'TargetBinding' ? [record.callableId] : [])),
    );
  }

  static async #targets(
    scope: HttpFactClosure,
    sources: readonly RecordId[],
    kind: Association['kind'],
  ): Promise<readonly RecordId[]> {
    const relations = await scope.relations('out', sources, [kind]);
    const ids = relations.map(({ targetId }) => targetId);
    await scope.load(ids);
    return ids;
  }

  static async #paths(
    scope: HttpFactClosure,
    start: readonly RecordId[],
  ): Promise<readonly Record_BehaviorPath[]> {
    const seen = new Map<RecordId, Record_BehaviorPath>();
    let next = start;
    while (next.length > 0) {
      const batch = await scope.load([...new Set(next)]);
      next = batch.flatMap((record) => {
        if (record.kind !== 'BehaviorPath' || seen.has(record.id)) return [];
        seen.set(record.id, record);
        return record.nextPathId === undefined ? [] : [record.nextPathId];
      });
    }
    return [...seen.values()];
  }

  static #ids(records: readonly SirRecord[], property: string): RecordId[] {
    const ids = records.flatMap((record) => {
      if (
        record.kind !== 'frontend_backend_bridge.ReceiverAssessment' &&
        record.kind !== 'frontend.OutboundHttpRequest' &&
        record.kind !== 'Operation'
      )
        return [];
      const extensions: Readonly<Record<string, readonly string[]>> | undefined = record.extensions;
      return extensions?.[property] ?? [];
    });
    return [...new Set(ids)].map((id) => CanonicalIdentity.decodeRecordId(id));
  }
}
