import { z } from 'zod';
import type { IntegrationRecord, IntegrationRevisions } from '../domain/integration';
import type { RepositoryReadFile } from './repository-reader';

const quotationSchema = z.object({
  record: z.number().int().nonnegative().max(19),
  quote: z.string().min(1).max(480),
});

/** Fixed source assertions eligible for an independent check of a recorded assertion. */
export const IntegrationAssertionKind = Object.freeze({
  call: 'call',
  defaultSerializer: 'default-serializer',
  unconfirmed: 'unconfirmed',
} as const);

/** Validates unattributed model proposals before the worker matches records and checks source. */
export const IntegrationCandidatesSchema = z.object({
  rationale: quotationSchema.nullable(),
  assertions: z
    .array(
      z.object({
        quotation: quotationSchema,
        kind: z.enum(IntegrationAssertionKind),
        side: z.enum(['before', 'after']),
        path: z.string().min(1).max(240).nullable(),
        owner: z.string().min(1).max(120).nullable(),
        callee: z.string().min(1).max(120).nullable(),
        expected: z.enum(['present', 'absent']).nullable(),
        serializer: z.string().min(1).max(80).nullable(),
      }),
    )
    .max(8),
});

export type IntegrationCandidates = z.infer<typeof IntegrationCandidatesSchema>;

/** Pinned evidence and original records allowed into one merge proposal. */
export interface ProposeIntegrationCandidates {
  readonly path: string;
  readonly revisions: IntegrationRevisions;
  readonly before: readonly RepositoryReadFile[];
  readonly after: readonly RepositoryReadFile[];
  readonly records: readonly IntegrationRecord[];
  readonly signal: AbortSignal;
}

/** Model boundary for one set of source assertions and rationale quotations. */
export interface IntegrationCandidateModel {
  proposeIntegration(input: ProposeIntegrationCandidates): Promise<unknown>;
}

interface Excerpt {
  readonly path: string;
  readonly lines: string;
}

const maxExcerptLength = 6_000;
const maxExcerpts = 8;
const maxRecordLength = 10_000;

/** Sends only bounded changed source excerpts and existing records to the configured provider. */
export class IntegrationModelInput {
  /** Encodes deterministic path, line and revision context without transmitting the entire repository. */
  static encode(input: ProposeIntegrationCandidates): string {
    const prior = new Map(input.before.map(({ path, content }) => [path, content]));
    const next = new Map(input.after.map(({ path, content }) => [path, content]));
    const changes = [...new Set([...prior.keys(), ...next.keys()])]
      .filter((path) => prior.get(path) !== next.get(path))
      .sort(
        (left, right) =>
          this.scopePriority(right, input.path) - this.scopePriority(left, input.path),
      )
      .slice(0, maxExcerpts);
    let remaining = maxRecordLength;
    const records = input.records
      .map(({ text, source }, index) => {
        const excerpt = text.slice(0, remaining);
        remaining -= excerpt.length;
        return { index, source, text: excerpt };
      })
      .filter(({ text }) => text.length > 0);
    const before: Excerpt[] = [];
    const after: Excerpt[] = [];
    for (const path of changes) {
      const left = prior.get(path)?.split('\n') ?? [];
      const right = next.get(path)?.split('\n') ?? [];
      let first = 0;
      while (first < Math.min(left.length, right.length) && left[first] === right[first])
        first += 1;
      let priorEnd = left.length;
      let nextEnd = right.length;
      while (priorEnd > first && nextEnd > first && left[priorEnd - 1] === right[nextEnd - 1]) {
        priorEnd -= 1;
        nextEnd -= 1;
      }
      const budget = Math.floor(maxExcerptLength / Math.max(1, changes.length));
      if (left.length > 0)
        before.push({ path, lines: this.numberedWindow(left, first, priorEnd, budget) });
      if (right.length > 0)
        after.push({ path, lines: this.numberedWindow(right, first, nextEnd, budget) });
    }
    return JSON.stringify({ path: input.path, revisions: input.revisions, before, after, records });
  }

  private static scopePriority(path: string, area: string): number {
    return path === area || path.startsWith(area.replace(/\/$/, '') + '/') ? 1 : 0;
  }

  private static numberedWindow(
    lines: readonly string[],
    first: number,
    end: number,
    budget: number,
  ): string {
    const from = Math.max(0, first - 3);
    const until = Math.min(lines.length, end + 3);
    const joined = lines
      .slice(from, until)
      .map((line, index) => `${from + index + 1}: ${line}`)
      .join('\n');
    return joined.slice(0, budget);
  }
}
