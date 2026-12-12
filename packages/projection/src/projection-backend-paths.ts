import type { Association, Record_BehaviorPath, RecordId, SirRecord } from '@narys/semantic-model';
import { AssociationKinds, ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';
import type { RelationshipKnowledge } from './projection-relations';

const pathPremises = new Set<Association['kind']>([
  AssociationKinds.Backend.HasRouteRegistration,
  AssociationKinds.Backend.RegistersRoute,
  AssociationKinds.Backend.ExposesHttpOperation,
  AssociationKinds.Backend.HasBehaviorPath,
]);

type HandlerScope = Extract<
  SirRecord,
  {
    kind:
      | typeof RecordKinds.Operation
      | typeof RecordKinds.Backend.RouteRegistration
      | typeof RecordKinds.Backend.RouteDeclaration;
  }
>;
interface BackendMount {
  readonly applicationId: string;
  readonly registrationId: RecordId<typeof RecordKinds.Backend.RouteRegistration>;
  readonly premises: readonly string[];
  readonly handlerScopes: readonly HandlerScope[];
}

interface CheckedBackendStep {
  readonly step: Record_BehaviorPath;
  readonly applicationId: string;
  readonly registrationId: RecordId<typeof RecordKinds.Backend.RouteRegistration>;
  readonly premises: readonly string[];
  readonly qualifiers: readonly string[];
  readonly implementation: RecordId<typeof RecordKinds.TargetBinding> | undefined;
}

/** Verifies the mounted HTTP entry and each selected call in a canonical backend path. */
export class ProjectionBackendPaths {
  readonly #incoming: Map<string, Association[]> = new Map<string, Association[]>();
  readonly #outgoing: Map<string, Association[]> = new Map<string, Association[]>();
  readonly #knowledge: RelationshipKnowledge;
  readonly #excludedDeclarations: ReadonlySet<string> | undefined;

  public constructor(
    knowledge: RelationshipKnowledge,
    associations: readonly Association[],
    excludedDeclarations?: ReadonlySet<string>,
  ) {
    this.#knowledge = knowledge;
    this.#excludedDeclarations = excludedDeclarations;

    for (const link of associations) {
      if (!pathPremises.has(link.kind)) continue;
      this.#add(this.#incoming, link.targetId, link);
      this.#add(this.#outgoing, link.sourceId, link);
    }
  }

  /** Distinguishes optional declarations from concrete bindings withheld by the context. */
  public static excludedDeclarations(
    records: readonly SirRecord[],
    excluded: ReadonlySet<string> | undefined,
  ): ReadonlySet<string> | undefined {
    if (excluded === undefined || excluded.size === 0) return undefined;
    return new Set(
      records.flatMap((record) =>
        record.kind === RecordKinds.TargetBinding &&
        record.bindingLevel === 'declared' &&
        excluded.has(record.id)
          ? [record.id]
          : [],
      ),
    );
  }

  /** Returns the written handler references and bindings at each registered scope. */
  public static handlerIds(
    this: void,
    record: SirRecord,
  ): {
    references: readonly RecordId<typeof RecordKinds.WrittenCallableReference>[];
    bindings: readonly RecordId<typeof RecordKinds.TargetBinding>[];
  } {
    if (
      record.kind !== RecordKinds.Operation &&
      record.kind !== RecordKinds.Backend.RouteRegistration &&
      record.kind !== RecordKinds.Backend.RouteDeclaration
    )
      return { references: [], bindings: [] };
    return {
      references: record.extensions?.[ExtensionFields.Backend.HttpHandlerReference] ?? [],
      bindings: record.extensions?.[ExtensionFields.Backend.HttpHandlerBinding] ?? [],
    };
  }

  /** Identifies candidate operations with canonical path entries. */
  public *operations(): Iterable<string> {
    for (const id of this.#outgoing.keys()) {
      if (this.#knowledge.records.get(id)?.kind === RecordKinds.Operation) yield id;
    }
  }

  /** Identifies the exact mounting application for a checked operation. */
  public application(operationId: string): string | undefined {
    return this.#mount(operationId)?.applicationId;
  }

  /** Reads the exact premises through each matching step of the selected trace. */
  public *steps(
    operationId: string,
    accepts: (step: Record_BehaviorPath) => boolean,
    selectedPathId?: RecordId<typeof RecordKinds.BehaviorPath>,
  ): Iterable<CheckedBackendStep> {
    const mount = this.#mount(operationId);
    if (mount === undefined) return;
    for (const start of this.#links(
      this.#outgoing,
      operationId,
      AssociationKinds.Backend.HasBehaviorPath,
    )) {
      if (selectedPathId !== undefined && start.targetId !== selectedPathId) continue;
      yield* this.#trace(operationId, start, mount, accepts);
    }
  }

  *#trace(
    operationId: string,
    start: Association,
    mount: BackendMount,
    accepts: (step: Record_BehaviorPath) => boolean,
  ): Iterable<CheckedBackendStep> {
    const first = this.#knowledge.records.get(start.targetId);
    if (first?.kind !== RecordKinds.BehaviorPath || first.callableId === undefined) return;
    const entry = this.#entry(mount, first.callableId);
    if (entry === undefined) return;
    const path = new Set<string>();
    const guards = new Set<string>();
    const premises = new Set<string>([operationId, ...mount.premises, ...entry, start.id]);
    let next: RecordId | undefined = start.targetId;
    while (next !== undefined && !path.has(next)) {
      const step = this.#knowledge.records.get(next);
      if (step?.kind !== RecordKinds.BehaviorPath) break;
      const selected = this.#selectedCall(step);
      if (selected === undefined) break;
      path.add(step.id);
      premises.add(step.id);
      for (const guard of [...step.requiredTrueGuardIds, ...step.requiredFalseGuardIds]) {
        guards.add(guard);
        premises.add(guard);
      }
      for (const id of selected.premises) premises.add(id);
      if (accepts(step))
        yield {
          step,
          applicationId: mount.applicationId,
          registrationId: mount.registrationId,
          premises: [...premises],
          qualifiers: [...path, ...guards].sort(),
          implementation: selected.implementation,
        };
      next = step.nextPathId;
    }
  }

  #mount(operationId: string): BackendMount | undefined {
    const { records } = this.#knowledge;
    const operation = records.get(operationId);
    if (
      operation?.kind !== RecordKinds.Operation ||
      operation.extensions?.[ExtensionFields.Backend.HttpMethod]?.length !== 1 ||
      operation.extensions[ExtensionFields.Backend.MountedPathTemplate]?.length !== 1
    )
      return undefined;
    const links = this.#links(
      this.#incoming,
      operation.id,
      AssociationKinds.Backend.ExposesHttpOperation,
    );
    const [exposure] = links;
    if (links.length !== 1 || exposure === undefined) return undefined;
    const registration = records.get(exposure.sourceId);
    if (registration?.kind !== RecordKinds.Backend.RouteRegistration) return undefined;
    const [contextId] = registration.extensions?.[ExtensionFields.Backend.MountContext] ?? [];
    const context = contextId === undefined ? undefined : records.get(contextId);
    const declarations = this.#links(
      this.#outgoing,
      registration.id,
      AssociationKinds.Backend.RegistersRoute,
    );
    const [registered] = declarations;
    const declaration = registered === undefined ? undefined : records.get(registered.targetId);
    if (
      context?.kind !== RecordKinds.Backend.MountContext ||
      registration.extensions?.[ExtensionFields.Backend.MountContext]?.length !== 1 ||
      context.extensions?.[ExtensionFields.Backend.MountPrefix]?.length !== 1 ||
      declarations.length !== 1 ||
      registered === undefined ||
      declaration?.kind !== RecordKinds.Backend.RouteDeclaration
    )
      return undefined;
    const owners = this.#links(
      this.#incoming,
      registration.id,
      AssociationKinds.Backend.HasRouteRegistration,
    );
    const [owner] = owners;
    if (
      owners.length !== 1 ||
      owner === undefined ||
      records.get(owner.sourceId)?.kind !== RecordKinds.Application
    )
      return undefined;
    return {
      applicationId: owner.sourceId,
      registrationId: registration.id,
      premises: [
        owner.sourceId,
        owner.id,
        registration.id,
        exposure.id,
        context.id,
        registered.id,
        declaration.id,
      ],
      handlerScopes: [operation, registration, declaration],
    };
  }

  #entry(
    mount: BackendMount,
    callableId: RecordId<typeof RecordKinds.Callable>,
  ): readonly string[] | undefined {
    const { records } = this.#knowledge;
    if (records.get(callableId)?.kind !== RecordKinds.Callable) return undefined;
    const handlers = mount.handlerScopes.map(ProjectionBackendPaths.handlerIds);
    const references = new Set(handlers.flatMap(({ references }) => references));
    const bindingIds = new Set(
      handlers.find(({ bindings }) => bindings.length > 0)?.bindings ?? [],
    );
    const candidates = [...bindingIds].flatMap((id) => {
      const binding = records.get(id);
      if (
        binding?.kind !== RecordKinds.TargetBinding ||
        binding.bindingLevel !== 'implementation' ||
        binding.callableId !== callableId
      )
        return [];
      const reference = records.get(binding.referenceId);
      return reference?.kind === RecordKinds.WrittenCallableReference &&
        references.has(reference.id)
        ? [binding]
        : [];
    });
    const [binding] = candidates;
    return candidates.length === 1 && binding !== undefined
      ? [binding.id, binding.referenceId, callableId]
      : undefined;
  }

  #selectedCall(path: Record_BehaviorPath):
    | {
        readonly premises: readonly string[];
        readonly implementation?: RecordId<typeof RecordKinds.TargetBinding>;
      }
    | undefined {
    const { records } = this.#knowledge;
    if (path.leadingCallSiteId === undefined)
      return path.selectedBindingIds.length === 0 ? { premises: [] } : undefined;
    const call = records.get(path.leadingCallSiteId);
    if (call?.kind !== RecordKinds.CallSite) return undefined;
    if (
      call.callerId !== undefined &&
      path.callableId !== undefined &&
      call.callerId !== path.callableId
    )
      return undefined;
    const reference = records.get(call.targetReferenceId);
    if (reference?.kind !== RecordKinds.WrittenCallTargetReference) return undefined;
    const premises: string[] = [call.id, reference.id];
    if (path.callableId !== undefined) premises.push(path.callableId);
    if (call.callerId !== undefined) premises.push(call.callerId);
    let implementation: RecordId<typeof RecordKinds.TargetBinding> | undefined;
    for (const id of path.selectedBindingIds.toSorted()) {
      const binding = records.get(id);
      if (
        (binding?.kind === RecordKinds.TargetBinding && binding.bindingLevel === 'declared') ||
        this.#excludedDeclarations?.has(id)
      )
        continue;
      if (
        binding?.kind !== RecordKinds.TargetBinding ||
        binding.bindingLevel !== 'implementation' ||
        implementation !== undefined ||
        binding.referenceId !== reference.id ||
        records.get(binding.callableId)?.kind !== RecordKinds.Callable
      )
        return undefined;
      premises.push(binding.id, binding.callableId);
      implementation = binding.id;
    }
    return { premises, ...(implementation === undefined ? {} : { implementation }) };
  }

  #links(
    index: ReadonlyMap<string, Association[]>,
    id: string,
    kind: Association['kind'],
  ): Association[] {
    return (index.get(id) ?? []).filter((link) => link.kind === kind);
  }

  #add<Value>(index: Map<string, Value[]>, id: string, value: Value): void {
    const values = index.get(id) ?? [];
    values.push(value);
    index.set(id, values);
  }
}
