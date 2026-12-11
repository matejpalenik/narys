import { z } from 'zod';
import {
  findingEvidenceSchema,
  findingSourceAnchorSchema,
  type FindingEvidenceAnchor,
  type FindingSourceAnchor,
} from '@narys/worker/findings';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { digest, identifier } from '../../evaluation/domain/model';
import type { Expectation } from './expectation';

export const REVIEWED_EQUIVALENTS_FILE = 'reviewed-equivalents.json';

const schema = z.strictObject({
  version: z.literal(1),
  fixtureDigest: digest,
  truthDigest: digest,
  anchors: z
    .array(
      z.strictObject({
        anchor: findingSourceAnchorSchema.pick({ kind: true, path: true, range: true }),
        alternativeRanges: z.array(findingSourceAnchorSchema.shape.range).min(1),
      }),
    )
    .default([]),
  citations: z
    .record(identifier, z.array(z.array(findingEvidenceSchema).min(1)).min(1))
    .default({}),
});

type SourceRange = FindingSourceAnchor['range'];

/** Supplies approved coordinate alternatives without changing the original expectations. */
export class ReviewedEquivalents {
  private readonly ranges = new Map<string, SourceRange>();
  private readonly citations = new Map<string, readonly (readonly FindingEvidenceAnchor[])[]>();

  private constructor(
    private readonly data: z.output<typeof schema>,
    expectations: readonly Expectation[],
  ) {
    const approved = ReviewedEquivalents.approvedAnchors(expectations);
    const canonical = new Set<string>();
    for (const { anchor, alternativeRanges } of data.anchors) {
      const { kind, path, range } = anchor;
      PinnedEvidence.assertPath(path);
      const key = ReviewedEquivalents.key(kind, path, range);
      if (!approved.has(key) || canonical.has(key))
        throw new Error('Anchor alternatives require a unique approved anchor.');
      canonical.add(key);
      for (const alternative of alternativeRanges) {
        const alternateKey = ReviewedEquivalents.key(kind, path, alternative);
        if (approved.has(alternateKey) || this.ranges.has(alternateKey))
          throw new Error('An equivalent anchor range must identify a single approved anchor.');
        this.ranges.set(alternateKey, range);
      }
    }
    for (const [id, sets] of Object.entries(data.citations)) {
      if (!expectations.some((entry) => entry.id === id && entry.reviewedEvidence.length > 0))
        throw new Error(`Citation alternatives require reviewed evidence on expectation ${id}.`);
      for (const citation of sets.flat()) PinnedEvidence.assertPath(citation.path);
      this.citations.set(id, sets);
    }
  }

  /** Decodes a trusted dataset file and checks that every alternative has an approved base. */
  static parse(value: unknown, expectations: readonly Expectation[]): ReviewedEquivalents {
    return new ReviewedEquivalents(schema.parse(value), expectations);
  }

  /** Rejects alternatives attached to source or golden answers other than the reviewed versions. */
  verifyIdentity(fixtureDigest: string, truthDigest: string): void {
    if (this.data.fixtureDigest !== fixtureDigest)
      throw new Error('Reviewed equivalence metadata does not match the reviewed fixture.');
    if (this.data.truthDigest !== truthDigest)
      throw new Error('Reviewed equivalence metadata does not match the reviewed golden answers.');
  }

  /** Changes only a reviewed anchor's range, preserving its kind, path and qualifiers. */
  canonicalRange(value: object): SourceRange | undefined {
    const key = ReviewedEquivalents.anchorKey(value);
    return key === undefined ? undefined : this.ranges.get(key);
  }

  /** Returns alternative complete citation sets for a single approved expectation. */
  citationSets(id: string): readonly (readonly FindingEvidenceAnchor[])[] {
    return this.citations.get(id) ?? [];
  }

  private static approvedAnchors(expectations: readonly Expectation[]): ReadonlySet<string> {
    const keys = new Set<string>();
    const visit = (value: unknown): void => {
      if (typeof value !== 'object' || value === null) return;
      const key = this.anchorKey(value);
      if (key !== undefined) keys.add(key);
      Object.values(value).forEach(visit);
    };
    for (const entry of expectations) {
      visit(entry.finding);
      if (entry.category === 'unresolved') visit(entry.limitation);
    }
    return keys;
  }

  private static anchorKey(value: object): string | undefined {
    if (
      'kind' in value &&
      typeof value.kind === 'string' &&
      'path' in value &&
      typeof value.path === 'string' &&
      'range' in value
    )
      return this.key(value.kind, value.path, value.range);
    return undefined;
  }

  private static key(kind: string, path: string, range: unknown): string {
    return CanonicalIdentity.serialize([kind, path, range], 'preserve');
  }
}
