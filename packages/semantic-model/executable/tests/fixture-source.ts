import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CoreBindings, federation, RDF_TYPE, VERSION, XSD } from '../src/compiler.ts';
import {
  CanonicalJson,
  IdentityAllocator,
  SourceCoordinates,
  type SourceReader,
} from '../src/identity.ts';
import {
  RdfGraph,
  SirRdfCodec,
  type RdfTriple,
  type RdfObject,
  type RecordMetadata,
  type RdfPackage,
} from '../src/rdf.ts';
import type {
  Association,
  Coverage,
  FactProvenance,
  RecordId,
  Snapshot,
} from '../generated/model.ts';
import { RecordKinds } from '../generated/vocabulary.ts';

const ontologyManifest = import.meta.resolve('@narys/ontology/federation.json');
const softwareFixtures = new URL('software/fixtures/', ontologyManifest);
const backendFixtures = new URL('backend/fixtures/representative/', ontologyManifest);

/** Test-only reader for the compact Turtle syntax actually used by this golden fixture. Not a general RDF parser. */
export class FixtureTurtleReader {
  public static parse(text: string): RdfTriple[] {
    const tokenPattern = /\s+|#[^\n]*|<[^>]*>|"(?:[^"\\]|\\.)*"|\^\^|[;,\.]|[^\s;,\.<>"\^]+/gy;
    const tokens: string[] = [];
    let pos = 0;
    while (pos < text.length) {
      tokenPattern.lastIndex = pos;
      const match = tokenPattern.exec(text);
      if (!match) throw Error(`Unsupported fixture syntax at offset ${pos}`);
      pos = tokenPattern.lastIndex;
      const t = match[0];
      if (!/^\s|^#/.test(t)) tokens.push(t);
    }
    let i = 0;
    const take = () => {
      const t = tokens[i++];
      if (t === undefined) throw Error('Unexpected end of fixture');
      return t;
    };
    const peek = () => tokens[i];
    const expect = (value: string) => {
      const actual = take();
      if (actual !== value) throw Error(`Expected ${value}; received ${actual}`);
    };
    const prefixes = new Map<string, string>();
    const iri = (token: string) => {
      if (token.startsWith('<') && token.endsWith('>')) return token.slice(1, -1);
      const colon = token.indexOf(':');
      const ns = prefixes.get(token.slice(0, colon));
      if (colon < 0 || ns === undefined) throw Error(`Unsupported fixture IRI ${token}`);
      return ns + token.slice(colon + 1);
    };
    const object = (): RdfObject => {
      const t = take();
      if (t.startsWith('"')) {
        const value = JSON.parse(t) as string;
        if (peek() === '^^') {
          take();
          const dt = iri(take());
          if (dt === XSD + 'integer') return RdfGraph.literal(Number(value), dt);
          if (dt === XSD + 'boolean')
            return RdfGraph.literal(value === 'true' || value === '1', dt);
          return RdfGraph.literal(value, dt);
        }
        return RdfGraph.literal(value, XSD + 'string');
      }
      if (/^-?\d+$/.test(t)) return RdfGraph.literal(Number(t), XSD + 'integer');
      if (t === 'true' || t === 'false') return RdfGraph.literal(t === 'true', XSD + 'boolean');
      return RdfGraph.iri(iri(t));
    };
    const triples: RdfTriple[] = [];
    while (i < tokens.length) {
      if (peek() === '@prefix') {
        take();
        const key = take();
        if (!key.endsWith(':')) throw Error('Invalid prefix');
        prefixes.set(key.slice(0, -1), iri(take()));
        expect('.');
        continue;
      }
      const subject = iri(take());
      while (true) {
        const p = take();
        const predicate = p === 'a' ? RDF_TYPE : iri(p);
        while (true) {
          triples.push({ subject, predicate, object: object() });
          if (peek() !== ',') break;
          take();
        }
        if (peek() === ';') {
          take();
          if (peek() === '.') break;
          continue;
        }
        break;
      }
      expect('.');
    }
    return RdfGraph.unique(triples);
  }
}

export class FixtureSource implements SourceReader {
  public readonly bytes = readFileSync(new URL('../fixtures/bank-account.ts', import.meta.url));
  public readonly path = 'fixtures/bank-account.ts';
  public readonly manifest = JSON.parse(
    readFileSync(new URL('source-evidence.json', softwareFixtures), 'utf8'),
  ) as {
    readonly repository: string;
    readonly revision: string;
    readonly files: readonly { readonly path: string; readonly sha256: string }[];
  };
  public read(repository: string, revision: string, path: string): Uint8Array | undefined {
    return repository === this.manifest.repository &&
      revision === this.manifest.revision &&
      path === this.path
      ? this.bytes
      : undefined;
  }
}

export class BankAccountFixture {
  /** Write complete fixture files so parallel verification commands can read them safely. */
  public static writeGeneratedFiles() {
    const { snapshot, mapping, originalTripleCount } = this.build();
    const rdf = SirRdfCodec.export(snapshot);
    const generated = fileURLToPath(new URL('../generated/', import.meta.url));
    const temporary = mkdtempSync(join(generated, '.bank-account-'));
    const files = [
      ['bank-account.sir.json', snapshot],
      ['bank-account.rdf.json', rdf],
      ['bank-account-iri-map.json', mapping],
    ] as const;

    try {
      for (const [name, data] of files) {
        writeFileSync(join(temporary, name), JSON.stringify(data, null, 2) + '\n');
      }
      for (const [name] of files) {
        renameSync(join(temporary, name), join(generated, name));
      }
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }

    return {
      records: snapshot.records.length,
      associations: snapshot.associations.length,
      originalTripleCount,
      exportedTriples: rdf.triples.length,
    };
  }

  public static build(): {
    snapshot: Snapshot;
    expectedTriples: readonly RdfTriple[];
    source: FixtureSource;
    originalTripleCount: number;
    mapping: Readonly<Record<string, string>>;
  } {
    const source = new FixtureSource();
    const raw = readFileSync(new URL('bank-account.ttl', softwareFixtures));
    const { manifest } = source;
    if (
      manifest.files[0]?.sha256 !== CanonicalJson.sha(source.bytes) ||
      manifest.files[0]?.path !== source.path
    )
      throw Error('Fixture source pin mismatch');
    return {
      ...this.importFixture(raw, source, manifest, ['software'], 'bank-account-golden-fixture'),
      source,
    };
  }
  public static importFixture(
    raw: Buffer,
    source: SourceReader,
    manifest: { repository: string; revision: string },
    modules: string[],
    producer: string,
  ): {
    snapshot: Snapshot;
    expectedTriples: readonly RdfTriple[];
    originalTripleCount: number;
    mapping: Readonly<Record<string, string>>;
  } {
    const original = FixtureTurtleReader.parse(raw.toString('utf8'));
    const subjects = [
      ...new Set(original.filter((t) => t.predicate === RDF_TYPE).map((t) => t.subject)),
    ];
    const classifications = new Map(
      subjects.map((id) => [id, SirRdfCodec.classification(original, id)]),
    );
    const subjectKinds = new Map(subjects.map((id) => [id, classifications.get(id)!.kind]));
    const mapping = Object.fromEntries(
      subjects.map((s) => [
        s,
        IdentityAllocator.record(manifest.repository, manifest.revision, {
          policy: 'fixture',
          key: s,
        }),
      ]),
    );
    const triples = RdfGraph.unique(
      original.map((t) => ({
        ...t,
        subject: mapping[t.subject] ?? t.subject,
        object:
          t.object.kind === 'iri'
            ? RdfGraph.iri(mapping[t.object.value] ?? t.object.value)
            : t.object,
      })),
    );
    const value = (subject: string, label: string) =>
      triples.find((t) => t.subject === subject && t.predicate === CoreBindings.iri(label))?.object
        .value;
    const evidence = (subject: string) =>
      triples
        .filter(
          (t) => t.subject === subject && t.predicate === CoreBindings.iri('has source evidence'),
        )
        .map((t) => t.object.value as RecordId<typeof RecordKinds.SourceSpan>);
    const recordMeta: RecordMetadata[] = subjects.map((originalId) => {
      const id = mapping[originalId]! as RecordId;
      const kind = subjectKinds.get(originalId)!;
      const facets = classifications.get(originalId)!.facets;
      const m: RecordMetadata = {
        id,
        identity: { policy: 'fixture', key: originalId },
        ...(facets.length
          ? { facetEvidence: facets.map((kind) => ({ kind, evidenceIds: evidence(id) })) }
          : {}),
      };
      if (kind === RecordKinds.SourceSpan) {
        const path = value(id, 'has source path') as string;
        const bytes = source.read(manifest.repository, manifest.revision, path);
        if (!bytes) throw Error(`Source absent: ${path}`);
        const start = value(id, 'has start column') as number | undefined,
          end = value(id, 'has end column') as number | undefined;
        return {
          ...m,
          span: {
            ...SourceCoordinates.range(
              bytes,
              value(id, 'has start line') as number,
              value(id, 'has end line') as number,
              start,
              end,
            ),
            granularity: start === undefined ? 'line' : 'column',
          },
        };
      }
      return m;
    });
    const associations: Association[] = triples.flatMap((t) => {
      const a = SirRdfCodec.associationRules.find((a) => a.iri === t.predicate);
      return a && !RdfGraph.isSubsumed(t, triples)
        ? [
            SirRdfCodec.fixtureAssociation(
              a.kind,
              t.subject as RecordId,
              t.object.value as RecordId,
            ),
          ]
        : [];
    });
    const rev = subjects.find((s) => subjectKinds.get(s) === 'SourceRevision');
    if (!rev) throw Error('Fixture revision missing');
    const sourceRevisionId = mapping[rev]! as RecordId<typeof RecordKinds.SourceRevision>;
    const gapGroups = new Map<RecordId, RecordId<typeof RecordKinds.AnalysisGap>[]>();
    for (const id of subjects.filter((s) => subjectKinds.get(s) === 'AnalysisGap')) {
      const gapId = mapping[id]! as RecordId<typeof RecordKinds.AnalysisGap>;
      const subjectId = value(gapId, 'has gap subject') as RecordId;
      const gaps = gapGroups.get(subjectId) ?? [];
      gaps.push(gapId);
      gapGroups.set(subjectId, gaps);
    }
    const coverage: Coverage[] = [...gapGroups].map(([subjectId, gapIds]) => ({
      subjectId,
      analysis: 'behavior',
      status: 'partial',
      gapIds,
    }));
    const assocPredicates = new Set(SirRdfCodec.associationRules.map((a) => a.iri));
    const facts: FactProvenance[] = triples
      .filter((t) => !assocPredicates.has(t.predicate))
      .map(
        (t) =>
          ({
            subjectId: t.subject as RecordId,
            predicateIri: t.predicate,
            object: t.object,
            supports: [
              { runId: 'fixtureImport', evidenceIds: evidence(t.subject), basis: 'fixture' },
            ],
          }) as FactProvenance,
      );
    const envelope = {
      schemaVersion: VERSION,
      snapshotId: 'urn:narys:sir:snapshot:' + '0'.repeat(64),
      sourceRevisionId,
      analysisMode: 'repository-static',
      ontology: { ...federation.pins, modules },
      contexts: [],
      coverage,
      provenance: {
        runs: [
          {
            id: 'fixtureImport',
            producer,
            producerVersion: VERSION,
            inputSha256: CanonicalJson.sha(raw),
            startedAt: '2026-12-04T00:00:00Z',
          },
        ],
        facts,
        associations: associations.map((a) => ({
          associationId: a.id,
          supports: [
            { runId: 'fixtureImport', evidenceIds: evidence(a.sourceId), basis: 'fixture' },
          ],
        })),
      },
    } as unknown as RdfPackage['sidecar']['envelope'];
    const imported = SirRdfCodec.import({
      triples,
      sidecar: { envelope, records: recordMeta, associations },
    });
    const { snapshotId: _, ...body } = imported;
    const snapshot = { ...body, snapshotId: IdentityAllocator.snapshot(body) };
    return { snapshot, expectedTriples: triples, originalTripleCount: original.length, mapping };
  }
}

export class FastifyFixture {
  public static build() {
    const manifest = JSON.parse(
      readFileSync(new URL('source-evidence.json', backendFixtures), 'utf8'),
    ).frameworks.fastify as { repository: string; revision: string; files: Record<string, string> };
    const files = new Map(
      Object.entries(manifest.files).map(([path, digest]) => {
        if (!SourceCoordinates.validPath(path)) throw Error('Bad fixture file path');
        const bytes = readFileSync(new URL(`source/fastify/${path}`, backendFixtures));
        if (CanonicalJson.sha(bytes) !== digest) throw Error(`Source pin mismatch ${path}`);
        return [path, bytes];
      }),
    );
    const source: SourceReader = {
      read: (repository, revision, path) =>
        repository === manifest.repository && revision === manifest.revision
          ? files.get(path)
          : undefined,
    };
    const graph = readFileSync(new URL('fastify.ttl', backendFixtures));
    return {
      ...BankAccountFixture.importFixture(
        graph,
        source,
        manifest,
        ['software', 'backend'],
        'fastify-representative-fixture',
      ),
      source,
    };
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(BankAccountFixture.writeGeneratedFiles());
}
