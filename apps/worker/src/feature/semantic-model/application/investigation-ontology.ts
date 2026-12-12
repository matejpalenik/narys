import type { OntologyModule } from '../domain/ontology-selection';

/** Supplies the pinned authored definitions used to construct an investigation package. */
export interface InvestigationOntology {
  readonly investigation: readonly OntologyModule[];
  inputs(): Promise<ReadonlyMap<string, Uint8Array>>;
}
