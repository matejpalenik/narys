'use strict';
const { hash } = require('node:crypto');
const { worker, I, M, assert } = require('../qualification/reference/baseline/env.cjs');
const { series } = require('../qualification/reference/identity.cjs');
const { SirSnapshotSchema } = worker(
  '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema',
);
const schema = worker('@narys/semantic-model/snapshot.schema.json');
const defs = schema.$defs;
const limit = 262144;
const recordPattern = defs.FactProvenance.properties.subjectId.pattern;
const root = schema.$id + '#/$defs/';
const dispatch = { type: 'object', discriminator: { propertyName: 'kind' } };

// Each permitted record is a closed product. Only top-level ID slots with
// a verified reference grammar and the independently checked identity vary.
// Nested slots stay exact. Never normalize a string because it looks like an ID.
function products(ajv) {
  const result = new Map();
  for (const { $ref } of defs.SirRecord.oneOf) {
    const name = $ref.split('/').at(-1),
      def = defs[name],
      kind = def.properties.kind.const;
    if (
      def.type !== 'object' ||
      def.additionalProperties !== false ||
      !Object.keys(def).every((k) =>
        ['type', 'properties', 'required', 'additionalProperties'].includes(k),
      )
    )
      continue;
    const fields = new Map();
    for (const [field, rule] of Object.entries(def.properties)) {
      const term = rule.type === 'array' ? rule.items : rule;
      const identity = field === 'identity' && rule.$ref === '#/$defs/IdentityKey';
      if (
        !identity &&
        !(term?.type === 'string' && term.pattern === recordPattern && term['x-sir-targetKinds'])
      )
        continue;
      // A literal, a vocabulary value or a projection of part of the identity
      // cannot use the reference substitution. A new mapping fails closed.
      const mappings = M.fields.filter(
        (f) => (f.kinds === '*' || f.kinds.includes(kind)) && f.path.split('.')[0] === field,
      );
      if (mappings.some((f) => identity || f.path !== field || f.datatype !== null || f.vocabulary))
        continue;
      const check = ajv.getSchema(root + name + '/properties/' + field);
      assert(check);
      fields.set(field, check);
    }
    if (fields.has('id') && fields.has('identity')) result.set(kind, fields);
  }
  return result;
}

// Keep the original array, minimum size, uniqueItems and full container
// checks. Only the two item validators move to the streaming pass.
function validators() {
  const { ajv } = new SirSnapshotSchema();
  const props = defs.Snapshot.properties;
  assert.deepEqual(props.records, {
    type: 'array',
    items: { $ref: '#/$defs/SirRecord' },
    uniqueItems: true,
    minItems: 1,
  });
  assert.deepEqual(props.provenance.properties.facts, {
    type: 'array',
    items: { $ref: '#/$defs/FactProvenance' },
    uniqueItems: true,
    minItems: 0,
  });
  assert.deepEqual(defs.FactObject.oneOf[0], {
    type: 'object',
    properties: {
      kind: { const: 'iri' },
      value: { type: 'string', minLength: 1, pattern: '^[A-Za-z][A-Za-z0-9+.-]*:' },
    },
    required: ['kind', 'value'],
    additionalProperties: false,
  });
  assert.equal(recordPattern, '^urn:narys:sir:record:[a-f0-9]{64}$');
  const id = schema.$id + ':private-receipts-v1';
  const envelope = ajv.compile({
    ...schema,
    $id: id,
    $defs: {
      ...defs,
      Snapshot: {
        ...defs.Snapshot,
        properties: { ...props, records: { ...props.records, items: {} } },
      },
      SirRecord: { ...defs.SirRecord, ...dispatch },
      Association: { ...defs.Association, ...dispatch },
    },
  });
  const record = ajv.getSchema(id + '#/$defs/SirRecord'),
    fact = ajv.getSchema(root + 'FactProvenance'),
    supports = ajv.getSchema(root + 'FactProvenance/properties/supports'),
    subject = ajv.getSchema(root + 'FactProvenance/properties/subjectId');
  assert(record && fact && supports && subject);
  return { record, fact, supports, subject, envelope, products: products(ajv) };
}

function domain(body) {
  return hash(
    'sha256',
    I.serialize([body.schemaVersion, body.analysisMode, body.ontology], 'preserve'),
  );
}

// The only additional state between successful checks is digest -> size.
// Zero proves the record shape only. Positive sizes also prove a direct
// deterministic group. A cache entry has no authority outside this session.
class Batch {
  #domain;
  #prior;
  #capacity;
  #checks;
  #admit = new Map();
  #keys = new WeakMap();
  #run;
  #ordered = series();
  #collect;
  #skipped = 0;
  #inspected = 0;
  #ready = false;
  #sealed = false;
  counts = {
    checkedRecords: 0,
    reusedRecords: 0,
    checkedSubjects: 0,
    reusedSubjects: 0,
    checkedFacts: 0,
    reusedFacts: 0,
    nonlocal: 0,
    bindings: 0,
    evicted: 0,
    entries: 0,
  };
  constructor(prior, capacity = limit) {
    assert(Number.isSafeInteger(capacity) && capacity >= 0 && capacity <= limit);
    this.#capacity = capacity;
    this.#prior = prior;
    this.#checks = validators();
  }
  key(r) {
    if (
      !this.#capacity ||
      r.kind === 'SourceRevision' ||
      'extensions' in r ||
      'facets' in r ||
      'contextId' in r
    )
      return null;
    const fields = this.#checks.products.get(r.kind);
    if (!fields) return null;
    // Preserve the alias partition, repetition, array order, property
    // presence and raw literal bytes. ID numbers live only in this subject.
    const refs = new Map();
    const slot = (id) => {
      if (!refs.has(id)) refs.set(id, refs.size);
      return refs.get(id);
    };
    const rows = [];
    for (const name of Object.keys(r)) {
      const v = r[name];
      if (!fields.has(name)) rows.push([name, v]);
      else if (name === 'identity') rows.push([name]);
      else rows.push([name, Array.isArray(v) ? v.map(slot) : slot(v)]);
    }
    return hash('sha256', I.serialize(rows, 'preserve'));
  }
  prepare(body, collect) {
    assert(!this.#ready);
    this.#run = body.provenance.runs[0].id;
    // Snapshot selection can alter the allowed mapping across revisions.
    // Include the complete selected ontology even under an identical release.
    this.#domain = domain(body);
    this.#prior = this.#prior?.domain === this.#domain ? this.#prior.entries : new Map();
    this.#collect = collect;
    for (const r of body.records) {
      assert(Object.isFrozen(r), 'unfrozen record');
      const key = this.key(r);
      if (key !== null) this.#keys.set(r, key);
      if (key !== null && this.#prior.has(key)) {
        for (const [name, check] of this.#checks.products.get(r.kind)) {
          if (!Object.hasOwn(r, name)) continue;
          assert(check(r[name]), 'invalid dynamic record field ' + name);
          this.counts.bindings++;
        }
        this.counts.reusedRecords++;
      } else {
        assert(this.#checks.record(r), 'invalid record');
        this.counts.checkedRecords++;
      }
    }
    this.#ready = true;
    return this.#checks;
  }
  // Invoked by the independent generator only for a currently local subject.
  skip(r) {
    const reuse = this.#prior.get(this.#keys.get(r)) > 0;
    if (reuse) this.#skipped++;
    return reuse;
  }
  emit(fact) {
    this.#ordered.add(fact);
    this.#collect(fact);
  }
  graph(original) {
    return {
      verify: (body, checks) =>
        original.verify(body, {
          get: checks.get,
          inspect: (group) => {
            const { record: r, localOnly, statements, associations } = group;
            const key = this.#keys.get(r);
            const prior = key && this.#prior.get(key);
            if (!localOnly) this.counts.nonlocal++;
            if (localOnly && prior > 0) {
              assert.equal(associations.size, 0);
              assert.equal(statements.length, prior, 'stale direct assertion count');
              const supports = [
                { runId: this.#run, basis: 'deterministic', evidenceIds: r.evidenceIds },
              ];
              assert(
                this.#checks.subject(r.id) && this.#checks.supports(supports),
                'invalid current support',
              );
              // Rebind the same checked recipe to the fresh graph. The subject
              // and every target are still verified by SirGraphIntegrity.
              for (const { subject, predicate, object } of statements) {
                assert.equal(subject, r.id);
                this.emit({ subjectId: r.id, predicateIri: predicate, object, supports });
              }
              this.counts.reusedSubjects++;
              this.counts.reusedFacts += prior;
            } else {
              checks.inspect(group);
              this.counts.checkedSubjects++;
            }
            if (key !== undefined) {
              if (this.#admit.has(key) || this.#admit.size < this.#capacity) {
                const n = localOnly ? statements.length : 0;
                const known = this.#admit.get(key);
                if (known && n) assert.equal(known, n, 'conflicting receipt sizes');
                this.#admit.set(key, n || known || 0);
              } else this.counts.evicted++;
            }
            this.#inspected++;
          },
        }),
    };
  }
  finish(misses) {
    assert.equal(this.#skipped, this.counts.reusedSubjects, 'local selection differs');
    assert.equal(this.#inspected, this.counts.checkedRecords + this.counts.reusedRecords);
    this.counts.checkedFacts = misses;
    this.counts.entries = this.#admit.size;
    const facts = this.#ordered.finish();
    assert.equal(facts.n, misses + this.counts.reusedFacts);
    this.#sealed = true;
    return facts;
  }
  next() {
    assert(this.#sealed, 'unfinished checks');
    return { domain: this.#domain, entries: this.#admit };
  }
}
module.exports = { Batch, domain };
