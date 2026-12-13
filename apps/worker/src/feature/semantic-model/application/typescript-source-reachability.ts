import ts from 'typescript';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import type {
  EvidenceSpan,
  PinnedSourceReader,
} from '@narys/semantic-model/domain/source-evidence';
import { TypeScriptRuntimePaths, type RuntimeSpan } from './typescript-runtime-paths';

interface ReachableSource {
  readonly tokens: readonly RuntimeSpan[];
  readonly invocations: ReadonlySet<string>;
}

/** Indexes evaluated tokens and reachable invocations in the checked source by UTF-8 byte offset. */
export class TypeScriptSourceReachability {
  readonly #files = new Map<string, ReachableSource | undefined>();
  readonly #decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  readonly #origin: SourceOrigin;
  readonly #source: PinnedSourceReader;
  readonly #excludedPaths: ReadonlySet<string> | undefined;

  public constructor(
    origin: SourceOrigin,
    source: PinnedSourceReader,
    excludedPaths?: ReadonlySet<string>,
  ) {
    this.#origin = origin;
    this.#source = source;
    this.#excludedPaths = excludedPaths;
  }

  public invocationPossible(span: EvidenceSpan, ownerStart: number): boolean {
    const key = CanonicalIdentity.tuple([span.startByte, span.endByteExclusive, ownerStart]);
    return this.#file(span)?.invocations.has(key) === true;
  }

  public possible(span: EvidenceSpan, start: number, end: number, ownerStart: number): boolean {
    const tokens = this.#file(span)?.tokens;
    if (tokens === undefined || start >= end) return false;
    // Find the first token that can intersect the half-open citation range.
    let low = 0;
    let high = tokens.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      const token = tokens[middle];
      if (token === undefined) return false;
      if (token.end <= start) low = middle + 1;
      else high = middle;
    }
    for (let index = low; index < tokens.length; index += 1) {
      const token = tokens[index];
      if (token === undefined || token.start >= end) break;
      if (token.ownerStart === ownerStart) return true;
    }
    return false;
  }

  #file(span: EvidenceSpan): ReachableSource | undefined {
    if (this.#excludedPaths?.has(span.path) === true) return undefined;
    const key = CanonicalIdentity.tuple([span.path, span.fileSha256]);
    if (!this.#files.has(key)) this.#files.set(key, this.#read(span));
    return this.#files.get(key);
  }

  #read(span: EvidenceSpan): ReachableSource | undefined {
    const bytes = this.#source.read(this.#origin, span.path);
    if (bytes === undefined || CanonicalIdentity.sha256(bytes) !== span.fileSha256)
      return undefined;
    let text: string;
    try {
      text = this.#decoder.decode(bytes);
    } catch (error) {
      if (error instanceof TypeError) return undefined;
      throw error;
    }
    const source = ts.createSourceFile(span.path, text, ts.ScriptTarget.Latest, true);
    const { tokens, invocations } = new TypeScriptRuntimePaths(source).collect();
    const toBytes =
      bytes.length === text.length
        ? undefined
        : TypeScriptSourceReachability.#byteOffsets(text, [...tokens, ...invocations]);
    const calls = new Set<string>();
    for (const invocation of invocations) {
      const { start, end, ownerStart } = toBytes?.(invocation) ?? invocation;
      if (ownerStart !== undefined) calls.add(CanonicalIdentity.tuple([start, end, ownerStart]));
    }
    return { tokens: toBytes === undefined ? tokens : tokens.map(toBytes), invocations: calls };
  }

  static #byteOffsets(
    text: string,
    ranges: readonly RuntimeSpan[],
  ): (range: RuntimeSpan) => RuntimeSpan {
    const positions = new Set<number>();
    for (const { start, end, ownerStart } of ranges) {
      positions.add(start).add(end);
      if (ownerStart !== undefined) positions.add(ownerStart);
    }
    const offsets = new Map<number, number>();
    let previous = 0;
    let byte = 0;
    for (const position of [...positions].sort((a, b) => a - b)) {
      byte += Buffer.byteLength(text.slice(previous, position));
      offsets.set(position, byte);
      previous = position;
    }
    const at = (position: number): number => {
      const offset = offsets.get(position);
      if (offset === undefined) throw new Error('Missing token offset in pinned source');
      return offset;
    };
    return ({ start, end, ownerStart }) => ({
      start: at(start),
      end: at(end),
      ownerStart: ownerStart === undefined ? undefined : at(ownerStart),
    });
  }
}
