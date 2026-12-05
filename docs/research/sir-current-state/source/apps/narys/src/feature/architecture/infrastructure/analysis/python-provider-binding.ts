import { posix } from 'node:path';
import type { PythonAssignment } from './python-syntax';
import type { DirectCall, SourceRevision, SyntaxLocation } from './source-revision';

/** One explicitly configured default method and the source establishing its binding. */
export interface PythonProviderBinding {
  readonly call: DirectCall;
  readonly application: string;
  readonly member: string;
  readonly setting: string;
  readonly provider: string;
  readonly supportedBy: SyntaxLocation;
  readonly initialization: SyntaxLocation;
  readonly providerCalls: readonly DirectCall[];
  readonly serializer: { readonly module: string; readonly call: DirectCall } | undefined;
}

const simpleName = /^[\p{ID_Start}_][\p{ID_Continue}]*$/u;

/** Follows an imported, annotated receiver through an explicit class-level provider default. */
export class PythonProviderBindings {
  private constructor() {}

  /** Identifies a selected return call that uses a member on a locally imported receiver. */
  static isCandidate(source: SourceRevision, call: DirectCall): boolean {
    const parts = call.target.split('.');
    const receiver = parts[0];
    if (!call.returns || !call.receiverUnshadowed || parts.length !== 3 || !receiver) {
      return false;
    }
    return (
      source.modules
        .get(call.owner.path)
        ?.imports.some(
          (binding) =>
            binding.local === receiver &&
            !binding.typeOnly &&
            binding.module.startsWith('.') &&
            binding.imported !== '',
        ) === true
    );
  }

  /** Returns a default binding only when the import, annotation, initializer and method all resolve. */
  static resolve(source: SourceRevision, call: DirectCall): PythonProviderBinding | undefined {
    if (!this.isCandidate(source, call)) return undefined;
    const [receiver, member, operation] = call.target.split('.');
    if (!receiver || !member || !operation) return undefined;

    const importedReceiver = this.importTarget(source, call.owner.path, receiver, false);
    if (!importedReceiver) return undefined;
    const declaration = this.unique(
      source.modules
        .get(importedReceiver.path)
        ?.assignments.filter(({ name }) => name === importedReceiver.name),
    );
    if (!declaration?.annotation) return undefined;
    const owner = this.importTarget(source, importedReceiver.path, declaration.annotation, true);
    if (!owner) return undefined;

    const application = this.unique(
      source.modules.get(owner.path)?.classes.filter(({ name }) => name === owner.name),
    );
    const self = application?.initializerReceiver;
    if (!application || !self || !simpleName.test(self)) return undefined;
    const initialization = this.unique(
      application.initializations.filter(({ name }) => name === `${self}.${member}`),
    );
    const factoryParts = initialization?.factory?.split('.');
    const setting = factoryParts?.[1];
    if (
      !initialization ||
      initialization.constructorArgument !== self ||
      factoryParts?.length !== 2 ||
      factoryParts[0] !== self ||
      !setting ||
      application.initializations.some(({ name }) => name === `${self}.${setting}`)
    ) {
      return undefined;
    }
    const configured = this.unique(application.assignments.filter(({ name }) => name === setting));
    if (!configured?.value || !simpleName.test(configured.value)) return undefined;
    const target = this.importTarget(source, owner.path, configured.value, false);
    if (!target) return undefined;

    const provider = this.unique(
      source.modules.get(target.path)?.classes.filter(({ name }) => name === target.name),
    );
    if (provider?.methods.filter((name) => name === operation).length !== 1) return undefined;
    const providerCalls = source.calls.filter(
      ({ owner }) => owner.path === target.path && owner.name === `${target.name}.${operation}`,
    );
    if (providerCalls.length === 0) return undefined;

    const serializer = providerCalls.some(({ target }) => target === 'self.dumps')
      ? this.serializer(source, target.path, target.name)
      : undefined;
    return {
      call,
      application: owner.name,
      member,
      setting,
      provider: target.name,
      supportedBy: this.location(owner.path, configured),
      initialization: this.location(owner.path, initialization),
      providerCalls,
      serializer,
    };
  }

  private static serializer(source: SourceRevision, path: string, owner: string) {
    const call = this.unique(
      source.calls.filter(
        (call) =>
          call.owner.path === path &&
          call.owner.name === `${owner}.dumps` &&
          call.soleReturnCall &&
          call.receiverUnshadowed,
      ),
    );
    const [name, member] = call?.target.split('.') ?? [];
    if (!call || !name || member !== 'dumps' || call.target.split('.').length !== 2)
      return undefined;
    const ownerModule = source.modules.get(path);
    const binding = this.unique(ownerModule?.imports.filter(({ local }) => local === name));
    if (
      !binding ||
      ownerModule?.ambiguousBindings.has(name) ||
      ownerModule?.assignments.some((assignment) => assignment.name === name) ||
      binding.imported !== '' ||
      binding.typeOnly
    )
      return undefined;
    return { module: binding.module, call };
  }

  private static importTarget(
    source: SourceRevision,
    path: string,
    local: string,
    allowTypeOnly: boolean,
  ): { readonly path: string; readonly name: string } | undefined {
    const importedFrom = source.modules.get(path);
    const binding = this.unique(
      importedFrom?.imports.filter(
        (entry) => entry.local === local && (!entry.typeOnly || allowTypeOnly),
      ),
    );
    if (
      !binding?.imported ||
      importedFrom?.ambiguousBindings.has(local) ||
      importedFrom?.assignments.some(({ name }) => name === local)
    )
      return undefined;
    const [, leadingDots, suffix] = /^(\.+)([\w.]*)$/.exec(binding.module) ?? [];
    if (!leadingDots || !suffix) return undefined;
    let directory = posix.dirname(path);
    for (let level = 1; level < leadingDots.length; level++) {
      if (directory === '.') return undefined;
      directory = posix.dirname(directory);
    }
    const moduleBase = posix.join(directory, ...suffix.split('.'));
    const importedPath = this.unique(
      [`${moduleBase}.py`, `${moduleBase}/__init__.py`].filter((candidate) =>
        source.modules.has(candidate),
      ),
    );
    return importedPath === undefined ? undefined : { path: importedPath, name: binding.imported };
  }

  private static unique<T>(items: readonly T[] | undefined): T | undefined {
    return items?.length === 1 ? items[0] : undefined;
  }

  private static location(path: string, assignment: PythonAssignment): SyntaxLocation {
    return { path, startLine: assignment.startLine, endLine: assignment.endLine };
  }
}
