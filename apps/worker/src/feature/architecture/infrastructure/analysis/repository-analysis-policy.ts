import { parse } from 'smol-toml';
import { z } from 'zod';
import {
  type AnalysisRunReference,
  type ArtifactDigest,
  type PinnedSourceCodeRepositorySource,
  RepositoryPolicyCoverageReason,
  type TrackedRepositoryEntry,
} from '@narys/shared/architecture';

import { RepositoryIgnore } from './repository-ignore';

/** Supplies the pinned inventory and source reader for both policy files. */
interface ReadRepositoryAnalysisPolicy {
  readonly run: AnalysisRunReference;
  readonly inventory: ArtifactDigest;
  readonly entries: readonly TrackedRepositoryEntry[];
  readonly readFile: PinnedSourceCodeRepositorySource['readFile'];
  readonly signal: AbortSignal;
}

/** Names the possible outcomes of reading the pinned root policy. */
export const RepositoryAnalysisPolicyKind = Object.freeze({
  Repository: 'repository',
  Configured: 'configured',
  Failed: 'failed',
} as const);
export type RepositoryAnalysisPolicyKind =
  (typeof RepositoryAnalysisPolicyKind)[keyof typeof RepositoryAnalysisPolicyKind];

/** Identifies the control blobs and the exclusion predicate for valid policy. */
interface ValidRepositoryAnalysisPolicy {
  readonly configurationBlob: string | null;
  readonly ignoreBlob: string | null;
  readonly ignores: (repositoryPath: string) => boolean;
}

/** Distinguishes default discovery, an explicit selection, and policy failure. */
export type RepositoryAnalysisPolicyResult =
  | (ValidRepositoryAnalysisPolicy & {
      readonly kind: typeof RepositoryAnalysisPolicyKind.Repository;
    })
  | (ValidRepositoryAnalysisPolicy & {
      readonly kind: typeof RepositoryAnalysisPolicyKind.Configured;
      readonly directories: readonly string[];
    })
  | {
      readonly kind: typeof RepositoryAnalysisPolicyKind.Failed;
      readonly file: 'narys.toml' | '.narysignore';
      readonly reason:
        | typeof RepositoryPolicyCoverageReason.Unreadable
        | typeof RepositoryPolicyCoverageReason.Invalid;
    };

const directory = z
  .string()
  .transform((path) => path.replace(/\/$/, ''))
  .refine(
    (path) =>
      !/[\\*?\[\]{}\x00]/u.test(path) &&
      !/^[a-z]:/iu.test(path) &&
      path.split('/').every((part) => part.length > 0 && part !== '.' && part !== '..'),
  );
const config = z.strictObject({ projects: z.array(directory).optional() });

/** Reads and validates the root policy blobs through the pinned source reader. */
export class RepositoryAnalysisPolicy {
  /** Applies strict TOML validation and constructs the existing ignore predicate. */
  public static async read(
    input: ReadRepositoryAnalysisPolicy,
  ): Promise<RepositoryAnalysisPolicyResult> {
    const configuration = await RepositoryAnalysisPolicy.#control(input, 'narys.toml');
    const ignore = await RepositoryAnalysisPolicy.#control(input, '.narysignore');
    if (configuration === undefined || ignore === undefined) {
      return {
        kind: RepositoryAnalysisPolicyKind.Failed,
        file: configuration === undefined ? 'narys.toml' : '.narysignore',
        reason: RepositoryPolicyCoverageReason.Unreadable,
      };
    }
    try {
      const { projects } = config.parse(
        configuration ? parse(configuration.text, { unsafeKeyBehaviour: 'throw' }) : {},
      );
      const common = {
        configurationBlob: configuration?.blob ?? null,
        ignoreBlob: ignore?.blob ?? null,
        ignores: RepositoryIgnore.compile(ignore?.text ?? ''),
      };
      return projects === undefined
        ? { ...common, kind: RepositoryAnalysisPolicyKind.Repository }
        : {
            ...common,
            kind: RepositoryAnalysisPolicyKind.Configured,
            directories: [...new Set(projects)].sort(),
          };
    } catch {
      return {
        kind: RepositoryAnalysisPolicyKind.Failed,
        file: 'narys.toml',
        reason: RepositoryPolicyCoverageReason.Invalid,
      };
    }
  }

  static async #control(
    { entries, readFile, run, inventory, signal }: ReadRepositoryAnalysisPolicy,
    path: 'narys.toml' | '.narysignore',
  ): Promise<{ readonly text: string; readonly blob: string } | null | undefined> {
    const entry = entries.find((item) => item.path === path);
    if (!entry) return null;
    if (entry.mode !== '100644' && entry.mode !== '100755') return undefined;
    try {
      const bytes = await readFile({ run, inventory, signal, path: { kind: 'text', value: path } });
      return bytes === undefined
        ? undefined
        : {
            text: new TextDecoder('utf-8', { fatal: true }).decode(bytes),
            blob: entry.objectId,
          };
    } catch {
      signal.throwIfAborted();
      return undefined;
    }
  }
}
