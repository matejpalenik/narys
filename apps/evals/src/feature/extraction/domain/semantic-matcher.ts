import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import type { FindingEvidenceAnchor, SemanticFinding } from '@narys/worker/findings';
import type { Json } from '../../evaluation/domain/model';
import type { Expectation } from './ground-truth';
import type { ReviewedEquivalents } from './reviewed-equivalents';

const prose = new Set(['name', 'purpose', 'description', 'objective', 'reason']);
const descriptive = new Set(['id', 'evidence', 'excerpt', 'basis', 'uncertainty']);
const unordered = new Set([
  'members',
  'entries',
  'steps',
  'transitions',
  'conditions',
  'implementations',
  'classifications',
  'inputs',
  'outcomes',
  'correlation',
  'eligibility',
]);

type Normalize = (value: unknown, key?: string) => Json | undefined;

interface IndexedFinding {
  readonly finding: SemanticFinding;
  readonly signature: string;
}

export interface FindingMatch {
  readonly expectation: Expectation;
  readonly finding: SemanticFinding;
}

/** Removes aliases and preserves semantic graph direction, qualified properties and source identity. */
class FindingShapes {
  public static compareKeys(left: string, right: string): number {
    return left < right ? -1 : left > right ? 1 : 0;
  }

  readonly #byId: ReadonlyMap<string, SemanticFinding>;
  readonly #identities: Map<string, string> = new Map<string, string>();
  readonly #shapes: WeakMap<SemanticFinding, Json | undefined> = new WeakMap();
  readonly #includeText: boolean;
  readonly #equivalents: ReviewedEquivalents | undefined;

  public constructor(
    findings: readonly SemanticFinding[],
    includeText: boolean,
    equivalents?: ReviewedEquivalents,
  ) {
    this.#includeText = includeText;
    this.#equivalents = equivalents;

    this.#byId = new Map(findings.map((item) => [item.id, item]));
  }

  public shape(
    finding: SemanticFinding,
    active: ReadonlySet<string> = new Set(),
  ): Json | undefined {
    if (active.has(finding.id)) return undefined;
    if (this.#shapes.has(finding)) return this.#shapes.get(finding);
    const inside = new Set([...active, finding.id]);
    const reference = (id: string): string | undefined => {
      const known = this.#identities.get(id);
      if (known !== undefined) return known;
      const target = this.#byId.get(id);
      const shape = target === undefined ? undefined : this.shape(target, inside);
      if (shape === undefined) return undefined;
      const identity = CanonicalIdentity.sha256(CanonicalIdentity.serialize(shape, 'preserve'));
      this.#identities.set(id, identity);
      return identity;
    };
    const normalize: Normalize = (value, key) => {
      if (
        value === null ||
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean'
      )
        return value;
      if (Array.isArray(value)) {
        const children = value.map((child: unknown) => normalize(child));
        if (children.some((child) => child === undefined)) return undefined;
        const output = children.filter((child) => child !== undefined);
        return key !== undefined && unordered.has(key)
          ? output.sort((left, right) =>
              FindingShapes.compareKeys(this.#code(left), this.#code(right)),
            )
          : output;
      }
      if (typeof value !== 'object' || value === null) return undefined;
      if (
        'kind' in value &&
        value.kind === 'finding' &&
        'id' in value &&
        typeof value.id === 'string'
      ) {
        const identity = reference(value.id);
        return identity === undefined ? undefined : { finding: identity };
      }
      const fields: [string, Json][] = [];
      const canonicalRange = this.#equivalents?.canonicalRange(value);
      for (const [field, child] of Object.entries(value)) {
        if (
          child === undefined ||
          descriptive.has(field) ||
          (!this.#includeText && prose.has(field))
        )
          continue;
        const normalized = normalize(field === 'range' ? (canonicalRange ?? child) : child, field);
        if (normalized === undefined) return undefined;
        fields.push([field, normalized]);
      }
      return Object.fromEntries(fields);
    };
    const result =
      finding.kind === 'workflow' ? this.#workflow(finding, normalize) : normalize(finding);
    this.#shapes.set(finding, result);
    return result;
  }

  #workflow(
    finding: Extract<SemanticFinding, { kind: 'workflow' }>,
    normalize: Normalize,
  ): Json | undefined {
    const ids = new Map<string, string>();
    for (const step of finding.steps) {
      const identity = normalize({ participant: step.participant, occurrence: step.occurrence });
      if (identity === undefined || ids.has(step.id)) return undefined;
      ids.set(step.id, this.#code(identity));
    }
    const entries = finding.entries.map((id) => ids.get(id));
    const steps = finding.steps.map((step) => ({ ...step, stepKey: ids.get(step.id) }));
    const transitions = finding.transitions.map((transition) => ({
      ...transition,
      from: ids.get(transition.from),
      to: ids.get(transition.to),
    }));
    if (
      entries.some((id) => id === undefined) ||
      transitions.some(({ from, to }) => from === undefined || to === undefined)
    )
      return undefined;
    return normalize({ ...finding, entries, steps, transitions });
  }

  #code(value: Json): string {
    return CanonicalIdentity.serialize(value, 'preserve');
  }
}

/** Allocates each distinct observed claim to at most one required or optional expectation. */
export class SemanticMatcher {
  readonly #exact: FindingShapes;
  readonly #structural: FindingShapes;
  readonly #expectedExact: FindingShapes;
  readonly #expectedStructural: FindingShapes;
  readonly #observations: readonly IndexedFinding[];
  readonly #actual: readonly SemanticFinding[];
  readonly #equivalents: ReviewedEquivalents | undefined;

  public constructor(
    actual: readonly SemanticFinding[],
    expected: readonly Expectation[],
    equivalents?: ReviewedEquivalents,
  ) {
    this.#actual = actual;
    this.#equivalents = equivalents;

    const annotations = expected.flatMap((entry) =>
      entry.category === 'unresolved' && entry.limitation !== undefined
        ? [entry.finding, entry.limitation]
        : [entry.finding],
    );
    this.#exact = new FindingShapes(actual, true, equivalents);
    this.#structural = new FindingShapes(actual, false, equivalents);
    this.#expectedExact = new FindingShapes(annotations, true, equivalents);
    this.#expectedStructural = new FindingShapes(annotations, false, equivalents);
    this.#observations = actual
      .map((finding) => ({
        finding,
        signature: this.#signature(finding),
      }))
      .sort(
        (left, right) =>
          FindingShapes.compareKeys(left.signature, right.signature) ||
          FindingShapes.compareKeys(left.finding.id, right.finding.id),
      );
  }

  public matches(expectation: Expectation, exemplar = expectation.finding): SemanticFinding[] {
    const observed = expectation.matchText ? this.#exact : this.#structural;
    const expected = expectation.matchText ? this.#expectedExact : this.#expectedStructural;
    const target = expected.shape(exemplar);
    if (target === undefined) return [];
    return this.#observations.flatMap(({ finding }) =>
      finding.kind === exemplar.kind &&
      this.#subset(target, observed.shape(finding)) &&
      this.matchingCitationSets(finding, expectation).length > 0
        ? [finding]
        : [],
    );
  }

  /** Finds complete reviewed citation sets supplied by this finding. */
  public matchingCitationSets(
    finding: SemanticFinding,
    expectation: Expectation,
  ): readonly (readonly FindingEvidenceAnchor[])[] {
    const alternatives = this.#equivalents?.citationSets(expectation.id) ?? [];
    return [expectation.reviewedEvidence, ...alternatives].filter((set) =>
      this.#cites(finding, set),
    );
  }

  public allocate(
    required: readonly Expectation[],
    optional: readonly Expectation[],
    blocked: ReadonlySet<string>,
  ): FindingMatch[] {
    const assigned = new Map<string, FindingMatch>();
    const match = (
      entry: Expectation,
      visited: Set<string>,
      protectedIds: ReadonlySet<string>,
    ): boolean => {
      for (const finding of this.matches(entry)) {
        const key = this.#signature(finding);
        if (blocked.has(finding.id) || protectedIds.has(key) || visited.has(key)) continue;
        visited.add(key);
        const previous = assigned.get(key);
        if (previous === undefined || match(previous.expectation, visited, protectedIds)) {
          assigned.set(key, { expectation: entry, finding });
          return true;
        }
      }
      return false;
    };
    for (const entry of [...required].sort((a, b) => FindingShapes.compareKeys(a.id, b.id)))
      match(entry, new Set(), new Set());
    const preserved = new Set(assigned.keys());
    for (const entry of [...optional].sort((a, b) => FindingShapes.compareKeys(a.id, b.id)))
      match(entry, new Set(), preserved);
    return [...assigned.values()].sort((a, b) =>
      FindingShapes.compareKeys(a.expectation.id, b.expectation.id),
    );
  }

  public duplicates(credited: ReadonlySet<string>): readonly SemanticFinding[] {
    const accepted = new Map(
      this.#actual
        .filter((finding) => credited.has(finding.id))
        .map((item) => [this.#signature(item), item.id]),
    );
    return this.#observations.flatMap(({ finding, signature }) =>
      accepted.has(signature) && accepted.get(signature) !== finding.id ? [finding] : [],
    );
  }

  #signature(finding: SemanticFinding): string {
    // Purpose and descriptions are meaningful when a claim lacks a qualified predicate.
    const semantic =
      finding.kind === 'system-purpose' ||
      finding.kind === 'limitation' ||
      (finding.kind === 'interpretation' && finding.role === undefined)
        ? this.#exact.shape(finding)
        : this.#structural.shape(finding);
    return semantic === undefined
      ? `unresolved:${finding.id}`
      : CanonicalIdentity.serialize(semantic, 'preserve');
  }

  #cites(finding: SemanticFinding, evidence: readonly FindingEvidenceAnchor[]): boolean {
    const citations = finding.evidence ?? [];
    return evidence.every(({ path, range, excerpt }) =>
      citations.some(
        (citation) =>
          path === citation.path &&
          CanonicalIdentity.serialize(range, 'preserve') ===
            CanonicalIdentity.serialize(citation.range, 'preserve') &&
          (excerpt === undefined || excerpt === citation.excerpt),
      ),
    );
  }

  #subset(expected: Json, actual: Json | undefined): boolean {
    if (expected === null || typeof expected !== 'object') return expected === actual;
    if (actual === undefined || actual === null || typeof actual !== 'object') return false;
    if (Array.isArray(expected)) {
      if (!Array.isArray(actual) || expected.length !== actual.length) return false;
      const available = [...actual];
      return expected.every((item) => {
        const match = available.findIndex((other) => this.#subset(item, other));
        if (match < 0) return false;
        available.splice(match, 1);
        return true;
      });
    }
    return (
      !Array.isArray(actual) &&
      Object.entries(expected).every(
        ([key, child]) => Object.hasOwn(actual, key) && this.#subset(child, actual[key]),
      )
    );
  }
}
