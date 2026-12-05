import { createHash } from 'node:crypto';
import type {
  AssignedSourceRange,
  InvestigationFollowUp,
  InvestigationGap,
  PreparationRead,
} from '../../application/extraction-ports';
import type { PinnedSourceWindow } from '../../application/repository-analysis';
import { RepositoryMappingBudget } from '../../domain/repository-mapping';

/** Maximum source paths in one managed request. */
export const investigationFileLimit = RepositoryMappingBudget.paths;
/** Maximum source bytes in one managed request. */
export const investigationByteLimit = RepositoryMappingBudget.bytes;

/** Gives a batch planner ordered project-owned source and permitted first-party context. */
interface InvestigationInput {
  readonly paths: readonly string[];
  readonly context: readonly string[];
  readonly dependencies: ReadonlyMap<string, readonly string[]>;
  /** One-hop symbol leads guide reading without becoming verified dependency closure. */
  readonly nearby?: Readonly<Record<string, readonly string[]>>;
  readonly read: (path: string, context: PreparationRead) => Promise<Uint8Array | undefined>;
  readonly readWindow?: (
    read: PreparationRead,
    startByte: number,
    maximumBytes: number,
  ) => Promise<PinnedSourceWindow | undefined>;
}

/** One prepared batch and the first path that has not received a disposition. */
interface PreparedInvestigation {
  readonly files: ReadonlyMap<string, Uint8Array>;
  readonly ownedPaths: readonly string[];
  readonly gaps: readonly InvestigationGap[];
  readonly nextSourceOffset: number;
  readonly nextSourceByteOffset?: number;
  readonly ranges?: readonly AssignedSourceRange[];
  /** Exact primary coverage even when an entire file fits the assignment. */
  readonly ownedRanges?: readonly AssignedSourceRange[];
  readonly exhausted: boolean;
  readonly followUps: readonly InvestigationFollowUp[];
}

/** Packs a bounded investigation without discarding the next eligible source file. */
export class InvestigationPlan {
  constructor(private readonly input: InvestigationInput) {}

  /** Repeated context is charged to the current batch without advancing its source cursor. */
  async prepare(
    offset: number,
    signal: AbortSignal,
    windowEnd = offset + investigationFileLimit,
    skipped: readonly string[] = [],
    byteOffset = 0,
  ): Promise<PreparedInvestigation> {
    const files = new Map<string, Uint8Array>();
    const ownedPaths: string[] = [];
    const gaps: InvestigationGap[] = [];
    const fetched = new Map<string, Uint8Array | undefined>();
    let bytes = 0;
    const read = async (path: string, seed: string, kind: PreparationRead['kind']) => {
      signal.throwIfAborted();
      if (!fetched.has(path)) {
        const request = { path, seed, kind };
        const window =
          this.input.readWindow &&
          (await this.input.readWindow(request, 0, investigationByteLimit));
        const content = this.input.readWindow
          ? window?.hasMore
            ? undefined
            : window?.bytes
          : await this.input.read(path, request);
        fetched.set(path, content?.includes(0) ? undefined : content);
      }
      return fetched.get(path);
    };
    const add = (path: string, content: Uint8Array) => {
      if (files.has(path)) return true;
      if (files.size === investigationFileLimit || bytes + content.length > investigationByteLimit)
        return false;
      files.set(path, content);
      bytes += content.length;
      return true;
    };
    const addContext = async (paths: readonly string[], seed: string) => {
      for (const path of paths.slice(0, investigationFileLimit)) {
        if (files.size === investigationFileLimit) break;
        const content = await read(path, seed, 'context');
        if (content) add(path, content);
      }
    };
    let nextSourceOffset = offset;
    let nextSourceByteOffset: number | undefined;
    const ranges: AssignedSourceRange[] = [];
    const entireFiles: AssignedSourceRange[] = [];
    for (const path of this.input.paths.slice(offset, windowEnd)) {
      if (skipped.includes(path)) {
        nextSourceOffset++;
        continue;
      }
      const start = nextSourceOffset === offset ? byteOffset : 0;
      const readWindow =
        start > 0 || fetched.get(path) === undefined ? this.input.readWindow : undefined;
      const window = readWindow
        ? await readWindow({ path, seed: path, kind: 'primary' }, start, investigationByteLimit)
        : undefined;
      const content = readWindow ? window?.bytes : await read(path, path, 'primary');
      if (window && !window.hasMore && start === 0) fetched.set(path, window.bytes);
      if (!content) {
        gaps.push({ path, reason: 'source-unavailable' });
      } else if (window && (start > 0 || window.hasMore)) {
        if (ownedPaths.length > 0) break;
        if (!add(path, window.bytes)) break;
        ownedPaths.push(path);
        ranges.push({
          path,
          startByte: start,
          endByte: window.endByte,
          fileSha256: window.fileSha256,
        });
        if (window.hasMore) nextSourceByteOffset = window.endByte;
        else nextSourceOffset++;
        break;
      } else if (
        content.length > investigationByteLimit ||
        (nextSourceOffset === offset && byteOffset > 0)
      ) {
        if (ownedPaths.length > 0) break;
        const startByte = nextSourceOffset === offset ? byteOffset : 0;
        if (startByte >= content.length) throw new Error('Invalid pinned source byte cursor.');
        let endByte = Math.min(startByte + investigationByteLimit, content.length);
        while (endByte < content.length && ((content[endByte] ?? 0) & 0xc0) === 0x80) endByte--;
        if (endByte <= startByte) throw new Error('Invalid UTF-8 range boundary.');
        if (!add(path, content.subarray(startByte, endByte))) break;
        ownedPaths.push(path);
        ranges.push({
          path,
          startByte,
          endByte,
          fileSha256: createHash('sha256').update(content).digest('hex'),
        });
        if (endByte < content.length) nextSourceByteOffset = endByte;
        else nextSourceOffset++;
        break;
      } else {
        if (!add(path, content)) break;
        if (ownedPaths.length === 0) await addContext(this.input.context, path);
        ownedPaths.push(path);
        entireFiles.push({
          path,
          startByte: 0,
          endByte: content.length,
          fileSha256: window?.fileSha256 ?? createHash('sha256').update(content).digest('hex'),
        });
        await addContext(this.input.dependencies.get(path) ?? [], path);
        await addContext(this.input.nearby?.[path] ?? [], path);
      }
      nextSourceOffset++;
    }
    return {
      files,
      ownedPaths,
      gaps,
      nextSourceOffset,
      ...(nextSourceByteOffset !== undefined && { nextSourceByteOffset }),
      ...(ranges.length > 0 && { ranges }),
      ownedRanges: [...entireFiles, ...ranges],
      exhausted: nextSourceOffset === this.input.paths.length,
      followUps: [],
    };
  }

  /** Reopens the same bounded import neighborhood without advancing the primary source cursor. */
  async prepareFollowUp(
    followUp: InvestigationFollowUp,
    offset: number,
    hasMoreBindings: boolean,
    signal: AbortSignal,
  ): Promise<PreparedInvestigation> {
    const binding = followUp;
    if (!binding.kind) throw new Error('Legacy binding work requires an authorized restart.');
    const files = new Map<string, Uint8Array>();
    const gaps: InvestigationGap[] = [];
    let bytes = 0;
    for (const path of binding.paths) {
      signal.throwIfAborted();
      const request = { path, seed: binding.seed, kind: 'follow-up' } as const;
      const range = binding.ranges?.find((item) => item.path === path);
      const window =
        range && this.input.readWindow
          ? await this.input.readWindow(request, range.startByte, range.endByte - range.startByte)
          : undefined;
      const content = window?.bytes ?? (await this.input.read(path, request));
      if (!content || content.includes(0)) {
        gaps.push({ path: binding.seed, reason: 'source-unavailable' });
        break;
      }
      if (
        range &&
        (window
          ? window.endByte !== range.endByte || window.fileSha256 !== range.fileSha256
          : range.endByte > content.length ||
            range.startByte >= range.endByte ||
            createHash('sha256').update(content).digest('hex') !== range.fileSha256)
      )
        throw new Error('Pending evidence range no longer matches pinned source.');
      const part = range && !window ? content.subarray(range.startByte, range.endByte) : content;
      bytes += part.length;
      if (bytes > investigationByteLimit) {
        gaps.push({ path: binding.seed, reason: 'source-bundle-limit' });
        break;
      }
      files.set(path, part);
    }
    if (gaps.length > 0) files.clear();
    return {
      files,
      gaps,
      ownedPaths: [],
      nextSourceOffset: offset,
      ...(binding.ranges && gaps.length === 0 && { ranges: binding.ranges }),
      exhausted: offset === this.input.paths.length && !hasMoreBindings,
      followUps: [],
    };
  }
}
