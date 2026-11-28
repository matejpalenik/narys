import { RepositoryPath } from '../../domain/identity';
import {
  ArchitectureChangeKind,
  type AffectedBehavior,
  type ArchitectureChange,
  type IntegrationSourceComparison,
  type ResponsibilityChange,
} from '../../domain/integration';
import { ObservationStatus, type StartingMap } from '../../domain/observations';
import { CheckedSourceMap, type SourceMapIdentity } from './checked-source-map';
import { DeclarationContinuity, type DeclarationRename } from './declaration-continuity';
import { PythonProviderBindings, type PythonProviderBinding } from './python-provider-binding';
import { SourceRevision, type DirectCall, type PinnedSourceRevision } from './source-revision';
import { RevisionSide } from '../../view-contract';

/** Concrete recorded assertions with a repeatable corresponding source check. */
export const IntegrationSourceClaimKind = Object.freeze({
  defaultSerializer: 'default-serializer',
  call: 'call',
} as const);

/** A concrete claim about the module configured to perform default serialization. */
interface DefaultSerializerClaim {
  readonly kind: typeof IntegrationSourceClaimKind.defaultSerializer;
  readonly serializer: string;
  readonly quotation?: string;
}

/** A recorded assertion about one syntactic call and the revision it describes. */
interface RecordedCallClaim {
  readonly kind: typeof IntegrationSourceClaimKind.call;
  readonly side: RevisionSide;
  readonly path: string;
  readonly owner: string;
  readonly callee: string;
  readonly expected: 'present' | 'absent';
  readonly quotation: string;
}

/** A candidate assertion extracted from an attributed PR or commit record. */
export type IntegrationSourceClaim = DefaultSerializerClaim | RecordedCallClaim;

/** Exact source inventories and any applicable recorded claims for one integration. */
export interface CompareIntegrationSource extends SourceMapIdentity {
  readonly before: PinnedSourceRevision;
  readonly after: PinnedSourceRevision;
  readonly recordedClaims?: readonly IntegrationSourceClaim[];
  /** Preserves already published identities only when this map has the exact before context. */
  readonly priorMap?: StartingMap;
}

/** Checked calls and their optional explicit default binding for one declaring symbol. */
interface OwnerCalls {
  readonly calls: readonly DirectCall[];
  readonly providers: readonly PythonProviderBinding[];
}

/** Supplies both revision maps and the complete after map for a checked rename. */
interface RenameMaps {
  readonly before: CheckedSourceMap;
  readonly after: CheckedSourceMap;
  readonly areaAfter: CheckedSourceMap;
}

/** Compares checked call topology and the explicit bindings supplying selected callees. */
export class IntegrationSourceChecker {
  /** Pins each source assertion to its own side and leaves uncertain bindings visible. */
  async compare(input: CompareIntegrationSource): Promise<IntegrationSourceComparison> {
    const [beforeSource, afterSource] = await Promise.all([
      SourceRevision.read(input.before),
      SourceRevision.read(input.after),
    ]);
    const path = RepositoryPath.decode(input.selectedPath);
    const continuity = DeclarationContinuity.check({
      ...input,
      before: beforeSource,
      after: afterSource,
      path,
    });
    const before = new CheckedSourceMap(input, beforeSource, continuity.beforeIds);
    const after = new CheckedSourceMap(input, afterSource, continuity.afterIds);
    const areaAfter = new CheckedSourceMap(input, afterSource, continuity.afterIds);
    const changes: ArchitectureChange[] = [];
    const responsibilityChanges: ResponsibilityChange[] = [];
    const affectedBehavior: AffectedBehavior[] = [];
    const complete =
      beforeSource.complete &&
      afterSource.complete &&
      path !== undefined &&
      beforeSource.revision !== afterSource.revision;
    if (
      path === undefined ||
      !beforeSource.valid ||
      !afterSource.valid ||
      beforeSource.revision === afterSource.revision
    ) {
      return {
        before: before.snapshot(),
        after: after.snapshot(),
        areaAfter: areaAfter.snapshot(),
        changes,
        responsibilityChanges,
        affectedBehavior,
        complete,
      };
    }
    const prior = this.owners(beforeSource, path);
    const next = this.owners(afterSource, path);
    const moved = new Map(
      [...next].flatMap(([ownerId, current]) => {
        const transfer = this.findTransfer(prior.get(ownerId), current);
        return transfer === undefined ? [] : [[ownerId, transfer] as const];
      }),
    );
    const claims = input.recordedClaims ?? [];
    const calls = claims.filter((claim) => claim.kind === IntegrationSourceClaimKind.call);
    const namedOwners = new Set(
      calls.map(({ path, owner }) => SourceRevision.ownerKey(path, owner)),
    );
    const keys = new Set([...prior.keys(), ...next.keys()]);
    const changedKeys = new Set(
      [...keys].filter((key) => this.changed(prior.get(key), next.get(key))),
    );
    for (const current of next.values()) {
      current.calls.forEach((call) => areaAfter.addCall(call));
      current.providers.forEach((binding) => this.addProvider(areaAfter, binding));
      this.checkUnresolvedBindings(areaAfter, afterSource, current, []);
    }

    for (const key of continuity.priorKeys) {
      const declaration = afterSource.declarations.get(key);
      if (declaration && !next.has(key)) {
        areaAfter.addDeclaration(declaration, {
          id: CheckedSourceMap.id('declaration', areaAfter.ownerId(declaration)),
          title: 'Source declaration',
          description: `${declaration.name}() is declared in the pinned source.`,
          location: declaration.location,
        });
      }
    }

    const renamedKeys = new Set<string>();
    for (const rename of continuity.renames) {
      const change = this.addRename(
        rename,
        { before, after, areaAfter },
        prior.get(rename.before.key),
        next.get(rename.after.key),
      );
      if (change !== undefined) {
        changes.push(change);
        renamedKeys.add(rename.before.key);
        renamedKeys.add(rename.after.key);
      }
    }

    for (const key of keys) {
      if (renamedKeys.has(key)) continue;
      const previous = prior.get(key);
      const current = next.get(key);
      const transfer = moved.get(key);
      const ownerPath = previous?.calls[0]?.owner.path ?? current?.calls[0]?.owner.path;
      if (
        ownerPath === undefined ||
        beforeSource.unreadablePaths.has(ownerPath) ||
        afterSource.unreadablePaths.has(ownerPath)
      )
        continue;
      const changed = changedKeys.has(key);
      // A checked transfer directs review to its participants and other named source claims.
      if (moved.size > 0 && !transfer && !namedOwners.has(key)) continue;
      if (!changed && changedKeys.size > 0 && !namedOwners.has(key)) continue;

      previous?.calls.forEach((call) => before.addCall(call));
      current?.calls.forEach((call) => after.addCall(call));
      previous?.providers.forEach((binding) => this.addProvider(before, binding));
      for (const binding of current?.providers ?? []) {
        const behavior = this.addProvider(after, binding);
        if (changed) affectedBehavior.push(...behavior);
      }
      if (!changed) continue;

      this.checkUnresolvedBindings(after, afterSource, current, affectedBehavior);
      this.addChanges(before, after, previous, current, changes);
      if (transfer) {
        const oldClaim = before.callClaim(transfer.before);
        const newClaim = after.callClaim(transfer.after);
        if (oldClaim?.evidence && newClaim?.evidence) {
          responsibilityChanges.push({
            before: { owner: `${transfer.before.owner.name}()`, claimId: oldClaim.id },
            after: { owner: `${transfer.after.owner.name}()`, claimId: newClaim.id },
          });
          const implementation = transfer.after.owner;
          const priorImplementation = beforeSource.owner(implementation.path, implementation.name);
          changes.push({
            kind: priorImplementation
              ? ArchitectureChangeKind.modified
              : ArchitectureChangeKind.added,
            subjectId: after.ownerId(implementation),
            claimId: newClaim.id,
          });
        }
      }
    }

    this.checkRecordedCalls(
      calls.filter((claim) => claim.side === RevisionSide.before),
      beforeSource,
      path,
      before,
    );
    const checkedCalls = this.checkRecordedCalls(
      calls.filter((claim) => claim.side === RevisionSide.after),
      afterSource,
      path,
      after,
    );
    affectedBehavior.push(...checkedCalls);
    const serializers = claims.filter(
      (claim) => claim.kind === IntegrationSourceClaimKind.defaultSerializer,
    );
    this.checkRecordedSerializers(serializers, next, after, affectedBehavior);
    this.checkRecordedCalls(
      calls.filter((claim) => claim.side === RevisionSide.after),
      afterSource,
      path,
      areaAfter,
    );
    this.checkRecordedSerializers(serializers, next, areaAfter, []);
    return {
      before: before.snapshot(),
      after: after.snapshot(),
      areaAfter: areaAfter.snapshot(),
      changes,
      responsibilityChanges,
      affectedBehavior,
      complete,
    };
  }

  private addRename(
    rename: DeclarationRename,
    maps: RenameMaps,
    previous: OwnerCalls | undefined,
    current: OwnerCalls | undefined,
  ): ArchitectureChange | undefined {
    const subjectId = maps.before.ownerId(rename.before);
    const title = 'Declaration rename';
    const before = maps.before.addDeclaration(rename.before, {
      id: CheckedSourceMap.id('rename', subjectId, rename.before.name, RevisionSide.before),
      title,
      description: `${rename.before.name}() is declared at the before revision.`,
      location: rename.before.checkedBody,
    });
    const afterClaim = {
      id: CheckedSourceMap.id('rename', subjectId, rename.after.name, RevisionSide.after),
      title,
      description: `${rename.before.name}() became ${rename.after.name}() with the same checked signature and body.`,
      location: rename.after.checkedBody,
    };
    const after = maps.after.addDeclaration(rename.after, afterClaim);
    if (!before.evidence || !after.evidence) return undefined;
    maps.areaAfter.addDeclaration(rename.after, afterClaim);
    previous?.calls.forEach((call) => maps.before.addCall(call));
    current?.calls.forEach((call) => maps.after.addCall(call));
    previous?.providers.forEach((binding) => this.addProvider(maps.before, binding));
    current?.providers.forEach((binding) => this.addProvider(maps.after, binding));
    return { kind: ArchitectureChangeKind.modified, subjectId, claimId: after.id };
  }

  private owners(source: SourceRevision, path: RepositoryPath): ReadonlyMap<string, OwnerCalls> {
    const calls = new Map<string, Map<string, DirectCall>>();
    for (const call of source.calls) {
      if (!path.contains(call.owner.path)) continue;
      const owner = calls.get(call.owner.key) ?? new Map<string, DirectCall>();
      const previous = owner.get(call.target);
      if (previous === undefined || (!previous.returns && call.returns))
        owner.set(call.target, call);
      calls.set(call.owner.key, owner);
    }
    return new Map(
      [...calls].map(([id, calls]) => [
        id,
        {
          calls: [...calls.values()],
          providers: [...calls.values()].flatMap((call) => {
            const binding = PythonProviderBindings.resolve(source, call);
            return binding === undefined ? [] : [binding];
          }),
        },
      ]),
    );
  }

  private changed(previous: OwnerCalls | undefined, current: OwnerCalls | undefined): boolean {
    const before = previous?.calls.map(({ target }) => target).sort() ?? [];
    const after = current?.calls.map(({ target }) => target).sort() ?? [];
    return (
      JSON.stringify(before) !== JSON.stringify(after) ||
      this.changedBinding(previous, current) !== undefined
    );
  }

  private changedBinding(
    previous: OwnerCalls | undefined,
    current: OwnerCalls | undefined,
  ): PythonProviderBinding | undefined {
    return current?.providers.find((candidate) => {
      const previousBinding = previous?.providers.find(
        ({ call }) => call.target === candidate.call.target,
      );
      return (
        previousBinding !== undefined &&
        this.bindingSignature(previousBinding) !== this.bindingSignature(candidate)
      );
    });
  }

  private bindingSignature(binding: PythonProviderBinding): string {
    return JSON.stringify([
      binding.application,
      binding.setting,
      binding.provider,
      binding.providerCalls.map(({ target }) => target).sort(),
      binding.serializer?.module,
    ]);
  }

  private findTransfer(previous: OwnerCalls | undefined, current: OwnerCalls | undefined) {
    for (const binding of current?.providers ?? []) {
      if (previous?.calls.some(({ target }) => target === binding.call.target)) continue;
      const receiver = binding.call.target.split('.')[0];
      for (const old of previous?.calls ?? []) {
        const [oldReceiver, method, extra] = old.target.split('.');
        if (!old.returns || !old.receiverUnshadowed || oldReceiver !== receiver || !method || extra)
          continue;
        if (current?.calls.some(({ target }) => target === old.target)) continue;
        const newOwner = binding.providerCalls.find(
          ({ target, returns }) =>
            returns && target.startsWith('self.') && target.endsWith(`.${method}`),
        );
        if (newOwner) return { before: old, after: newOwner };
      }
    }
    return undefined;
  }

  private addChanges(
    before: CheckedSourceMap,
    after: CheckedSourceMap,
    previous: OwnerCalls | undefined,
    current: OwnerCalls | undefined,
    changes: ArchitectureChange[],
  ): void {
    const old = previous?.calls ?? [];
    const next = current?.calls ?? [];
    for (const call of old) {
      if (next.some(({ target }) => target === call.target)) continue;
      const claim = before.callClaim(call);
      if (claim?.evidence)
        changes.push({
          kind: ArchitectureChangeKind.removed,
          subjectId: before.relationId(call),
          claimId: claim.id,
        });
    }
    for (const call of next) {
      if (old.some(({ target }) => target === call.target)) continue;
      const claim = after.callClaim(call);
      if (claim?.evidence)
        changes.push({
          kind: ArchitectureChangeKind.added,
          subjectId: after.relationId(call),
          claimId: claim.id,
        });
    }
    const currentOwner = next[0];
    const previousOwner = old[0];
    const keyCall =
      current?.providers[0]?.call ??
      next.find(({ target }) => !old.some((call) => call.target === target)) ??
      currentOwner;
    const binding = this.changedBinding(previous, current);
    const previousBinding = previous?.providers.find(
      ({ call }) => call.target === binding?.call.target,
    );
    const bindingClaim =
      binding && previousBinding?.provider !== binding.provider
        ? after.claim(this.settingClaimId(binding))
        : binding?.serializer && previousBinding?.serializer?.module !== binding.serializer.module
          ? after.callClaim(binding.serializer.call)
          : undefined;
    const claim = bindingClaim ?? (keyCall && after.callClaim(keyCall));
    if (currentOwner && claim?.evidence) {
      changes.push({
        kind: previousOwner ? ArchitectureChangeKind.modified : ArchitectureChangeKind.added,
        subjectId: after.ownerId(currentOwner.owner),
        claimId: claim.id,
      });
    }
  }

  private addProvider(map: CheckedSourceMap, binding: PythonProviderBinding): AffectedBehavior[] {
    binding.providerCalls
      .filter((call) => call.returns || call.target === 'self.dumps')
      .forEach((call) => map.addCall(call));
    const configuration = map.addClaim({
      id: this.settingClaimId(binding),
      title: 'Default implementation',
      description: `${binding.application}.${binding.setting} selects ${binding.provider} by default.`,
      location: binding.supportedBy,
    });
    const initialization = map.addClaim({
      id: CheckedSourceMap.id(
        'binding',
        binding.initialization.path,
        binding.application,
        binding.member,
      ),
      title: 'Configuration point',
      description: `${binding.application} initializes ${binding.member} through ${binding.setting}; that setting can select a different provider.`,
      location: binding.initialization,
    });
    const behavior = [
      { scopeId: 'root', label: configuration.description, claimId: configuration.id },
      { scopeId: 'root', label: initialization.description, claimId: initialization.id },
    ];
    const implementation = binding.providerCalls[0]?.owner;
    if (implementation && configuration.evidence && initialization.evidence) {
      map.connectDefault(binding.call, implementation, initialization.id);
    }
    const serializer = binding.serializer;
    if (serializer) {
      const checked = map.addCall(serializer.call);
      const dispatch = binding.providerCalls.find(({ target }) => target === 'self.dumps');
      if (checked?.evidence && dispatch) {
        map.connectMethod(dispatch, serializer.call.owner, checked.id);
        behavior.push({
          scopeId: 'root',
          label: `${binding.provider} uses ${serializer.module}.dumps for serialization.`,
          claimId: checked.id,
        });
      }
    }
    return behavior;
  }

  private settingClaimId(binding: PythonProviderBinding): string {
    return CheckedSourceMap.id(
      'setting',
      binding.supportedBy.path,
      binding.application,
      binding.setting,
    );
  }

  private checkUnresolvedBindings(
    map: CheckedSourceMap,
    source: SourceRevision,
    group: OwnerCalls | undefined,
    affectedBehavior: AffectedBehavior[],
  ): void {
    for (const call of group?.calls ?? []) {
      if (
        !PythonProviderBindings.isCandidate(source, call) ||
        group?.providers.some((binding) => binding.call.target === call.target)
      )
        continue;
      const observation = map.addClaim({
        id: CheckedSourceMap.id('binding', call.owner.key, call.target),
        title: 'Provider binding unconfirmed',
        description: `The available source does not establish the implementation behind ${call.target}.`,
        location: call.location,
        status: ObservationStatus.unconfirmed,
        uncertainty:
          'The imported receiver, its configuration, or the target implementation could not be resolved.',
      });
      affectedBehavior.push({
        scopeId: 'root',
        label: observation.description,
        claimId: observation.id,
      });
    }
  }

  private checkRecordedCalls(
    claims: readonly RecordedCallClaim[],
    source: SourceRevision,
    selectedPath: RepositoryPath,
    map: CheckedSourceMap,
  ): AffectedBehavior[] {
    const behavior: AffectedBehavior[] = [];
    for (const claim of claims) {
      const symbol = /^[a-zA-Z_$][\w.$]{0,119}$/;
      if (!symbol.test(claim.owner) || !symbol.test(claim.callee)) continue;
      const declaration = selectedPath.contains(claim.path)
        ? source.owner(claim.path, claim.owner)
        : undefined;
      const exact =
        declaration &&
        source.calls.find(
          (call) => call.owner.key === declaration.key && call.target === claim.callee,
        );
      const inspected =
        exact?.location ??
        (declaration?.hasDynamicCalls === false ? declaration.checkedBody : undefined);
      const contrary = (exact !== undefined) !== (claim.expected === 'present');
      const outcome =
        inspected === undefined
          ? 'The named call could not be checked conclusively.'
          : exact
            ? `The pinned ${claim.owner}() body calls ${claim.callee}.`
            : `The checked ${claim.owner}() body has no direct ${claim.callee} call.`;
      const description = `${claim.quotation.slice(0, 499 - outcome.length)} ${outcome}`;
      const item = map.addClaim({
        id: CheckedSourceMap.id(
          'record-call',
          claim.path,
          claim.owner,
          claim.callee,
          claim.expected,
          claim.quotation,
        ),
        title: 'Recorded call claim',
        description,
        ...(inspected === undefined
          ? {}
          : {
              location: inspected,
              status: contrary ? ObservationStatus.possibleDivergence : ObservationStatus.supported,
            }),
      });
      behavior.push({ scopeId: 'root', label: item.description, claimId: item.id });
    }
    return behavior;
  }

  private checkRecordedSerializers(
    claims: readonly DefaultSerializerClaim[],
    owners: ReadonlyMap<string, OwnerCalls>,
    after: CheckedSourceMap,
    affectedBehavior: AffectedBehavior[],
  ): void {
    const implementations = new Map(
      [...owners.values()].flatMap(({ providers }) =>
        providers.flatMap(({ serializer }) =>
          serializer ? [[serializer.call.owner.key, serializer] as const] : [],
        ),
      ),
    );
    const actual = implementations.size === 1 ? [...implementations.values()][0] : undefined;
    for (const { serializer, quotation } of claims) {
      if (!/^[a-zA-Z_][\w.]{0,119}$/.test(serializer)) continue;
      const observation = after.addClaim({
        id: CheckedSourceMap.id('serializer', serializer),
        title: 'Recorded default serializer claim',
        description:
          (quotation === undefined ? '' : `${quotation.slice(0, 100)} `) +
          (actual
            ? `The record names ${serializer} as the default serializer. The checked default provider calls ${actual.module}.dumps.`
            : `The record names ${serializer} as the default serializer. The configured implementation could not be established.`),
        ...(actual
          ? {
              location: actual.call.location,
              status:
                actual.module === serializer
                  ? ObservationStatus.supported
                  : ObservationStatus.possibleDivergence,
            }
          : {}),
      });
      affectedBehavior.push({
        scopeId: 'root',
        label: observation.description,
        claimId: observation.id,
      });
    }
  }
}
