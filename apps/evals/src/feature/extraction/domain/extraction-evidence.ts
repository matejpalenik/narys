import {
  SourceAnchor,
  SourceAnchorResolver,
  findingEvidenceSchema,
  findingSourceAnchorSchema,
  type FindingEvidenceAnchor,
  type SemanticFindingsArtifact,
} from '@narys/worker/findings';
import type { Snapshot } from '@narys/semantic-model';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import {
  EvidenceRevisions,
  EvidenceVerificationError,
  PinnedEvidence,
} from '@narys/semantic-model/domain/source-evidence';
import type { ReferenceCheck } from './extraction-output';

/** Verifies references against the original revision without inferring semantic support. */
export class ReferenceEvidence {
  readonly #origin: SourceOrigin;
  readonly #evidence: PinnedEvidence;
  readonly #resolver: SourceAnchorResolver | undefined;

  public constructor(
    origin: SourceOrigin,
    files: ReadonlyMap<string, Uint8Array>,
    structure?: Snapshot,
  ) {
    this.#origin = origin;
    const source = {
      read: (requested: SourceOrigin, path: string) =>
        requested.repository === origin.repository && requested.revision === origin.revision
          ? files.get(path)
          : undefined,
    };
    this.#evidence = new PinnedEvidence(EvidenceRevisions.create(origin, []), source);
    this.#resolver =
      structure === undefined ? undefined : new SourceAnchorResolver({ origin, structure, source });
  }

  public static citation({ path, range }: FindingEvidenceAnchor): string {
    return CanonicalIdentity.sha256(CanonicalIdentity.serialize({ path, range }, 'preserve'));
  }

  public inspect(artifact: SemanticFindingsArtifact): ReferenceCheck[] {
    const references = [
      ...artifact.findings.flatMap((finding) => this.#locate(finding, finding.id)),
      ...artifact.ontologySelection.flatMap((module) =>
        this.#locate(module, `ontology:${module.module}`),
      ),
    ];
    return references.sort(
      (left, right) =>
        left.owner.localeCompare(right.owner) ||
        left.citation.localeCompare(right.citation) ||
        left.resolution.localeCompare(right.resolution),
    );
  }

  #locate(node: unknown, owner: string): ReferenceCheck[] {
    if (typeof node !== 'object' || node === null) return [];
    if ('path' in node && 'range' in node) {
      // The production decoder has already validated the full anchor, including any referent.
      const evidence = findingEvidenceSchema.parse({
        path: node.path,
        range: node.range,
        ...('excerpt' in node ? { excerpt: node.excerpt } : {}),
      });
      const anchor = findingSourceAnchorSchema.safeParse(node);
      const base = this.#check(evidence, owner, anchor.success);
      const results: ReferenceCheck[] = [base];
      if (anchor.success && this.#resolver !== undefined) {
        const resolution = this.#resolver.resolve(anchor.data);
        results[0] = {
          ...base,
          resolution: resolution.kind === 'resolved' ? 'resolved' : 'unresolved',
        };
      }
      if (anchor.success && anchor.data.enclosing !== undefined)
        results.push(
          this.#check({ path: evidence.path, range: anchor.data.enclosing.range }, owner, false),
        );
      return results;
    }
    return Object.values(node).flatMap((child: unknown) => this.#locate(child, owner));
  }

  #check(evidence: FindingEvidenceAnchor, owner: string, referent: boolean): ReferenceCheck {
    const common = {
      owner,
      path: evidence.path,
      citation: ReferenceEvidence.citation(evidence),
      resolution: referent ? ('unassessed' as const) : ('not-applicable' as const),
    };
    try {
      const anchor = SourceAnchor.at(evidence);
      const span = this.#evidence.locate(this.#origin, anchor.path, anchor.range);
      if (
        anchor.excerpt !== undefined &&
        this.#evidence.verify(this.#origin, span) !== anchor.excerpt
      )
        return { ...common, validity: 'invalid', reason: 'Excerpt differs from pinned source.' };
      return { ...common, validity: 'verified' };
    } catch (error) {
      if (!(error instanceof EvidenceVerificationError)) throw error;
      return { ...common, validity: 'invalid', reason: error.issue };
    }
  }
}
