import type {
  FactObject,
  SirRecord,
  Snapshot,
} from '../../../../../../docs/sir/executable/generated/model';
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
  private static readonly classes = new Map(Object.entries(mapping.classes));
  private static readonly associations = new Map(
    mapping.associations.map((rule) => [rule.kind, rule]),
  );
  private static readonly extensions = new Map(
    mapping.extensions.map((rule) => [rule.field, rule]),
  );
  private static readonly supers = new Map(Object.entries(mapping.superPredicates));

  private constructor() {}

  /** Exports explicitly asserted knowledge from canonical fields independently of support metadata. */
  static assertedBy(snapshot: Snapshot): readonly SirRdfStatement[] {
    const statements = new Map<string, SirRdfStatement>();
    for (const record of snapshot.records) this.writeRecord(record, statements);
    for (const association of snapshot.associations) {
      const rule = this.associations.get(association.kind);
      if (rule === undefined)
        throw new SirIntegrityError(association.id, 'Unregistered association');
      this.add(statements, association.sourceId, rule.iri, this.iri(association.targetId));
    }
    return [...statements.values()];
  }

  /** Expands only registered type and subproperty implications. */
  static closure(asserted: readonly SirRdfStatement[]): readonly SirRdfStatement[] {
    const closed = new Map(asserted.map((statement) => [this.key(statement), statement]));
    const classesByIri = new Map([...this.classes.values()].map((entry) => [entry.iri, entry]));
    for (const { subject, predicate, object } of asserted) {
      if (predicate === mapping.rdfType && object.kind === 'iri') {
        for (const ancestor of classesByIri.get(object.value)?.ancestors ?? []) {
          this.add(closed, subject, predicate, this.iri(ancestor));
        }
      }
      const supers = [...(this.supers.get(predicate) ?? [])];
      const visited = new Set<string>();
      for (const parent of supers) {
        if (visited.has(parent)) continue;
        visited.add(parent);
        this.add(closed, subject, parent, object);
        for (const inherited of this.supers.get(parent) ?? []) supers.push(inherited);
      }
    }
    return [...closed.values()];
  }

  /** Defines assertion equality independently of the producing analysis run. */
  static key(statement: SirRdfStatement): string {
    return CanonicalIdentity.serialize(statement);
  }

  /** Resolves the registered RDF statement for an ordinary association. */
  static association(association: Snapshot['associations'][number]): SirRdfStatement {
    const rule = this.associations.get(association.kind);
    if (rule === undefined) throw new SirIntegrityError(association.id, 'Unregistered association');
    return {
      subject: association.sourceId,
      predicate: rule.iri,
      object: this.iri(association.targetId),
    };
  }

  private static writeRecord(record: SirRecord, statements: Map<string, SirRdfStatement>): void {
    const primary = this.classes.get(record.kind);
    if (primary === undefined) throw new SirIntegrityError(record.id, 'Unregistered record class');
    const facets = 'facets' in record ? (record.facets ?? []) : [];
    const facetClasses = facets.map((facet) => {
      const classification = this.classes.get(facet.kind);
      if (classification === undefined)
        throw new SirIntegrityError(record.id, 'Unregistered facet');
      return classification;
    });
    if (
      !facetClasses.some((facet) => facet.ancestors.some((ancestor) => ancestor === primary.iri))
    ) {
      this.add(statements, record.id, mapping.rdfType, this.iri(primary.iri));
    }
    for (const facet of facetClasses)
      this.add(statements, record.id, mapping.rdfType, this.iri(facet.iri));
    for (const rule of mapping.fields) {
      if (rule.kinds !== '*' && !rule.kinds.includes(record.kind)) continue;
      const value = this.read(record, rule.path);
      if (value === undefined) continue;
      for (const item of Array.isArray(value) ? value : [value]) {
        const object = this.object(record.id, item, rule.datatype);
        if (rule.inverse && object.kind === 'iri') {
          this.add(statements, object.value, rule.predicate, this.iri(record.id));
        } else {
          this.add(statements, record.id, rule.predicate, object);
        }
      }
    }
    if ('placement' in record && record.placement !== undefined) {
      if (record.placement.kind === 'root' && record.ownerId !== undefined) {
        this.add(statements, record.ownerId, mapping.derived.body, this.iri(record.id));
      }
      if (record.placement.kind === 'child') {
        const { parentId, exceptionRole } = record.placement;
        this.add(statements, parentId, mapping.derived.contains, this.iri(record.id));
        if (exceptionRole !== undefined) {
          this.add(statements, parentId, mapping.derived[exceptionRole], this.iri(record.id));
        }
      }
    }
    if ('extensions' in record && record.extensions !== undefined) {
      for (const [field, values] of Object.entries(record.extensions)) {
        const rule = this.extensions.get(field);
        if (rule === undefined || !Array.isArray(values)) {
          throw new SirIntegrityError(record.id, 'Unregistered specialist field');
        }
        for (const value of values) {
          this.add(
            statements,
            record.id,
            rule.predicate,
            this.object(record.id, value, rule.datatype),
          );
        }
      }
    }
  }

  private static read(root: unknown, path: string): unknown {
    let value = root;
    for (const field of path.split('.')) {
      if (typeof value !== 'object' || value === null) return undefined;
      value = Object.getOwnPropertyDescriptor(value, field)?.value;
    }
    return value;
  }

  private static iri(value: string): FactObject {
    return { kind: 'iri', value };
  }

  private static object(subject: string, value: unknown, datatype: string | null): FactObject {
    if (datatype === null && typeof value === 'string') return this.iri(value);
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

  private static add(
    statements: Map<string, SirRdfStatement>,
    subject: string,
    predicate: string,
    object: FactObject,
  ): void {
    const statement = { subject, predicate, object };
    statements.set(this.key(statement), statement);
  }
}
