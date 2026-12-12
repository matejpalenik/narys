import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  ContractCompiler,
  CoreBindings,
  federation,
  TypeEmitter,
  VocabularyEmitter,
} from '../src/compiler.ts';
import { CanonicalJson, IdentityAllocator, SourceCoordinates } from '../src/identity.ts';
import { RdfGraph, SirRdfCodec } from '../src/rdf.ts';
import { ExampleExtraction, ExtractionContract } from '../src/extraction.ts';
import { GraphValidator, SirSnapshot } from '../src/validation.ts';
import { AdmissionError, StandardSchemaAdapter } from '../src/schema-adapter.ts';
import { TestSchema } from './schema-test-adapter.ts';
import type { Snapshot, RecordId } from '../generated/model.ts';
import { BankAccountFixture, FastifyFixture } from './fixture-source.ts';

const bank = BankAccountFixture.build();
const fastify = FastifyFixture.build();
const schema = TestSchema.create();
const policy = { fixture: true, source: bank.source, schema };
// Test mutations operate on untrusted JSON, precisely the input accepted by the admission boundary.
type MutableJson = {
  records: Record<string, unknown>[];
  associations: Record<string, unknown>[];
  ontology: { modules: string[] };
  [key: string]: unknown;
};
class Mutation {
  public static bank(): MutableJson {
    return structuredClone(bank.snapshot) as unknown as MutableJson;
  }
  public static row(input: MutableJson, kind: string): Record<string, unknown> {
    const row = input.records.find((r) => r.kind === kind);
    assert.ok(row, `Fixture lacks ${kind}`);
    return row;
  }
  public static rejects(input: unknown, phrase: string): void {
    const issues = GraphValidator.validate(input, policy);
    assert.ok(
      issues.some((i) => i.detail.includes(phrase) || i.code.includes(phrase)),
      `Missing ${phrase}; got ${JSON.stringify(issues.slice(0, 8))}`,
    );
  }
}

test('all reviewed ontology terms are represented; generated contracts are reproducible', () => {
  assert.equal(federation.classes.length, 158);
  assert.equal(federation.core.properties.length, 94);
  assert.equal(federation.properties.length, 250);
  assert.equal(federation.primaries.length, 144);
  assert.equal(federation.facets.length, 16);
  assert.equal(SirRdfCodec.associationRules.length, 84);
  CoreBindings.verify();
  const c = new ContractCompiler();
  const schema = c.generate();
  assert.equal(
    readFileSync(new URL('../generated/snapshot.schema.json', import.meta.url), 'utf8'),
    JSON.stringify(schema, null, 2) + '\n',
  );
  assert.equal(
    readFileSync(new URL('../generated/model.ts', import.meta.url), 'utf8'),
    TypeEmitter.emit(c.defs),
  );
  assert.equal(
    readFileSync(new URL('../generated/vocabulary.ts', import.meta.url), 'utf8'),
    VocabularyEmitter.emit(c),
  );
});

test('bank-account fixture passes executable SIR checks; RDF and SIR round-trip exactly under the registered closure', () => {
  assert.equal(bank.snapshot.records.length, 320);
  assert.equal(bank.snapshot.associations.length, 14);
  assert.equal(bank.originalTripleCount, 1974);
  assert.deepEqual(GraphValidator.validate(bank.snapshot, policy), []);
  const rdf = SirRdfCodec.export(bank.snapshot);
  assert.equal(rdf.triples.length, 1974);
  assert.ok(RdfGraph.equivalent(bank.expectedTriples, rdf.triples));
  const imported = SirRdfCodec.import(rdf);
  assert.equal(CanonicalJson.encode(imported), CanonicalJson.encode(bank.snapshot));
  const onDisk = JSON.parse(
    readFileSync(new URL('../generated/bank-account.sir.json', import.meta.url), 'utf8'),
  );
  assert.equal(CanonicalJson.encode(onDisk), CanonicalJson.encode(bank.snapshot));
});

test('authored Fastify fixture preserves backend specialization and qualified records without duplicate core identities', () => {
  assert.equal(fastify.snapshot.records.length, 74);
  assert.equal(fastify.snapshot.associations.length, 27);
  assert.equal(fastify.originalTripleCount, 360);
  assert.deepEqual(schema.validate(fastify.snapshot, GraphValidator.schema), []);
  assert.ok(
    fastify.snapshot.records.some(
      (r) =>
        r.kind === 'Operation' &&
        'facets' in r &&
        r.facets?.some((f) => f.kind === 'backend.HttpOperation'),
    ),
  );
  assert.ok(fastify.snapshot.records.some((r) => r.kind === 'backend.DataAccessHandoff'));
  const rdf = SirRdfCodec.export(fastify.snapshot);
  assert.equal(rdf.triples.length, 360);
  assert.ok(RdfGraph.equivalent(fastify.expectedTriples, rdf.triples));
  assert.equal(
    CanonicalJson.encode(SirRdfCodec.import(rdf)),
    CanonicalJson.encode(fastify.snapshot),
  );
  // The formal ontology fixture predates SIR's stricter gap policy. Preserve the facts, do not invent gaps to pass publication.
  const issues = GraphValidator.validate(fastify.snapshot, {
    fixture: true,
    source: fastify.source,
    schema,
  });
  assert.equal(issues.length, 2);
  assert.ok(issues.every((i) => i.detail.includes('unplaced occurrence requires a gap')));
});

test('unknown classes, fields and malformed identifiers are rejected by the closed schema', () => {
  const unknown = Mutation.bank();
  Mutation.row(unknown, 'CallSite').kind = 'CustomGraphNode';
  Mutation.rejects(unknown, 'json-schema:');
  const field = Mutation.bank();
  Mutation.row(field, 'CallSite').metadata = { anything: true };
  Mutation.rejects(field, 'json-schema:');
  const id = Mutation.bank();
  Mutation.row(id, 'CallSite').id = 'arbitrary-agent-id';
  Mutation.rejects(id, 'json-schema:');
});

test('dangling and incorrectly typed references are rejected after JSON parsing', () => {
  const dangling = Mutation.bank();
  Mutation.row(dangling, 'CallSite').targetReferenceId = 'urn:narys:sir:record:' + 'f'.repeat(64);
  Mutation.rejects(dangling, 'dangling or incorrectly typed reference');
  const wrong = Mutation.bank();
  Mutation.row(wrong, 'CallSite').targetReferenceId = Mutation.row(wrong, 'SourceRevision').id;
  Mutation.rejects(wrong, 'dangling or incorrectly typed reference');
});

test('source byte and revision identity cannot be contradicted by a wire record', () => {
  const input = Mutation.bank();
  const span = Mutation.row(input, 'SourceSpan');
  span.startByte = Number(span.startByte) + 1;
  Mutation.rejects(input, 'source digest/offsets mismatch');
  const altered = Mutation.bank();
  Mutation.row(altered, 'SourceRevision').revisionIdentifier = 'different';
  Mutation.rejects(altered, 'ID differs from revision-scoped key');
});

test('guarded flow, containment and source order are checked independently of schema shape', () => {
  const guarded = Mutation.bank();
  const transition = guarded.records.find(
    (r) => r.kind === 'ControlFlowTransition' && r.transitionKind === 'true',
  )!;
  delete transition.guardId;
  Mutation.rejects(guarded, 'conditional transition needs guard');
  const cross = Mutation.bank();
  const edge = Mutation.row(cross, 'ControlFlowTransition');
  edge.ownerId = cross.records.find((r) => r.kind === 'Callable' && r.id !== edge.ownerId)!.id;
  Mutation.rejects(cross, 'cross-callable flow');
  const cyc = Mutation.bank();
  const child = cyc.records.find(
    (r) => (r.placement as { kind?: string } | undefined)?.kind === 'child',
  )!;
  (child.placement as { parentId: string }).parentId = child.id as string;
  Mutation.rejects(cyc, 'Behavior containment: cycle');
});

test('facet eligibility uses actual asserted classification, not a potential future class', () => {
  const candidate = structuredClone(fastify.snapshot) as unknown as MutableJson;
  const op = candidate.records.find(
    (r) =>
      r.kind === 'Operation' &&
      Array.isArray(r.facets) &&
      r.facets.some((f) => (f as { kind: string }).kind === 'backend.HttpOperation'),
  )!;
  delete op.facets;
  const issues = GraphValidator.validate(candidate, {
    fixture: true,
    source: fastify.source,
    schema,
  });
  assert.ok(issues.some((i) => i.detail.includes('not admitted on actual classes')));
});

test('specialist predicates imply only registered generic predicates', () => {
  const spec = federation.properties.find((p) => p.kind === 'backend.HasHttpRequestInput')!;
  const s = 'urn:fixture:source',
    o = RdfGraph.iri('urn:fixture:target');
  const specific = { subject: s, predicate: spec.iri, object: o };
  const generic = { subject: s, predicate: CoreBindings.iri('has operation input'), object: o };
  assert.ok(RdfGraph.isSubsumed(generic, [specific, generic]));
  assert.ok(RdfGraph.equivalent([specific], [specific, generic]));
  const sql = federation.properties.find((p) => p.kind === 'sql_database.HasColumn')!;
  assert.ok(
    !RdfGraph.closure([{ ...specific, predicate: sql.iri }]).some(
      (t) => t.predicate === CoreBindings.iri('has structural part'),
    ),
  );
});

test('RDF import refuses unregistered predicates and missing source metadata', () => {
  const original = SirRdfCodec.export(bank.snapshot);
  const extra = {
    subject: original.triples[0]!.subject,
    predicate: 'urn:unknown:predicate',
    object: RdfGraph.iri(original.triples[0]!.subject),
  };
  assert.throws(
    () => SirRdfCodec.import({ ...original, triples: [...original.triples, extra] }),
    /Unknown RDF predicate/,
  );
  assert.throws(
    () =>
      SirRdfCodec.import({
        ...original,
        sidecar: { ...original.sidecar, records: original.sidecar.records.slice(1) },
      }),
    /Missing record metadata/,
  );
});

test('bounded extraction permits exact task vocabulary and rejects fabricated handles/unattached facets', () => {
  const task = ExampleExtraction.task();
  const output = ExampleExtraction.batch();
  assert.deepEqual(ExtractionContract.validate(task, output, schema), []);
  const fabricated = structuredClone(output);
  (fabricated.proposals[2]! as Record<string, unknown>).subjectHandle = 'unknown';
  assert.ok(ExtractionContract.validate(task, fabricated, schema).length > 0);
  const unattached = { ...output, proposals: output.proposals.slice(2) };
  assert.ok(
    ExtractionContract.validate(task, unattached, schema).some((x) =>
      x.detail.includes('Field subject'),
    ),
  );
  assert.throws(
    () =>
      ExtractionContract.schema({
        ...task,
        allowedPredicateIris: [CoreBindings.iri('has source path')],
      }),
    /trusted source/,
  );
  assert.throws(
    () => ExtractionContract.schema({ ...task, maxProposals: 1000 }),
    /bounded proposal count/,
  );
});

test('identity keys do not depend on newly acquired classifications; offsets are UTF-8 rather than UTF-16', () => {
  const key = IdentityAllocator.sourceModuleKey('src/service.ts');
  assert.equal(
    IdentityAllocator.record('repo', 'rev', key),
    IdentityAllocator.record('repo', 'rev', key),
  );
  assert.notEqual(
    IdentityAllocator.record('repo', 'rev', key),
    IdentityAllocator.record('repo', 'rev2', key),
  );
  const bytes = Buffer.from('aé😀\r\nsecond\n');
  const span = SourceCoordinates.range(bytes, 1, 1, 2, 3);
  assert.equal(span.startByte, 1);
  assert.equal(span.endByteExclusive, 7);
  assert.equal(SourceCoordinates.range(bytes, 1, 1).endByteExclusive, 9);
  assert.throws(() => SourceCoordinates.range(bytes, 1, 1, 2, 9));
});

test('fixture data cannot be admitted as a published production snapshot; freeze is deep', async () => {
  await assert.rejects(
    SirSnapshot.admit(
      bank.snapshot,
      policy,
      {
        async validate() {
          throw Error('must not call');
        },
      },
      {
        async validate() {
          throw Error('must not call');
        },
      },
    ),
    /Fixtures cannot be published/,
  );
  const value = SirSnapshot.freeze(structuredClone(bank.snapshot));
  assert.ok(Object.isFrozen(value));
  assert.ok(Object.isFrozen(value.records));
  assert.ok(Object.isFrozen(value.records[0]!));
});

test('module dependency closure and snapshot content digest are enforced', () => {
  const invalid = Mutation.bank();
  invalid.ontology.modules = ['software', 'nextjs_app_router'];
  Mutation.rejects(invalid, 'not dependency-closed');
  const modified = Mutation.bank();
  Mutation.row(modified, 'Callable').descriptiveName = 'renamed without a new snapshot';
  Mutation.rejects(modified, 'Snapshot digest mismatch');
});

test('generic EffectClaim remains fail-closed until an approved effect vocabulary exists', () => {
  const input = Mutation.bank();
  const claim = Mutation.row(input, 'SemanticRoleClaim');
  claim.kind = 'EffectClaim';
  delete claim.roleIri;
  claim.effectKind = 'unregistered-persistence-effect';
  Mutation.rejects(input, 'no approved generic effect-kind vocabulary');
});

test('source evidence cache is pinned to repository/revision and reads a file only once', () => {
  const calls: string[][] = [];
  const observed = {
    ...policy,
    source: {
      read(repository: string, revision: string, path: string) {
        calls.push([repository, revision, path]);
        return bank.source.read(repository, revision, path);
      },
    },
  };
  assert.deepEqual(GraphValidator.validate(bank.snapshot, observed), []);
  assert.deepEqual(calls, [
    [bank.source.manifest.repository, bank.source.manifest.revision, bank.source.path],
  ]);
});

test('one binary relationship retains multiple independent supporting contexts and round-trips', () => {
  const evidenceId = bank.snapshot.records.find((r) => r.kind === 'SourceSpan')!
    .id as RecordId<'SourceSpan'>;
  const association = bank.snapshot.associations[0]!;
  const supports = [
    {
      runId: 'fixtureImport',
      contextId: 'contextA',
      evidenceIds: [evidenceId],
      basis: 'fixture' as const,
    },
    {
      runId: 'fixtureImport',
      contextId: 'contextB',
      evidenceIds: [evidenceId],
      basis: 'fixture' as const,
    },
  ];
  const contexts = ['contextA', 'contextB'].map((id) => ({
    id,
    kind: 'domain-context' as const,
    evidenceIds: [evidenceId],
  }));
  const { snapshotId: _, ...original } = bank.snapshot;
  const body = {
    ...original,
    contexts,
    provenance: {
      ...original.provenance,
      associations: original.provenance.associations.map((p) =>
        p.associationId === association.id ? { ...p, supports } : p,
      ),
    },
  };
  const snapshot = { ...body, snapshotId: IdentityAllocator.snapshot(body) };
  assert.deepEqual(GraphValidator.validate(snapshot, policy), []);
  assert.equal(
    association.id,
    IdentityAllocator.association(association.kind, association.sourceId, association.targetId),
  );
  assert.equal(snapshot.associations.length, bank.snapshot.associations.length);
  assert.equal(
    CanonicalJson.encode(SirRdfCodec.import(SirRdfCodec.export(snapshot))),
    CanonicalJson.encode(snapshot),
  );
  const broken = { ...snapshot, contexts: contexts.slice(1) };
  Mutation.rejects(broken, 'unknown supporting context');
  Mutation.rejects(
    {
      ...snapshot,
      associations: [
        ...snapshot.associations,
        {
          ...association,
          id:
            association.id.replace(/.$/, 'f') === association.id
              ? association.id.replace(/.$/, 'e')
              : association.id.replace(/.$/, 'f'),
        },
      ],
    },
    'wrong identity',
  );
});

/** Minimal synthetic revision-only input: tests the boundary, not a real ontology/source adapter. */
class AdmissionFixture {
  public static build(): Snapshot {
    const revision = bank.snapshot.records.find((r) => r.kind === 'SourceRevision')!;
    assert.equal(revision.kind, 'SourceRevision');
    const identity = IdentityAllocator.revisionKey(
      revision.repositoryIdentifier,
      revision.revisionIdentifier,
    );
    const id = IdentityAllocator.record(
      revision.repositoryIdentifier,
      revision.revisionIdentifier,
      identity,
    ) as RecordId<'SourceRevision'>;
    const record = { ...revision, id, identity };
    const { snapshotId: _, ...original } = structuredClone(bank.snapshot);
    const body: Omit<Snapshot, 'snapshotId'> = {
      ...original,
      sourceRevisionId: id,
      records: [record],
      associations: [],
      contexts: [],
      coverage: [],
      provenance: { runs: original.provenance.runs, facts: [], associations: [] },
    };
    const triples = SirRdfCodec.export({
      ...body,
      snapshotId: IdentityAllocator.snapshot(body),
    }).triples;
    const supported = {
      ...body,
      provenance: {
        ...body.provenance,
        facts: triples.map((t) => ({
          subjectId: id,
          predicateIri: t.predicate as Snapshot['provenance']['facts'][number]['predicateIri'],
          object: t.object as Snapshot['provenance']['facts'][number]['object'],
          supports: [{ runId: 'fixtureImport', evidenceIds: [], basis: 'deterministic' as const }],
        })),
      },
    };
    return { ...supported, snapshotId: IdentityAllocator.snapshot(supported) };
  }
}

test('admission freezes the exact clone before graph checks and asynchronous adapters', async () => {
  const input = AdmissionFixture.build();
  const expected = CanonicalJson.encode(input);
  const admitted = await SirSnapshot.admit(
    input,
    { schema, source: bank.source },
    {
      async validate(dto) {
        assert.ok(Object.isFrozen(dto));
        assert.ok(Object.isFrozen(dto.triples));
        assert.ok(Object.isFrozen(dto.triples[0]!));
        assert.ok(Object.isFrozen(dto.ontology.modules));
        // The caller can change its own object during verification, not the snapshot being verified.
        (input.ontology.modules as string[]).push('frontend');
        await Promise.resolve();
        return {
          federationSha256: federation.pins.federationSha256,
          executedModules: ['software'],
          violations: [],
        };
      },
    },
    {
      async validate(snapshot) {
        assert.ok(Object.isFrozen(snapshot.records[0]!));
        assert.throws(() => {
          (snapshot.records as unknown[]).pop();
        }, TypeError);
        assert.equal(CanonicalJson.encode(snapshot), expected);
        return [];
      },
    },
  );
  assert.equal(CanonicalJson.encode(admitted.value), expected);
});

test('standard schema adapter fails closed with structured errors when its compiler cannot execute', () => {
  const missing = new StandardSchemaAdapter({
    compile() {
      throw Error('validator unavailable');
    },
  });
  assert.equal(missing.validate({}, GraphValidator.schema)[0]?.code, 'json-schema:unavailable');
});

test('all extraction assertion variants carry bounded supporting context and reject unknown handles', () => {
  const task = ExampleExtraction.task();
  const original = ExampleExtraction.batch();
  const output = {
    ...original,
    proposals: original.proposals.map((p) => ({ ...p, contextHandle: 'unregisteredContext' })),
  };
  const issues = ExtractionContract.validate(task, output, schema);
  assert.ok(
    issues.some((i) => i.code.startsWith('json-schema:') && i.code !== 'json-schema:unavailable'),
  );
});

/** Synthetic two-origin test: independent pinned bytes, identical relative path and byte coordinates. */
class MultiOriginEvidenceFixture {
  public static build() {
    const root = AdmissionFixture.build();
    const primary = root.records.find((r) => r.kind === 'SourceRevision')!;
    assert.equal(primary.kind, 'SourceRevision');
    const repository = primary.repositoryIdentifier,
      revision = primary.revisionIdentifier;
    const dependencyRepository = 'npm:fixture-package',
      dependencyRevision = 'sha256:' + CanonicalJson.sha('fixture-package-v1');
    const identity = IdentityAllocator.revisionKey(dependencyRepository, dependencyRevision);
    const dependencyId = IdentityAllocator.record(
      repository,
      revision,
      identity,
    ) as RecordId<'SourceRevision'>;
    const dependency: Extract<Snapshot['records'][number], { kind: 'SourceRevision' }> = {
      kind: 'SourceRevision',
      id: dependencyId,
      identity,
      repositoryIdentifier: dependencyRepository,
      revisionIdentifier: dependencyRevision,
      evidenceIds: [],
    };
    const path = 'src/shared.ts';
    const rootBytes = Buffer.from('const a=1;\n'),
      dependencyBytes = Buffer.from('const b=2;\n');
    const makeSpan = (origin: typeof primary, bytes: Buffer) => {
      const range = SourceCoordinates.range(bytes, 1, 1);
      const identity = IdentityAllocator.spanKey(
        origin.repositoryIdentifier,
        origin.revisionIdentifier,
        path,
        range.startByte,
        range.endByteExclusive,
        'line',
      );
      const span: Extract<Snapshot['records'][number], { kind: 'SourceSpan' }> = {
        kind: 'SourceSpan',
        id: IdentityAllocator.record(repository, revision, identity) as RecordId<'SourceSpan'>,
        identity,
        evidenceIds: [],
        revisionId: origin.id,
        path,
        startLine: 1,
        endLine: 1,
        granularity: 'line',
        ...range,
        fileSha256: range.fileSha256 as Extract<
          Snapshot['records'][number],
          { kind: 'SourceSpan' }
        >['fileSha256'],
      };
      return span;
    };
    const local = makeSpan(primary, rootBytes),
      external = makeSpan(dependency, dependencyBytes);
    const { snapshotId: _, ...original } = root;
    const body: Omit<Snapshot, 'snapshotId'> = {
      ...original,
      records: [primary, dependency, local, external],
      provenance: { ...original.provenance, facts: [] },
    };
    const facts = SirRdfCodec.export({
      ...body,
      snapshotId: IdentityAllocator.snapshot(body),
    }).triples.map((t) => ({
      subjectId: t.subject as RecordId,
      predicateIri: t.predicate as Snapshot['provenance']['facts'][number]['predicateIri'],
      object: t.object as Snapshot['provenance']['facts'][number]['object'],
      supports: [{ runId: 'fixtureImport', evidenceIds: [], basis: 'deterministic' as const }],
    }));
    const supported = { ...body, provenance: { ...body.provenance, facts } };
    const snapshot = { ...supported, snapshotId: IdentityAllocator.snapshot(supported) };
    const calls: string[][] = [];
    const reader = {
      read(repo: string, rev: string, p: string) {
        calls.push([repo, rev, p]);
        if (p !== path) return undefined;
        if (repo === repository && rev === revision) return rootBytes;
        if (repo === dependencyRepository && rev === dependencyRevision) return dependencyBytes;
        return undefined;
      },
    };
    const verifyEvidenceRevision = (origin: typeof dependency) =>
      origin.repositoryIdentifier === dependencyRepository &&
      origin.revisionIdentifier === dependencyRevision;
    return {
      snapshot,
      calls,
      reader,
      verifyEvidenceRevision,
      local,
      external,
      dependency,
      rootBytes,
      dependencyBytes,
    };
  }
}

test('primary snapshot accepts independently authorized pinned evidence origins without span identity collisions', () => {
  const f = MultiOriginEvidenceFixture.build();
  assert.notEqual(f.local.id, f.external.id);
  assert.equal(f.local.startByte, f.external.startByte);
  assert.equal(f.local.endByteExclusive, f.external.endByteExclusive);
  const issues = GraphValidator.validate(f.snapshot, {
    schema,
    source: f.reader,
    verifyEvidenceRevision: f.verifyEvidenceRevision,
  });
  assert.deepEqual(issues, []);
  assert.equal(f.calls.length, 2);
  assert.equal(
    CanonicalJson.encode(SirRdfCodec.import(SirRdfCodec.export(f.snapshot))),
    CanonicalJson.encode(f.snapshot),
  );
});

test('unauthorized external evidence origins fail closed before any external file read', () => {
  const f = MultiOriginEvidenceFixture.build();
  const issues = GraphValidator.validate(f.snapshot, { schema, source: f.reader });
  assert.ok(
    issues.some((i) => i.detail.includes('Additional evidence revision is not authorized')),
  );
  assert.ok(issues.some((i) => i.detail.includes('absent or unauthorized evidence revision')));
  assert.ok(f.calls.every((c) => c[0] !== f.dependency.repositoryIdentifier));
});

test('external spans must be verified against their own origin, not same-path primary bytes', () => {
  const f = MultiOriginEvidenceFixture.build();
  const issues = GraphValidator.validate(f.snapshot, {
    schema,
    source: {
      read() {
        return f.rootBytes;
      },
    },
    verifyEvidenceRevision: f.verifyEvidenceRevision,
  });
  assert.ok(
    issues.some(
      (i) => i.subject === f.external.id && i.detail.includes('source digest/offsets mismatch'),
    ),
  );
});

test('two source revision records cannot identify the same immutable evidence origin', () => {
  const f = MultiOriginEvidenceFixture.build();
  const duplicate = {
    ...f.dependency,
    id: IdentityAllocator.record(
      'arbitrary',
      'duplicate',
      f.dependency.identity,
    ) as RecordId<'SourceRevision'>,
  };
  const invalid = { ...f.snapshot, records: [...f.snapshot.records, duplicate] };
  const issues = GraphValidator.validate(invalid, {
    schema,
    source: f.reader,
    verifyEvidenceRevision: f.verifyEvidenceRevision,
  });
  assert.ok(issues.some((i) => i.detail.includes('Duplicate evidence source revision')));
});
