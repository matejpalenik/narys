import type {
  FactProvenance,
  Sha256,
  SirRecord,
  Snapshot,
  Record_SourceSpan,
} from '@narys/semantic-model';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import { CanonicalIdentity, type AssemblyId } from './canonical-identity';
import { SirProvenance } from './sir-provenance';
import { SirIntegrityError } from './sir-integrity-error';
import { SirRdfStatements, type AssertionPlan } from './sir-rdf-statements';

/** Statistics describe work performed, never input to either identity. */
export interface AssemblyResult {
  readonly id: AssemblyId;
  readonly pages: number;
  readonly reusedPages: number;
  readonly blocks: number;
  readonly reusedBlocks: number;
  readonly reusedRecords: number;
  readonly reusedAssertions: number;
  readonly explicitFacts: number;
}

interface Block {
  readonly digest: Sha256;
  readonly plan: AssertionPlan;
  readonly terms: number;
}

interface Page {
  readonly members: ReadonlySet<Sha256>;
  readonly digest: Sha256;
}

interface Generation {
  readonly repository: string;
  readonly blocks: ReadonlyMap<string, Block>;
  readonly pages: ReadonlyMap<string, Page>;
}

const generations = new WeakMap<SirAssemblyCache, Generation>();
// Reconciliation can consume the exact structural candidate's immutable content without
// replacing the worker's structural generation or caching any provider findings.
const structural = new WeakMap<Snapshot, Generation>();

/** One private generation per worker cache. No references to a draft, source reader or run. */
export class SirAssemblyCache {
  public constructor(public readonly capacity: number) {
    if (!Number.isSafeInteger(capacity) || capacity < 0)
      throw RangeError('Invalid assembly cache capacity');
  }
}

interface Binding {
  readonly block: Sha256;
  readonly fields: Record<string, unknown>;
}

const literalFields = new Map<string, ReadonlySet<string>>();

/** Partition complete local content from occurrence-specific bindings. Recompute every reference. */
export class SirAssembly {
  readonly #previous: Generation | undefined;
  readonly #cache: SirAssemblyCache | undefined;
  readonly #repository: string;
  readonly #blocks = new Map<string, Block>();
  readonly #members = new Map<string, Set<Sha256>>();
  readonly #bindings: Binding[] = [];
  readonly #explicit: SirRecord[] = [];
  readonly #plans = new Map<SirRecord, AssertionPlan>();
  #reusedBlocks = 0;
  #reusedRecords = 0;
  readonly #digests = new Set<Sha256>();
  #reusedAssertions = 0;

  public constructor(
    body: Pick<Snapshot, 'sourceRevisionId' | 'records'>,
    cache?: SirAssemblyCache,
    base?: Snapshot,
  ) {
    const source = body.records.find((record) => record.id === body.sourceRevisionId);
    if (source?.kind !== RecordKinds.SourceRevision)
      throw new SirIntegrityError(body.sourceRevisionId, 'The primary source revision is missing');
    this.#repository = source.repositoryIdentifier;
    this.#cache = cache;
    const generation = cache
      ? generations.get(cache)
      : base?.sourceRevisionId === body.sourceRevisionId
        ? structural.get(base)
        : undefined;
    if (generation?.repository === this.#repository) this.#previous = generation;
    for (const record of body.records) this.#add(record, body.sourceRevisionId);
  }

  public get plans(): ReadonlyMap<SirRecord, AssertionPlan> {
    return this.#plans;
  }

  #add(record: SirRecord, sourceRevisionId: string): void {
    // Origins always bind the revision. Keep facets, extensions and multi-valued literals explicit.
    if (
      record.kind === RecordKinds.SourceRevision ||
      'facets' in record ||
      'extensions' in record
    ) {
      this.#explicit.push(record);
      return;
    }
    let literals = literalFields.get(record.kind);
    if (!literals) {
      literals = new Set(SirRdfStatements.literalFields(record.kind));
      literalFields.set(record.kind, literals);
    }
    const primarySpan =
      record.kind === RecordKinds.SourceSpan &&
      record.revisionId === sourceRevisionId &&
      record.identity.policy === 'source-span' &&
      Object.keys(record.identity).length === 2 &&
      record.evidenceIds.length === 0;
    const local: Record<string, unknown> = { __proto__: null, kind: record.kind };
    const fields: Record<string, unknown> = { __proto__: null };
    for (const [name, value] of Object.entries(record)) {
      if (name === 'kind') continue;
      if (literals.has(name)) {
        if (Array.isArray(value)) {
          this.#explicit.push(record);
          return;
        }
        local[name] = value;
      } else if (primarySpan) {
        // These four fields are functions of the primary origin and the interval,
        // checked independently by SirDraft before the root is issued.
        if (name !== 'id' && name !== 'identity' && name !== 'revisionId' && name !== 'evidenceIds')
          local[name] = value;
      } else fields[name] = value;
    }
    const key = CanonicalIdentity.serialize({ primarySpan, local });
    const prior = this.#previous?.blocks.get(key);
    let block = this.#blocks.get(key);
    if (!block) {
      if (prior) {
        this.#reusedBlocks++;
        block = prior;
      } else {
        const plan = this.#cache
          ? CanonicalIdentity.freeze(SirRdfStatements.plan(record, literals))
          : [];
        block = {
          digest: CanonicalIdentity.sha256('narys:sir:block:v1\0' + key),
          plan,
          terms: plan.filter((entry) => 'object' in entry).length,
        };
      }
      // A file digest changes every span in that file. Keep that churn out of unrelated leaves.
      const prefix = primarySpan
        ? CanonicalIdentity.tuple([record.path, block.digest[0] ?? ''])
        : block.digest.slice(0, 3);
      let members = this.#members.get(prefix);
      if (!members) {
        members = new Set();
        this.#members.set(prefix, members);
      }
      if (this.#digests.has(block.digest))
        throw new SirIntegrityError(record.id, 'Conflicting local content digest');
      this.#digests.add(block.digest);
      members.add(block.digest);
      this.#blocks.set(key, block);
    }
    if (prior) {
      this.#reusedRecords++;
      if (this.#cache) this.#reusedAssertions += block.terms;
    }
    if (this.#cache) this.#plans.set(record, block.plan);
    if (!primarySpan) this.#bindings.push({ block: block.digest, fields });
  }

  /** Called after all identity, graph and support checks. Only complete generations can replace a cache. */
  public finish(snapshot: Snapshot, facts: FactRecipe): AssemblySnapshot {
    const pages = new Map<string, Page>();
    let reusedPages = 0;
    for (const [prefix, members] of this.#members) {
      const prior = this.#previous?.pages.get(prefix);
      if (
        prior &&
        prior.members.size === members.size &&
        [...members].every((id) => prior.members.has(id))
      ) {
        pages.set(prefix, prior);
        reusedPages++;
      } else {
        const digest = CanonicalIdentity.sha256(
          'narys:sir:page:v1\0' + JSON.stringify([...members].sort()),
        );
        pages.set(prefix, { members, digest });
      }
    }
    const {
      schemaVersion,
      sourceRevisionId,
      analysisMode,
      ontology,
      associations,
      contexts,
      coverage,
      provenance,
    } = snapshot;
    const manifest = {
      metadata: {
        schemaVersion,
        sourceRevisionId,
        analysisMode,
        ontology,
        associations,
        contexts,
        coverage,
      },
      pages: [...pages.values()].map((page) => page.digest),
      bindings: this.#bindings,
      explicitRecords: this.#explicit,
      provenance: { ...provenance, facts },
    };
    const id = CanonicalIdentity.assemblyId(manifest);
    const cache = this.#cache;
    if (cache) {
      const retained = new Map<string, Block>();
      let budget = cache.capacity;
      for (const [key, block] of this.#blocks) {
        const cost = 1 + Math.floor(key.length / 256);
        if (cost > budget) continue;
        budget -= cost;
        retained.set(key, block);
      }
      const generation = {
        repository: this.#repository,
        blocks: retained,
        pages: retained.size === this.#blocks.size ? pages : new Map(),
      };
      generations.set(cache, generation);
      structural.set(snapshot, generation);
    }
    const result = Object.freeze({
      id,
      pages: pages.size,
      reusedPages,
      blocks: this.#blocks.size,
      reusedBlocks: this.#reusedBlocks,
      reusedRecords: this.#reusedRecords,
      reusedAssertions: this.#reusedAssertions,
      explicitFacts: facts.explicit.length,
    });
    return new AssemblySnapshot(result, manifest, this.#blocks);
  }
}

type FactRecipe = { defaultRun: string | null; explicit: readonly FactProvenance[] };
interface Manifest {
  readonly metadata: Omit<Snapshot, 'records' | 'provenance' | 'snapshotId'>;
  readonly pages: readonly Sha256[];
  readonly bindings: readonly Binding[];
  readonly explicitRecords: readonly SirRecord[];
  readonly provenance: Omit<Snapshot['provenance'], 'facts'> & { readonly facts: FactRecipe };
}

/** Private v1 materialization. No expanded fact table or source reader is needed for export. */
export class AssemblySnapshot {
  readonly #manifest: Manifest;
  readonly #blocks: ReadonlyMap<string, Block>;
  public constructor(
    public readonly result: AssemblyResult,
    manifest: Manifest,
    blocks: ReadonlyMap<string, Block>,
  ) {
    this.#manifest = manifest;
    this.#blocks = blocks;
    Object.freeze(this);
  }

  /** Reconstruct the draft.4 set members. The caller must check both identities before admission. */
  public expand(): Omit<Snapshot, 'snapshotId'> {
    const { metadata, bindings, explicitRecords, provenance } = this.#manifest;
    const records = [...explicitRecords];
    const locals = new Map<Sha256, Record<string, unknown>>();
    const spans: Record_SourceSpan[] = [];
    for (const [json, block] of this.#blocks) {
      const { primarySpan, local } = JSON.parse(json) as {
        primarySpan: boolean;
        local: Record<string, unknown>;
      };
      if (primarySpan) spans.push(local as unknown as Record_SourceSpan);
      else locals.set(block.digest, local);
    }
    for (const { block, fields } of bindings) {
      const local = locals.get(block);
      if (!local) throw new SirIntegrityError(block, 'Missing local content');
      records.push({ ...local, ...fields } as unknown as SirRecord);
    }
    const source = records.find((record) => record.id === metadata.sourceRevisionId);
    if (source?.kind !== RecordKinds.SourceRevision)
      throw new SirIntegrityError(metadata.sourceRevisionId, 'Missing assembly origin');
    const origin = { repository: source.repositoryIdentifier, revision: source.revisionIdentifier };
    for (const span of spans) {
      const identity = CanonicalIdentity.spanKey(origin, span);
      records.push({
        ...span,
        identity,
        id: CanonicalIdentity.recordId<typeof RecordKinds.SourceSpan>(origin, identity),
        revisionId: metadata.sourceRevisionId,
        evidenceIds: [],
      });
    }
    const graph = { ...metadata, records };
    const { defaultRun, explicit } = provenance.facts;
    const facts = [...explicit];
    if (defaultRun !== null) {
      const overrides = new Set(
        explicit.map((fact) =>
          SirRdfStatements.key({
            subject: fact.subjectId,
            predicate: fact.predicateIri,
            object: fact.object,
          }),
        ),
      );
      SirProvenance.deterministic(graph, defaultRun, undefined, facts, overrides);
    }
    return { ...graph, provenance: { ...provenance, facts } };
  }
}
