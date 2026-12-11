import type {
  FindingReference,
  SemanticFinding,
  SemanticFindingsArtifact,
} from '../contract/semantic-findings-contract';

interface BindingOrder {
  readonly ready: readonly SemanticFinding[];
  readonly cyclic: readonly string[];
}

/** Indexes the producer-local graph and protects allocation against missing or ambiguous aliases. */
export class SemanticFindingBatch {
  readonly #byId = new Map<string, SemanticFinding>();

  public constructor(artifact: SemanticFindingsArtifact) {
    for (const finding of artifact.findings) {
      if (this.#byId.has(finding.id)) throw new TypeError('Duplicate semantic finding identifier');
      this.#byId.set(finding.id, finding);
    }
  }

  /** Iterates in deterministic reference order independently of producer serialization. */
  public findings(): readonly SemanticFinding[] {
    return [...this.#byId.values()].sort((first, second) => first.id.localeCompare(second.id));
  }

  /** Visits the graph without using the JavaScript call stack for chains of findings. */
  public bindingOrder(): BindingOrder {
    const remaining = new Map<string, number>();
    const downstream = new Map<string, SemanticFinding[]>();
    const ready: SemanticFinding[] = [];
    for (const finding of this.findings()) {
      const dependencies = [...new Set(this.dependsOn(finding))].filter((id) => this.#byId.has(id));
      if (dependencies.length === 0) ready.push(finding);
      else remaining.set(finding.id, dependencies.length);
      for (const id of dependencies) {
        const dependents = downstream.get(id) ?? [];
        dependents.push(finding);
        downstream.set(id, dependents);
      }
    }
    for (const finding of ready) {
      for (const dependent of downstream.get(finding.id) ?? []) {
        const count = (remaining.get(dependent.id) ?? 0) - 1;
        if (count === 0) {
          remaining.delete(dependent.id);
          ready.push(dependent);
        } else remaining.set(dependent.id, count);
      }
    }
    return { ready, cyclic: [...remaining.keys()] };
  }

  /** Local dependencies which must remain established for a finding to contribute knowledge. */
  public dependsOn(finding: SemanticFinding): readonly string[] {
    return this.#references(finding).flatMap((reference) =>
      reference.kind === 'finding' ? [reference.id] : [],
    );
  }

  #references(finding: SemanticFinding): readonly FindingReference[] {
    switch (finding.kind) {
      case 'responsibility':
        return finding.scope === undefined ? [] : [finding.scope];
      case 'capability':
        return [finding.exposedBy];
      case 'interpretation':
        return [finding.subject];
      case 'limitation':
        return finding.subject === undefined ? [] : [finding.subject];
      case 'workflow':
        return [
          ...(finding.scope === undefined ? [] : [finding.scope]),
          ...finding.steps.map(({ participant }) => participant),
        ];
      case 'qualified-relationship': {
        const relation = finding.relationship;
        if ('source' in relation) return [relation.source, relation.target];
        if ('subject' in relation) return [relation.subject];
        return [relation.producer, relation.consumer];
      }
      case 'behavior-group':
      case 'system-purpose':
        return [];
    }
  }
}
