import { createHash } from 'node:crypto';
import type {
  InvestigationFollowUp,
  InvestigationGap,
  PreparationRead,
} from '../../application/extraction-ports';

/** Maximum source paths in one managed request. */
export const investigationFileLimit = 72;
/** Maximum source bytes in one managed request. */
export const investigationByteLimit = 400_000;

/** Gives a batch planner ordered project-owned source and permitted first-party context. */
interface InvestigationInput {
  readonly paths: readonly string[];
  readonly context: readonly string[];
  /** Pinned project metadata required by an investigation dedicated to one binding. */
  readonly bindingContext?: readonly string[];
  readonly dependencies: ReadonlyMap<string, readonly string[]>;
  /** One-hop symbol leads guide reading without becoming verified dependency closure. */
  readonly nearby?: Readonly<Record<string, readonly string[]>>;
  readonly read: (path: string, context: PreparationRead) => Promise<Uint8Array | undefined>;
}

/** One prepared batch and the first path that has not received a disposition. */
interface PreparedInvestigation {
  readonly files: ReadonlyMap<string, Uint8Array>;
  readonly ownedPaths: readonly string[];
  readonly gaps: readonly InvestigationGap[];
  readonly nextSourceOffset: number;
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
  ): Promise<PreparedInvestigation> {
    const files = new Map<string, Uint8Array>();
    const ownedPaths: string[] = [];
    const gaps: InvestigationGap[] = [];
    const fetched = new Map<string, Uint8Array | undefined>();
    let bytes = 0;
    const read = async (path: string, seed: string, kind: PreparationRead['kind']) => {
      signal.throwIfAborted();
      if (!fetched.has(path)) {
        const content = await this.input.read(path, { path, seed, kind });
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
    for (const path of this.input.paths.slice(offset, windowEnd)) {
      if (skipped.includes(path)) {
        nextSourceOffset++;
        continue;
      }
      const content = await read(path, path, 'primary');
      if (!content || content.length > investigationByteLimit) {
        gaps.push({ path, reason: content ? 'source-file-limit' : 'source-unavailable' });
      } else {
        if (!add(path, content)) break;
        if (ownedPaths.length === 0) await addContext(this.input.context, path);
        ownedPaths.push(path);
        await addContext(this.input.dependencies.get(path) ?? [], path);
        await addContext(this.input.nearby?.[path] ?? [], path);
      }
      nextSourceOffset++;
    }
    const followUps: InvestigationFollowUp[] = [];
    const sizes = new Map([...fetched].map(([path, value]) => [path, value?.length]));
    for (const seed of ownedPaths) {
      if (!this.input.dependencies.get(seed)?.length) continue;
      const binding = this.binding(seed);
      if (!binding) {
        if (this.input.dependencies.get(seed)?.some((path) => !files.has(path)))
          gaps.push({ path: seed, reason: 'source-bundle-limit' });
        continue;
      }
      if (binding.paths.every((path) => files.has(path))) continue;
      let total = 0;
      let reason: InvestigationGap['reason'] | undefined;
      for (const path of binding.paths) {
        signal.throwIfAborted();
        if (!sizes.has(path)) {
          const value = await read(path, seed, 'context');
          sizes.set(path, value?.includes(0) ? undefined : value?.length);
        }
        const size = sizes.get(path);
        if (size === undefined) {
          reason = 'source-unavailable';
          break;
        }
        total += size;
        if (total > investigationByteLimit) {
          reason = 'source-bundle-limit';
          break;
        }
      }
      if (reason) gaps.push({ path: seed, reason });
      else followUps.push(binding);
    }
    return {
      files,
      ownedPaths,
      gaps,
      nextSourceOffset,
      exhausted: nextSourceOffset === this.input.paths.length && followUps.length === 0,
      followUps,
    };
  }

  /** Reopens the same bounded import neighborhood without advancing the primary source cursor. */
  async prepareFollowUp(
    followUp: InvestigationFollowUp,
    offset: number,
    hasMoreBindings: boolean,
    signal: AbortSignal,
  ): Promise<PreparedInvestigation> {
    const binding = followUp.kind ? followUp : this.binding(followUp.seed);
    if (!binding || binding.key !== followUp.key)
      throw new Error('Saved investigation binding does not match the pinned project.');
    const files = new Map<string, Uint8Array>();
    const gaps: InvestigationGap[] = [];
    let bytes = 0;
    for (const path of binding.paths) {
      signal.throwIfAborted();
      const content = await this.input.read(path, { path, seed: binding.seed, kind: 'follow-up' });
      if (!content || content.includes(0)) {
        gaps.push({ path: binding.seed, reason: 'source-unavailable' });
        break;
      }
      bytes += content.length;
      if (bytes > investigationByteLimit) {
        gaps.push({ path: binding.seed, reason: 'source-bundle-limit' });
        break;
      }
      files.set(path, content);
    }
    if (gaps.length > 0) files.clear();
    return {
      files,
      gaps,
      ownedPaths: [],
      nextSourceOffset: offset,
      exhausted: offset === this.input.paths.length && !hasMoreBindings,
      followUps: [],
    };
  }

  private binding(seed: string): InvestigationFollowUp | undefined {
    const paths = new Set([seed, ...(this.input.bindingContext ?? [])]);
    const frontier = new Set([seed]);
    const edges: [string, string][] = [];
    for (const from of frontier) {
      for (const to of this.input.dependencies.get(from) ?? []) {
        paths.add(to);
        if (paths.size > investigationFileLimit) return undefined;
        frontier.add(to);
        edges.push([from, to]);
      }
    }
    const key = createHash('sha256')
      .update(JSON.stringify([seed, [...paths], edges]))
      .digest('hex');
    return { key, seed, paths: [...paths] };
  }
}
