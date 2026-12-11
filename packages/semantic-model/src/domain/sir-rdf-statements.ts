import type { FactObject, SirRecord, Snapshot } from '@narys/semantic-model';
import { CanonicalIdentity } from './canonical-identity';
import mapping from './generated/admission-mapping.json';
import { SirIntegrityError } from './sir-integrity-error';

/** An RDF assertion with a registered predicate and a named or typed literal object. */
export interface SirRdfStatement {
  readonly subject: string;
  readonly predicate: string;
  readonly object: FactObject;
}

/** Maps canonical software records and relationships into their registered ontology assertions. */
export class SirRdfStatements {
  static readonly #classes: ReadonlyMap<
    string,
    (typeof mapping.classes)[keyof typeof mapping.classes]
  > = new Map(Object.entries(mapping.classes));
  static readonly #associations: Map<
    string,
    { kind: string; iri: string; sourceIris: string[]; targetIris: string[]; module: string }
  > = new Map(mapping.associations.map((rule) => [rule.kind, rule]));
  static readonly #extensions: ReadonlyMap<string, (typeof mapping.extensions)[number]> = new Map(
    mapping.extensions.map((rule) => [rule.field, rule]),
  );
  static readonly #supers: Map<string, string[] | never[]> = new Map(
    Object.entries(mapping.superPredicates),
  );

  private constructor() {}

  /** Exports explicitly asserted knowledge from canonical fields independently of support metadata. */
  public static assertedBy(snapshot: Snapshot): readonly SirRdfStatement[] {
    const statements = new Map<string, SirRdfStatement>();
    for (const record of snapshot.records) SirRdfStatements.#writeRecord(record, statements);
    for (const association of snapshot.associations) {
      const rule = SirRdfStatements.#associations.get(association.kind);
      if (rule === undefined)
        throw new SirIntegrityError(association.id, 'Unregistered association');
      SirRdfStatements.#add(
        statements,
        association.sourceId,
        rule.iri,
        SirRdfStatements.#iri(association.targetId),
      );
    }
    return [...statements.values()];
  }

  /** Expands only registered type and subproperty implications. */
  public static closure(asserted: readonly SirRdfStatement[]): readonly SirRdfStatement[] {
    const closed = new Map(asserted.map((statement) => [this.key(statement), statement]));
    const classesByIri = new Map(
      [...SirRdfStatements.#classes.values()].map((entry) => [entry.iri, entry]),
    );
    for (const { subject, predicate, object } of asserted) {
      if (predicate === mapping.rdfType && object.kind === 'iri') {
        for (const ancestor of classesByIri.get(object.value)?.ancestors ?? []) {
          SirRdfStatements.#add(closed, subject, predicate, SirRdfStatements.#iri(ancestor));
        }
      }
      const supers = [...(SirRdfStatements.#supers.get(predicate) ?? [])];
      const visited = new Set<string>();
      for (const parent of supers) {
        if (visited.has(parent)) continue;
        visited.add(parent);
        SirRdfStatements.#add(closed, subject, parent, object);
        for (const inherited of SirRdfStatements.#supers.get(parent) ?? []) supers.push(inherited);
      }
    }
    return [...closed.values()];
  }

  /** Defines assertion equality independently of the producing analysis run. */
  public static key(this: void, statement: SirRdfStatement): string {
    return CanonicalIdentity.serialize(statement);
  }

  /** Resolves the registered RDF statement for an ordinary association. */
  public static association(association: Snapshot['associations'][number]): SirRdfStatement {
    const rule = SirRdfStatements.#associations.get(association.kind);
    if (rule === undefined) throw new SirIntegrityError(association.id, 'Unregistered association');
    return {
      subject: association.sourceId,
      predicate: rule.iri,
      object: SirRdfStatements.#iri(association.targetId),
    };
  }

  static #writeRecord(record: SirRecord, statements: Map<string, SirRdfStatement>): void {
    const primary = SirRdfStatements.#classes.get(record.kind);
    if (primary === undefined) throw new SirIntegrityError(record.id, 'Unregistered record class');
    const facets = 'facets' in record ? (record.facets ?? []) : [];
    const facetClasses = facets.map((facet) => {
      const classification = SirRdfStatements.#classes.get(facet.kind);
      if (classification === undefined)
        throw new SirIntegrityError(record.id, 'Unregistered facet');
      return classification;
    });
    if (
      !facetClasses.some((facet) => facet.ancestors.some((ancestor) => ancestor === primary.iri))
    ) {
      SirRdfStatements.#add(
        statements,
        record.id,
        mapping.rdfType,
        SirRdfStatements.#iri(primary.iri),
      );
    }
    for (const facet of facetClasses)
      SirRdfStatements.#add(
        statements,
        record.id,
        mapping.rdfType,
        SirRdfStatements.#iri(facet.iri),
      );
    for (const rule of mapping.fields) {
      if (rule.kinds !== '*' && !rule.kinds.includes(record.kind)) continue;
      const value = SirRdfStatements.#read(record, rule.path);
      if (value === undefined) continue;
      for (const item of Array.isArray(value) ? value : [value]) {
        const object = SirRdfStatements.#object(record.id, item, rule.datatype);
        if (rule.inverse && object.kind === 'iri') {
          SirRdfStatements.#add(
            statements,
            object.value,
            rule.predicate,
            SirRdfStatements.#iri(record.id),
          );
        } else {
          SirRdfStatements.#add(statements, record.id, rule.predicate, object);
        }
      }
    }
    if ('placement' in record && record.placement !== undefined) {
      if (record.placement.kind === 'root' && record.ownerId !== undefined) {
        SirRdfStatements.#add(
          statements,
          record.ownerId,
          mapping.derived.body,
          SirRdfStatements.#iri(record.id),
        );
      }
      if (record.placement.kind === 'child') {
        const { parentId, exceptionRole } = record.placement;
        SirRdfStatements.#add(
          statements,
          parentId,
          mapping.derived.contains,
          SirRdfStatements.#iri(record.id),
        );
        if (exceptionRole !== undefined) {
          SirRdfStatements.#add(
            statements,
            parentId,
            mapping.derived[exceptionRole],
            SirRdfStatements.#iri(record.id),
          );
        }
      }
    }
    if ('extensions' in record && record.extensions !== undefined) {
      for (const [field, values] of Object.entries(record.extensions)) {
        const rule = SirRdfStatements.#extensions.get(field);
        if (rule === undefined || !Array.isArray(values)) {
          throw new SirIntegrityError(record.id, 'Unregistered specialist field');
        }
        for (const value of values) {
          SirRdfStatements.#add(
            statements,
            record.id,
            rule.predicate,
            SirRdfStatements.#object(record.id, value, rule.datatype),
          );
        }
      }
    }
  }

  static #read(root: unknown, path: string): unknown {
    let value = root;
    for (const field of path.split('.')) {
      if (typeof value !== 'object' || value === null) return undefined;
      value = Object.getOwnPropertyDescriptor(value, field)?.value;
    }
    return value;
  }

  static #iri(value: string): FactObject {
    return { kind: 'iri', value };
  }

  static #object(subject: string, value: unknown, datatype: string | null): FactObject {
    if (datatype === null && typeof value === 'string') return SirRdfStatements.#iri(value);
    if (datatype === 'http://www.w3.org/2001/XMLSchema#string' && typeof value === 'string') {
      return { kind: 'literal', datatype, value };
    }
    if (
      datatype === 'http://www.w3.org/2001/XMLSchema#integer' &&
      typeof value === 'number' &&
      Number.isSafeInteger(value)
    ) {
      return { kind: 'literal', datatype, value };
    }
    if (datatype === 'http://www.w3.org/2001/XMLSchema#boolean' && typeof value === 'boolean') {
      return { kind: 'literal', datatype, value };
    }
    throw new SirIntegrityError(
      subject,
      `Assertion does not match registered datatype ${datatype ?? 'IRI'}`,
    );
  }

  static #add(
    statements: Map<string, SirRdfStatement>,
    subject: string,
    predicate: string,
    object: FactObject,
  ): void {
    const statement = { subject, predicate, object };
    statements.set(this.key(statement), statement);
  }
}
