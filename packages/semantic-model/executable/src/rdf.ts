import { CoreBindings, federation, RDF_TYPE, XSD } from './compiler.ts';
import { CanonicalJson, IdentityAllocator } from './identity.ts';
import type {
  Association,
  IdentityKey,
  RecordId,
  SirRecord,
  Snapshot,
} from '../generated/model.ts';
import { RecordKinds } from '../generated/vocabulary.ts';

export type RdfObject =
  | { readonly kind: 'iri'; readonly value: string }
  | {
      readonly kind: 'literal';
      readonly datatype: string;
      readonly value: string | number | boolean;
    };
export interface RdfTriple {
  readonly subject: string;
  readonly predicate: string;
  readonly object: RdfObject;
}
export interface RecordMetadata {
  readonly id: RecordId;
  readonly identity: IdentityKey;
  readonly contextId?: string;
  readonly facetEvidence?: readonly {
    readonly kind: string;
    readonly evidenceIds: readonly RecordId<typeof RecordKinds.SourceSpan>[];
  }[];
  readonly span?: {
    readonly fileSha256: string;
    readonly startByte: number;
    readonly endByteExclusive: number;
    readonly granularity: 'line' | 'column';
  };
}
export interface RdfSidecar {
  readonly envelope: Omit<Snapshot, 'records' | 'associations'>;
  readonly records: readonly RecordMetadata[];
  // Assertion-level supporting contexts and evidence live in the envelope provenance.
  readonly associations: readonly Association[];
}
export interface RdfPackage {
  readonly triples: readonly RdfTriple[];
  readonly sidecar: RdfSidecar;
}
type MutableRecord = Record<string, unknown> & { id: string; kind: string; evidenceIds: unknown[] };

export class RdfGraph {
  public static iri(value: string): RdfObject {
    return { kind: 'iri', value };
  }
  public static literal(value: unknown, datatype: string): RdfObject {
    if (
      (datatype === XSD + 'string' && typeof value === 'string') ||
      (datatype === XSD + 'integer' && typeof value === 'number' && Number.isSafeInteger(value)) ||
      (datatype === XSD + 'boolean' && typeof value === 'boolean')
    )
      return { kind: 'literal', datatype, value };
    throw Error(`Invalid RDF literal for ${datatype}`);
  }
  public static key(t: RdfTriple): string {
    return CanonicalJson.encode(t);
  }
  public static unique(triples: readonly RdfTriple[]): RdfTriple[] {
    return [...new Map(triples.map((t) => [this.key(t), t])).values()].sort((a, b) =>
      this.key(a).localeCompare(this.key(b)),
    );
  }
  public static closure(triples: readonly RdfTriple[]): RdfTriple[] {
    const expanded: RdfTriple[] = [...triples];
    for (const t of triples) {
      if (t.predicate === RDF_TYPE && t.object.kind === 'iri')
        for (const c of federation.ancestors(t.object.value))
          expanded.push({ ...t, object: this.iri(c) });
      const todo = [
        ...(federation.properties.find((p) => p.iri === t.predicate)?.superPropertyIris ?? []),
      ];
      const seen = new Set<string>();
      while (todo.length) {
        const p = todo.pop()!;
        if (seen.has(p)) continue;
        seen.add(p);
        expanded.push({ ...t, predicate: p });
        todo.push(...(federation.properties.find((x) => x.iri === p)?.superPropertyIris ?? []));
      }
    }
    return this.unique(expanded);
  }
  public static equivalent(a: readonly RdfTriple[], b: readonly RdfTriple[]): boolean {
    const x = this.closure(a)
        .map((t) => this.key(t))
        .sort(),
      y = this.closure(b)
        .map((t) => this.key(t))
        .sort();
    return x.length === y.length && x.every((v, i) => v === y[i]);
  }
  public static isSubsumed(t: RdfTriple, triples: readonly RdfTriple[]): boolean {
    // Drop redundant generic assertions only if another asserted registered predicate implies the same fact.
    if (!federation.properties.some((p) => p.superPropertyIris.includes(t.predicate))) return false;
    return triples.some(
      (other) =>
        other.subject === t.subject &&
        other.predicate !== t.predicate &&
        CanonicalJson.encode(other.object) === CanonicalJson.encode(t.object) &&
        this.closure([other]).some((x) => this.key(x) === this.key(t)),
    );
  }
}

export class WireFields {
  public static get(record: unknown, path: string): unknown {
    return path
      .split('.')
      .reduce<unknown>(
        (o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined),
        record,
      );
  }
  public static set(
    record: Record<string, unknown>,
    path: string,
    value: unknown,
    many = false,
  ): void {
    const keys = path.split('.');
    let cursor = record;
    for (const key of keys.slice(0, -1)) {
      if (cursor[key] === undefined) cursor[key] = {};
      if (typeof cursor[key] !== 'object' || cursor[key] === null || Array.isArray(cursor[key]))
        throw Error(`Invalid nested field ${path}`);
      cursor = cursor[key] as Record<string, unknown>;
    }
    const last = keys.at(-1)!;
    if (many) {
      const values = (cursor[last] ?? []) as unknown[];
      if (!Array.isArray(values)) throw Error(`Not a set ${path}`);
      if (!values.some((v) => CanonicalJson.encode(v) === CanonicalJson.encode(value)))
        values.push(value);
      cursor[last] = values;
    } else {
      if (
        cursor[last] !== undefined &&
        CanonicalJson.encode(cursor[last]) !== CanonicalJson.encode(value)
      )
        throw Error(`Conflicting scalar field ${path}`);
      cursor[last] = value;
    }
  }
}

export class SirRdfCodec {
  public static readonly associationRules = [
    ...CoreBindings.associations,
    ...federation.properties
      .filter((p) => p.representation === 'typed-association')
      .map((p) => ({
        kind: p.kind,
        iri: p.iri,
        sourceIris: p.allowedSubjectClassIris,
        targetIris: p.allowedTargetClassIris ?? [],
        module: p.module,
      })),
  ];
  public static export(snapshot: Snapshot): RdfPackage {
    const triples: RdfTriple[] = [];
    const emit = (s: string, p: string, o: RdfObject) =>
      triples.push({ subject: s, predicate: p, object: o });
    const link = (s: string, label: string, o: string) =>
      emit(s, CoreBindings.iri(label), RdfGraph.iri(o));
    const recordMeta: RecordMetadata[] = [];
    for (const row of snapshot.records) {
      const r = row as unknown as MutableRecord;
      const facets = (r.facets ?? []) as { kind: string; evidenceIds: RecordId<typeof RecordKinds.SourceSpan>[] }[];
      const primaryIri = federation.byKind.get(r.kind)!.iri;
      // Emit the primary type only if not implied by an explicitly classified facet.
      if (
        !facets.some((f) =>
          federation.ancestors(federation.byKind.get(f.kind)!.iri).has(primaryIri),
        )
      )
        emit(r.id, RDF_TYPE, RdfGraph.iri(primaryIri));
      for (const f of facets)
        emit(r.id, RDF_TYPE, RdfGraph.iri(federation.byKind.get(f.kind)!.iri));
      for (const binding of CoreBindings.fields) {
        if (!CoreBindings.matches(binding, r.kind)) continue;
        const value = WireFields.get(r, binding.path);
        if (value === undefined) continue;
        const p = federation.coreByLabel.get(binding.label)!;
        const values = binding.many ? (value as readonly unknown[]) : [value];
        for (const v of values) {
          if (binding.direction === 'inverse') emit(v as string, p.iri, RdfGraph.iri(r.id));
          else if (p.propertyKind === 'object') emit(r.id, p.iri, RdfGraph.iri(v as string));
          else emit(r.id, p.iri, RdfGraph.literal(v, CoreBindings.datatype(p)));
        }
      }
      const placement = r.placement as
        { kind: string; parentId?: string; exceptionRole?: string } | undefined;
      if (placement?.kind === 'root') link(r.ownerId as string, 'has body', r.id);
      if (placement?.kind === 'child') {
        link(placement.parentId!, 'contains behavior', r.id);
        const exceptionLabel =
          placement.exceptionRole === 'protected'
            ? 'has protected region'
            : placement.exceptionRole === 'catch'
              ? 'has catch clause'
              : placement.exceptionRole === 'finally'
                ? 'has finally clause'
                : undefined;
        if (exceptionLabel) link(placement.parentId!, exceptionLabel, r.id);
      }
      for (const [key, values] of Object.entries(
        (r.extensions ?? {}) as Record<string, unknown[]>,
      )) {
        const p = federation.properties.find(
          (p) => p.fieldKey === key && p.representation !== 'typed-association',
        );
        if (!p) throw Error(`Unknown extension field ${key}`);
        for (const v of values)
          emit(
            r.id,
            p.iri,
            p.representation === 'literal-field'
              ? RdfGraph.literal(v, p.literalDatatypes![0]!)
              : RdfGraph.iri(v as string),
          );
      }
      recordMeta.push({
        id: row.id,
        identity: row.identity,
        ...(r.contextId ? { contextId: r.contextId as string } : {}),
        ...(facets.length ? { facetEvidence: facets } : {}),
        ...(r.kind === RecordKinds.SourceSpan
          ? {
              span: {
                fileSha256: r.fileSha256 as string,
                startByte: r.startByte as number,
                endByteExclusive: r.endByteExclusive as number,
                granularity: r.granularity as 'line' | 'column',
              },
            }
          : {}),
      });
    }
    for (const association of snapshot.associations) {
      const rule = this.associationRules.find((a) => a.kind === association.kind);
      if (!rule) throw Error(`Unknown association ${association.kind}`);
      emit(association.sourceId, rule.iri, RdfGraph.iri(association.targetId));
    }
    const { records: _, associations: __, ...envelope } = snapshot;
    return {
      triples: RdfGraph.unique(triples),
      sidecar: { envelope, records: recordMeta, associations: snapshot.associations },
    };
  }
  public static classification(
    triples: readonly RdfTriple[],
    subject: string,
  ): { kind: string; facets: string[] } {
    const declared = triples
      .filter((t) => t.subject === subject && t.predicate === RDF_TYPE)
      .map((t) => {
        if (t.object.kind !== 'iri') throw Error('rdf:type must be an IRI');
        const c = federation.byIri.get(t.object.value);
        if (!c) throw Error(`Unregistered class ${t.object.value}`);
        return c;
      });
    const impliedCore = declared
      .filter((c) => c.representation === 'facet-only')
      .flatMap((c) => c.allowedPrimaryCoreKinds ?? [])
      .map((k) => federation.byKind.get(k)!)
      .filter((c) => c && federation.primary(c.kind));
    const allPrimary = [
      ...new Map(
        [...declared.filter((c) => federation.primary(c.kind)), ...impliedCore].map((c) => [
          c.kind,
          c,
        ]),
      ).values(),
    ];
    const primary = allPrimary.filter(
      (c) =>
        !allPrimary.some(
          (other) => other.kind !== c.kind && federation.ancestors(other.iri).has(c.iri),
        ),
    );
    // Prefer a concrete core participant when explicit compatible facets share its identity.
    primary.sort(
      (a, b) =>
        Number(a.module !== 'software') - Number(b.module !== 'software') ||
        (a.iri < b.iri ? -1 : 1),
    );
    const base = primary[0];
    if (!base) throw Error(`No concrete primary kind for ${subject}`);
    const nonInherited = declared.filter(
      (c) =>
        c.kind !== base.kind &&
        !federation.ancestors(base.iri).has(c.iri) &&
        !declared.some(
          (other) => other.kind !== c.kind && federation.ancestors(other.iri).has(c.iri),
        ),
    );
    const compatible = federation.permittedFacets(base.kind).map((f) => f.kind);
    if (nonInherited.some((c) => !compatible.includes(c.kind)))
      throw Error(`Unsupported class combination on ${subject}`);
    return { kind: base.kind, facets: nonInherited.map((c) => c.kind).sort() };
  }
  /** Import requires non-ontology metadata supplied by a trusted source-aware adapter. Never synthesize missing evidence or provenance. */
  public static import(bundle: RdfPackage): Snapshot {
    const triples = RdfGraph.unique(bundle.triples);
    const byId = new Map<string, MutableRecord>();
    const metaById = new Map(bundle.sidecar.records.map((r) => [r.id, r]));
    if (metaById.size !== bundle.sidecar.records.length) throw Error('Duplicate record metadata');
    const subjects = [
      ...new Set(triples.filter((t) => t.predicate === RDF_TYPE).map((t) => t.subject)),
    ];
    for (const subject of subjects) {
      const classification = this.classification(triples, subject);
      const metadata = metaById.get(subject as RecordId);
      if (!metadata) throw Error(`Missing record metadata ${subject}`);
      const r: MutableRecord = {
        id: subject,
        kind: classification.kind,
        identity: metadata.identity,
        evidenceIds: [],
        ...(metadata.contextId ? { contextId: metadata.contextId } : {}),
        ...(metadata.span ?? {}),
      };
      if (classification.facets.length) {
        r.facets = classification.facets.map((kind) => {
          const f = metadata.facetEvidence?.find((x) => x.kind === kind);
          if (!f) throw Error(`Missing facet evidence ${subject}:${kind}`);
          return f;
        });
      }
      if ((metadata.facetEvidence?.length ?? 0) !== classification.facets.length)
        throw Error(`Unmatched facet metadata ${subject}`);
      for (const b of CoreBindings.fields)
        if (b.many && CoreBindings.matches(b, r.kind)) WireFields.set(r, b.path, [], false);
      byId.set(subject, r);
    }
    if (byId.size !== metaById.size) throw Error('Unmatched record metadata');
    const get = (id: string) => {
      const r = byId.get(id);
      if (!r) throw Error(`Unknown RDF subject/target ${id}`);
      return r;
    };
    const target = (o: RdfObject) => {
      if (o.kind !== 'iri') throw Error('Expected IRI');
      return o.value;
    };
    const associationTriples = new Set<string>();
    for (const a of bundle.sidecar.associations) {
      const p = this.associationRules.find((x) => x.kind === a.kind);
      if (!p) throw Error('Unknown association in sidecar');
      associationTriples.add(
        RdfGraph.key({ subject: a.sourceId, predicate: p.iri, object: RdfGraph.iri(a.targetId) }),
      );
    }
    const seenAssociations = new Set<string>();
    for (const t of triples) {
      if (t.predicate === RDF_TYPE) continue;
      // Registered generic entailments do not create competing canonical associations.
      if (RdfGraph.isSubsumed(t, triples) && !associationTriples.has(RdfGraph.key(t))) continue;
      const source = get(t.subject);
      const assoc = this.associationRules.find((a) => a.iri === t.predicate);
      if (assoc) {
        target(t.object);
        const key = RdfGraph.key(t);
        if (!associationTriples.has(key)) throw Error(`Missing association metadata ${key}`);
        seenAssociations.add(key);
        continue;
      }
      const specialist = federation.properties.find((p) => p.iri === t.predicate);
      if (specialist) {
        if (!specialist.fieldKey) throw Error(`No registered field for ${specialist.kind}`);
        const value =
          specialist.representation === 'literal-field'
            ? RdfGraph.literal(t.object.value, specialist.literalDatatypes![0]!).value
            : target(t.object);
        if (
          specialist.representation === 'literal-field' &&
          (t.object.kind !== 'literal' || t.object.datatype !== specialist.literalDatatypes![0])
        )
          throw Error('Wrong specialist literal datatype');
        // Field keys contain dots; they are atomic, not nested path segments.
        const ext = (source.extensions ??= {}) as Record<string, unknown[]>;
        const values = (ext[specialist.fieldKey] ??= []);
        values.push(value);
        ext[specialist.fieldKey] = values;
        continue;
      }
      const core = federation.core.properties.find((p) => p.iri === t.predicate);
      if (!core) throw Error(`Unknown RDF predicate ${t.predicate}`);
      if (core.label === 'has body') {
        const child = get(target(t.object));
        WireFields.set(child, 'placement.kind', 'root');
        WireFields.set(child, 'ownerId', source.id);
        continue;
      }
      if (core.label === 'contains behavior') {
        const child = get(target(t.object));
        WireFields.set(child, 'placement.kind', 'child');
        WireFields.set(child, 'placement.parentId', source.id);
        continue;
      }
      const exceptionRole =
        core.label === 'has protected region'
          ? 'protected'
          : core.label === 'has catch clause'
            ? 'catch'
            : core.label === 'has finally clause'
              ? 'finally'
              : undefined;
      if (exceptionRole) {
        const child = get(target(t.object));
        WireFields.set(child, 'placement.kind', 'child');
        WireFields.set(child, 'placement.parentId', source.id);
        WireFields.set(child, 'placement.exceptionRole', exceptionRole);
        continue;
      }
      const binding = CoreBindings.fields.find(
        (b) =>
          b.label === core.label &&
          CoreBindings.matches(
            b,
            b.direction === 'inverse' ? get(target(t.object)).kind : source.kind,
          ),
      );
      if (!binding)
        throw Error(`Predicate lacks applicable record mapping ${source.kind}:${core.label}`);
      const row = binding.direction === 'inverse' ? get(target(t.object)) : source;
      let value: unknown;
      if (binding.direction === 'inverse') value = source.id;
      else if (core.propertyKind === 'object') value = target(t.object);
      else {
        if (t.object.kind !== 'literal' || t.object.datatype !== CoreBindings.datatype(core))
          throw Error(`Wrong core literal datatype ${core.label}`);
        value = t.object.value;
      }
      WireFields.set(row, binding.path, value, binding.many);
    }
    if (seenAssociations.size !== associationTriples.size)
      throw Error('Unmatched association metadata or redundant generic association');
    const result = {
      ...bundle.sidecar.envelope,
      records: [...byId.values()] as unknown as SirRecord[],
      associations: bundle.sidecar.associations,
    };
    if (!RdfGraph.equivalent(triples, this.export(result).triples))
      throw Error('RDF import did not preserve registered semantic closure');
    return result;
  }
  public static fixtureAssociation(
    kind: string,
    sourceId: RecordId,
    targetId: RecordId,
  ): Association {
    // Test adapter only: direct RDF edges lack independent SIR provenance metadata.
    return {
      kind,
      sourceId,
      targetId,
      id: IdentityAllocator.association(kind, sourceId, targetId),
    } as Association;
  }
}
