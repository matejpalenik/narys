import ts from 'typescript';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import type {
  EvidenceSpan,
  PinnedSourceReader,
} from '@narys/semantic-model/domain/source-evidence';
import { TypeScriptRuntimePaths, type RuntimeToken } from './typescript-runtime-paths';

/** Indexes reachable runtime tokens in the checked source, in UTF-8 byte order. */
export class TypeScriptSourceReachability {
  readonly #files = new Map<string, readonly RuntimeToken[] | undefined>();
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

  public possible(span: EvidenceSpan, start: number, end: number, ownerStart: number): boolean {
    if (this.#excludedPaths?.has(span.path) === true) return false;
    const key = CanonicalIdentity.tuple([span.path, span.fileSha256]);
    if (!this.#files.has(key)) this.#files.set(key, this.#read(span));
    const tokens = this.#files.get(key);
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

  #read(span: EvidenceSpan): readonly RuntimeToken[] | undefined {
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
    const ordered = new TypeScriptRuntimePaths(source).tokens();
    if (bytes.length === text.length) return ordered;
    const positions = new Set<number>();
    for (const { start, end, ownerStart } of ordered) {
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
    return ordered.map(({ start, end, ownerStart }) => ({
      start: at(start),
      end: at(end),
      ownerStart: ownerStart === undefined ? undefined : at(ownerStart),
    }));
  }
}
