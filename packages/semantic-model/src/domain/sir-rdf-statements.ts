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

export interface AssertionGroup {
  readonly record: SirRecord;
  readonly statements: readonly SirRdfStatement[];
  readonly associations: ReadonlySet<string>;
  readonly localOnly: boolean;
}

type Field = (typeof mapping.fields)[number];

/** Only typed literal values and the primary type can be shared. Read all references anew. */
export type AssertionPlan = readonly (Field | Pick<SirRdfStatement, 'predicate' | 'object'>)[];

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

  static readonly #directFields = this.#fields(false);
  static readonly #inverseFields = this.#fields(true);

  static #fields(inverse: boolean): ReadonlyMap<string, Field[]> {
    return new Map(
      [...this.#classes.keys()].map((kind) => [
        kind,
        mapping.fields.filter(
          (rule) => rule.inverse === inverse && (rule.kinds === '*' || rule.kinds.includes(kind)),
        ),
      ]),
    );
  }

  /** The reusable payload contains just these top-level literal fields, plus the record kind. */
  public static literalFields(kind: SirRecord['kind']): readonly string[] {
    return (this.#directFields.get(kind) ?? [])
      .filter((rule) => rule.datatype !== null && !rule.path.includes('.'))
      .map((rule) => rule.path);
  }

  /** Compile a plain record's direct assertions in registration order. Facets and extensions use the full mapper. */
  public static plan(record: SirRecord, literals: ReadonlySet<string>): AssertionPlan {
    const primary = this.#classes.get(record.kind);
    if (!primary) throw new SirIntegrityError(record.id, 'Unregistered record class');
    const plan: AssertionPlan[number][] = [
      { predicate: mapping.rdfType, object: this.#iri(primary.iri) },
    ];
    for (const rule of this.#directFields.get(record.kind) ?? []) {
      if (!literals.has(rule.path)) {
        plan.push(rule);
        continue;
      }
      const value = this.#read(record, rule.path);
      // A tiny substring can retain a complete prior source buffer. Copy UTF-16 code
      // units here so the cache also preserves unpaired surrogates exactly.
      const detached =
        typeof value === 'string' ? Buffer.from(value, 'utf16le').toString('utf16le') : value;
      if (detached !== undefined)
        plan.push({
          predicate: rule.predicate,
          object: this.#object(record.id, detached, rule.datatype),
        });
    }
    return plan;
  }
  static readonly #classesByIri = new Map(
    Object.values(mapping.classes).map((entry) => [entry.iri, entry]),
  );

  private constructor() {}

  /** Exports explicitly asserted knowledge from canonical fields independently of support metadata. */
  public static assertedBy(snapshot: Snapshot): readonly SirRdfStatement[] {
    const statements = new Map<string, SirRdfStatement>();
    for (const record of snapshot.records) {
      SirRdfStatements.#writeRecord(record, statements);
      SirRdfStatements.#writeInverse(record, statements);
    }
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

  /** Groups a complete graph by subject. Only inverse links and associations cross record boundaries. */
  public static *bySubject(
    snapshot: Pick<Snapshot, 'records' | 'associations'>,
    plans?: Pick<ReadonlyMap<SirRecord, AssertionPlan>, 'get'>,
    verifiedLocal?: (record: SirRecord) => boolean,
  ): Generator<AssertionGroup> {
    const incoming = new Map<string, SirRdfStatement[]>();
    const links = new Map<string, Set<string>>();
    const remember = (statement: SirRdfStatement) => {
      const group = incoming.get(statement.subject) ?? [];
      group.push(statement);
      incoming.set(statement.subject, group);
    };
    for (const record of snapshot.records) {
      const inverse = new Map<string, SirRdfStatement>();
      this.#writeInverse(record, inverse);
      for (const statement of inverse.values()) remember(statement);
    }
    for (const relation of snapshot.associations) {
      const statement = this.association(relation);
      remember(statement);
      const group = links.get(statement.subject) ?? new Set<string>();
      group.add(this.key(statement));
      links.set(statement.subject, group);
    }
    const empty = new Set<string>();
    for (const record of snapshot.records) {
      // Inverse fields and associations can change an otherwise identical subject.
      const localOnly = !incoming.has(record.id);
      if (localOnly && verifiedLocal?.(record)) continue;
      const statements = new Map<string, SirRdfStatement>();
      this.#writeRecord(record, statements, plans?.get(record));
      for (const statement of incoming.get(record.id) ?? [])
        statements.set(this.key(statement), statement);
      incoming.delete(record.id);
      yield {
        record,
        localOnly,
        statements: [...statements.values()],
        associations: links.get(record.id) ?? empty,
      };
    }
    for (const id of incoming.keys())
      throw new SirIntegrityError(id, 'Assertion subject was not established');
  }

  /** Statements whose complete premise is the one stored record. */
  public static local(record: SirRecord): readonly SirRdfStatement[] {
    const statements = new Map<string, SirRdfStatement>();
    this.#writeRecord(record, statements);
    return [...statements.values()];
  }

  /** Expands only registered type and subproperty implications. */
  public static closure(asserted: readonly SirRdfStatement[]): readonly SirRdfStatement[] {
    const closed = new Map(asserted.map((statement) => [this.key(statement), statement]));
    const classesByIri = this.#classesByIri;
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
    // Emit the same canonical key without sorting the fixed statement shape on every pass.
    const { subject, predicate, object } = statement;
    if (
      Object.keys(object).length !== (object.kind === 'literal' ? 3 : 2) ||
      (typeof object.value === 'number' && !Number.isSafeInteger(object.value))
    )
      return CanonicalIdentity.serialize(statement);
    const term =
      object.kind === 'literal'
        ? { datatype: object.datatype, kind: object.kind, value: object.value }
        : { kind: object.kind, value: object.value };
    return JSON.stringify({ object: term, predicate, subject });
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

  static #writeRecord(
    record: SirRecord,
    statements: Map<string, SirRdfStatement>,
    plan?: AssertionPlan,
  ): void {
    if (plan) {
      for (const field of plan) {
        if ('object' in field) this.#add(statements, record.id, field.predicate, field.object);
        else this.#writeField(record, statements, field);
      }
      return;
    }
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
    for (const rule of this.#directFields.get(record.kind) ?? [])
      this.#writeField(record, statements, rule);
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

  static #writeField(
    record: SirRecord,
    statements: Map<string, SirRdfStatement>,
    rule: Field,
  ): void {
    const value = this.#read(record, rule.path);
    if (value === undefined) return;
    for (const item of Array.isArray(value) ? value : [value])
      this.#add(
        statements,
        record.id,
        rule.predicate,
        this.#object(record.id, item, rule.datatype),
      );
  }

  static #writeInverse(record: SirRecord, statements: Map<string, SirRdfStatement>): void {
    for (const rule of this.#inverseFields.get(record.kind) ?? []) {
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
