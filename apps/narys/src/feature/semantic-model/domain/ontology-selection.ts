import mapping from './generated/admission-mapping.json';

const dependencies = { software: [], ...mapping.dependencies };

export type OntologyModule = keyof typeof dependencies;

/** Source-supported applicability claim from the repository-wide semantic session. */
export interface OntologySelectionArtifact {
  readonly federationDigest: string;
  readonly selections: readonly {
    readonly ontologyId: OntologyModule;
    readonly applicability: 'applicable' | 'not-applicable' | 'undetermined';
    readonly rationale: string;
    readonly evidenceHandles: readonly {
      readonly taskId: string;
      readonly evidenceHandle: string;
    }[];
  }[];
}

/** Investigable ontology modules and evidence handles issued by the trusted caller. */
export interface OntologyInvestigationGrant {
  readonly investigation: readonly OntologyModule[];
  readonly evidence: ReadonlyMap<string, ReadonlySet<string>>;
}

export interface ResolvedOntologySelection {
  readonly applicable: readonly OntologyModule[];
  readonly imported: readonly OntologyModule[];
  readonly validationModules: readonly OntologyModule[];
}

/** Checks applicability against the grant and computes the required validation closure. */
export class OntologySelection {
  private constructor() {}

  static registeredModules(): readonly OntologyModule[] {
    return Object.keys(dependencies) as OntologyModule[];
  }

  static resolve(
    artifact: OntologySelectionArtifact,
    grant: OntologyInvestigationGrant,
  ): ResolvedOntologySelection {
    if (artifact.federationDigest !== mapping.pins.federationSha256) {
      throw new TypeError('Ontology selection does not use the pinned federation');
    }
    const applicable = new Set<OntologyModule>();
    for (const selection of artifact.selections) {
      if (selection.applicability === 'applicable') {
        if (
          selection.ontologyId !== 'software' &&
          !grant.investigation.includes(selection.ontologyId)
        ) {
          throw new TypeError('Selected ontology investigation was not authorized');
        }
        applicable.add(selection.ontologyId);
      }
      for (const { taskId, evidenceHandle } of selection.evidenceHandles) {
        if (grant.evidence.get(taskId)?.has(evidenceHandle) !== true) {
          throw new TypeError('Ontology selection cites unauthorized evidence');
        }
      }
    }
    const closure = new Set<OntologyModule>();
    const visit = (moduleId: OntologyModule): void => {
      if (closure.has(moduleId)) return;
      closure.add(moduleId);
      for (const dependency of dependencies[moduleId]) {
        if (!Object.hasOwn(dependencies, dependency))
          throw new TypeError('Unknown dependency in the pinned federation');
        visit(dependency as OntologyModule);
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
}
