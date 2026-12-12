import mapping from '@narys/semantic-model/admission-mapping.json';

const dependencies = { software: [], ...mapping.dependencies };

export type OntologyModule = keyof typeof dependencies;

export interface ResolvedOntologySelection {
  readonly applicable: readonly OntologyModule[];
  readonly imported: readonly OntologyModule[];
  readonly validationModules: readonly OntologyModule[];
}

/** Resolves the validation dependencies of checked source applicability. */
export class OntologySelection {
  private constructor() {}

  public static registeredModules(): readonly OntologyModule[] {
    return Object.keys(dependencies).filter(OntologySelection.#isModule);
  }

  /** Resolves dependencies for modules whose applicability was checked by the caller. */
  public static closureFor(applicable: ReadonlySet<OntologyModule>): ResolvedOntologySelection {
    const closure = new Set<OntologyModule>();
    const visit = (moduleId: OntologyModule): void => {
      if (closure.has(moduleId)) return;
      closure.add(moduleId);
      for (const dependency of dependencies[moduleId]) {
        if (!OntologySelection.#isModule(dependency))
          throw new TypeError('Unknown dependency in the pinned federation');
        visit(dependency);
      }
    };
    for (const moduleId of applicable) visit(moduleId);
    const registered = this.registeredModules();
    return {
      applicable: registered.filter((moduleId) => applicable.has(moduleId)),
      imported: registered.filter((moduleId) => closure.has(moduleId) && !applicable.has(moduleId)),
      validationModules: registered.filter((moduleId) => closure.has(moduleId)),
    };
  }

  static #isModule(name: string): name is OntologyModule {
    return Object.hasOwn(dependencies, name);
  }
}
