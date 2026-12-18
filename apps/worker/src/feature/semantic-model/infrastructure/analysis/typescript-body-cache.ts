import ts from 'typescript';
import type { Sha256, RecordId } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirAssemblyCache, type SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { BodySyntax } from './typescript-body-dependencies';
import type { TypeScriptBodyAnalysis } from './typescript-body-analysis';
import {
  BodyCapture,
  BodyReplay,
  type BodyFragment,
  type BodyRange,
} from './typescript-body-fragment';

interface FileBodies {
  readonly key: string;
  readonly bodies: ReadonlyMap<number, BodyFragment>;
}

interface Statistics {
  readonly reused: number;
  readonly built: number;
  readonly reusedSteps: number;
  readonly reusedRanges: number;
  readonly retained: number;
  readonly invalidated: number;
}

/** One worker-owned generation. Only a fully assembled draft can replace its predecessor. */
export class TypeScriptBodyCache {
  readonly #capacity: number;
  public readonly assembly: SirAssemblyCache | undefined;
  #repository: string | undefined;
  #files: ReadonlyMap<string, FileBodies> = new Map();
  #statistics: Statistics = {
    reused: 0,
    built: 0,
    reusedSteps: 0,
    reusedRanges: 0,
    retained: 0,
    invalidated: 0,
  };
  public constructor(capacity = 750_000, options: { readonly assembly?: boolean } = {}) {
    if (!Number.isSafeInteger(capacity) || capacity < 0)
      throw RangeError('Invalid body cache capacity');
    this.#capacity = capacity;
    this.assembly = options.assembly ? new SirAssemblyCache(capacity) : undefined;
  }
  public get statistics(): Statistics {
    return this.#statistics;
  }
  public build(repository: string, analyze: (build: BodyMaterializer) => SirDraft): SirDraft {
    const build = new BodyBuild(
      this.#repository === repository ? this.#files : new Map(),
      this.#capacity,
    );
    const draft = analyze(build.materialize.bind(build));
    this.#repository = repository;
    this.#files = build.files;
    this.#statistics = build.statistics;
    return draft;
  }
}

export type BodyMaterializer = BodyBuild['materialize'];

/** Per-extraction working state. Only local plans survive the compiler invocation. */
class BodyBuild {
  readonly #previous: ReadonlyMap<string, FileBodies>;
  readonly #files = new Map<string, FileBodies>();
  readonly #sources = new WeakMap<
    ts.SourceFile,
    null | {
      syntax: BodySyntax;
      bodies: Map<number, BodyFragment>;
      previous: ReadonlyMap<number, BodyFragment> | undefined;
    }
  >();
  #remaining: number;
  #reused = 0;
  #built = 0;
  #reusedSteps = 0;
  #reusedRanges = 0;
  #retained = 0;
  #invalidated = 0;

  public constructor(previous: ReadonlyMap<string, FileBodies>, capacity: number) {
    this.#previous = previous;
    this.#remaining = capacity;
  }
  public get files(): ReadonlyMap<string, FileBodies> {
    return this.#files;
  }
  public get statistics(): Statistics {
    return Object.freeze({
      reused: this.#reused,
      built: this.#built,
      reusedSteps: this.#reusedSteps,
      reusedRanges: this.#reusedRanges,
      retained: this.#retained,
      invalidated: this.#invalidated,
    });
  }
  public materialize(
    source: ts.SourceFile,
    digest: Sha256,
    body: ts.ConciseBody,
    checker: ts.TypeChecker,
    establish: (range: BodyRange) => RecordId<'SourceSpan'>,
    create: (capture?: BodyCapture) => TypeScriptBodyAnalysis,
  ): void {
    let file = this.#sources.get(source);
    if (file === null) {
      this.#built++;
      create().analyze(body);
      return;
    }
    if (!file) {
      // Limit syntax indexing work as well as retained plan size. Each file keeps one key.
      const units = Math.ceil(source.text.length / 64) + 1;
      if (units > this.#remaining || CanonicalIdentity.sha256(source.text) !== digest) {
        this.#sources.set(source, null);
        this.#built++;
        create().analyze(body);
        return;
      }
      this.#remaining -= units;
      const syntax = new BodySyntax(source);
      const key = CanonicalIdentity.tuple([
        ts.version,
        digest,
        syntax.fingerprint,
        source.languageVersion,
        source.languageVariant,
        source.impliedNodeFormat ?? null,
        ts.isExternalModule(source) ? 1 : 0,
      ]);
      const prior = this.#previous.get(source.fileName);
      const bodies = new Map<number, BodyFragment>();
      file = {
        syntax,
        bodies,
        previous: prior?.key === key ? prior.bodies : undefined,
      };
      this.#sources.set(source, file);
      this.#files.set(source.fileName, { key, bodies });
    }
    const index = file.syntax.index(body);
    if (index === undefined || this.#remaining <= 0) {
      this.#built++;
      create().analyze(body);
      return;
    }
    const previous = file.previous?.get(index);
    let candidate: BodyFragment | undefined;
    if (previous && BodyReplay.matches(previous, checker, file.syntax)) {
      create().replay(previous, file.syntax, establish);
      this.#reusedRanges += previous.spans.length;
      this.#reused++;
      this.#reusedSteps += previous.steps.length;
      candidate = previous;
    } else {
      this.#built++;
      if (previous) this.#invalidated++;
      const capture = new BodyCapture(file.syntax, checker);
      const coverage = create(capture).analyze(body);
      candidate = capture.finish(coverage);
    }
    if (!candidate) return;
    const cost =
      candidate.steps.length + candidate.spans.length * 2 + candidate.observations.length + 1;
    if (cost > this.#remaining) return;
    this.#remaining -= cost;
    file.bodies.set(index, candidate);
    this.#retained++;
  }
}
