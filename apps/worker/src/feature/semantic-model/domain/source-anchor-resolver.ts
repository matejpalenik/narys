import type { RecordKind, Record_SourceSpan, SirRecord, Snapshot } from '@narys/semantic-model';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import {
  SOURCE_REFERENT_KINDS,
  SourceAnchor,
  type SourceLocation,
  type SourceReferent,
} from './source-anchor';
import {
  EvidenceIssue,
  EvidenceRevisions,
  EvidenceVerificationError,
  PinnedEvidence,
  type EvidenceSpan,
  type PinnedSourceReader,
} from '@narys/semantic-model/domain/source-evidence';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';

/** How pinned source or available structural analysis limited a finding. */
type AnchorIssue = { readonly kind: 'unresolved' | 'invalid' | 'unauthorized' | 'unsupported' };

/** Result of binding an agent-supplied location to one established record. */
export type SourceAnchorResolution =
  | { readonly kind: 'resolved'; readonly record: SirRecord; readonly span: Record_SourceSpan }
  | { readonly kind: 'ambiguous'; readonly candidates: readonly string[] }
  | AnchorIssue;

/** Evidence can be verified without establishing a computational referent. */
export type EvidenceAnchorResolution =
  { readonly kind: 'verified'; readonly span: EvidenceSpan } | AnchorIssue;

/** Binds requests to the trusted origin, its source reader, and known excluded paths. */
interface SourceAnchorIndexInputs {
  readonly origin: SourceOrigin;
  readonly structure: Snapshot;
  readonly source: PinnedSourceReader;
  readonly excludedPaths?: ReadonlySet<string>;
}

interface Candidate {
  readonly record: SirRecord;
  readonly span: Record_SourceSpan;
  readonly owner?: SirRecord;
  readonly qualifiers: readonly string[];
}

/** Resolves source anchors using exact coordinates and the local structural snapshot. */
export class SourceAnchorResolver {
  readonly #origin: SourceOrigin;
  readonly #evidence: PinnedEvidence;
  readonly #records: ReadonlyMap<string, SirRecord>;
  readonly #parents: Map<string, Set<string>> = new Map<string, Set<string>>();
  readonly #contextPaths: Map<string, ReadonlySet<string>> = new Map<string, ReadonlySet<string>>();
  readonly #byByte: Map<string, Candidate[]> = new Map<string, Candidate[]>();
  readonly #byLine: Map<string, Candidate[]> = new Map<string, Candidate[]>();
  readonly #namedReferents: Map<string, Candidate[]> = new Map<string, Candidate[]>();
  readonly #excluded: ReadonlySet<string>;

  public constructor({ origin, structure, source, excludedPaths }: SourceAnchorIndexInputs) {
    this.#origin = Object.freeze({ ...origin });
    this.#records = new Map(structure.records.map((record) => [record.id, record]));
    const primary = this.#records.get(structure.sourceRevisionId);
    if (
      primary?.kind !== RecordKinds.SourceRevision ||
      primary.repositoryIdentifier !== origin.repository ||
      primary.revisionIdentifier !== origin.revision
    )
      throw new EvidenceVerificationError(EvidenceIssue.UnauthorizedOrigin);
    this.#evidence = new PinnedEvidence(EvidenceRevisions.create(this.#origin, []), source);
    this.#excluded = new Set(excludedPaths);
    this.#index(structure);
  }

  /** Returns a uniquely verified structural record or the reason binding must be withheld. */
  public resolve(input: SourceReferent): SourceAnchorResolution {
    try {
      if (
        this.#excluded.has(input.path) ||
        (input.projectPath !== undefined && this.#excluded.has(input.projectPath))
      )
        return { kind: 'unauthorized' };
      const anchor = SourceAnchor.at(input);
      const interval = this.#evidence.locate(this.#origin, anchor.path, anchor.range);
      if (input.projectPath !== undefined) PinnedEvidence.assertPath(input.projectPath);
      const enclosing =
        input.enclosing === undefined
          ? undefined
          : this.#evidence.locate(
              this.#origin,
              anchor.path,
              SourceAnchor.at({ path: anchor.path, range: input.enclosing.range }).range,
            );
      const table = anchor.range.kind === 'lines' ? this.#byLine : this.#byByte;
      const kinds = SOURCE_REFERENT_KINDS[input.kind];
      const exact = kinds.flatMap(
        (kind) => table.get(this.#key(kind, interval, anchor.range.kind)) ?? [],
      );
      const candidates =
        exact.length === 0 && anchor.range.kind === 'lines'
          ? this.#namedCandidates(input, kinds, interval)
          : exact;
      const confirmed = this.#confirmExcerpt(anchor, interval, candidates);
      if (confirmed === undefined) return { kind: 'invalid' };
      if (confirmed.length === 0) return { kind: 'unsupported' };
      const scoped = confirmed.filter(
        (candidate) =>
          (input.qualifiedSymbol === undefined ||
            candidate.qualifiers.includes(input.qualifiedSymbol)) &&
          (enclosing === undefined ||
            this.#inScope(candidate, enclosing, input.enclosing?.qualifiedSymbol)),
      );
      if (scoped.length === 0) return { kind: 'unresolved' };
      const applicable =
        input.projectPath === undefined
          ? scoped
          : scoped.filter(
              ({ record }) =>
                record.contextId !== undefined &&
                this.#contextPaths.get(record.contextId)?.has(input.projectPath ?? '') === true,
            );
      if (applicable.length === 0) return { kind: 'unsupported' };
      const distinct = new Map(applicable.map((candidate) => [candidate.record.id, candidate]));
      if (distinct.size > 1) return { kind: 'ambiguous', candidates: [...distinct.keys()].sort() };
      const [bound] = distinct.values();
      if (bound === undefined) return { kind: 'unresolved' };
      this.#evidence.verify(this.#origin, bound.span);
      return { kind: 'resolved', record: bound.record, span: bound.span };
    } catch (error) {
      return this.#evidenceIssue(error);
    }
  }

  /** Locates evidence in exact bytes without requiring an existing structural record. */
  public verifyEvidence(input: SourceLocation): EvidenceAnchorResolution {
    try {
      if (this.#excluded.has(input.path)) return { kind: 'unauthorized' };
      const anchor = SourceAnchor.at(input);
      const span = this.#evidence.locate(this.#origin, anchor.path, anchor.range);
      if (
        anchor.excerpt !== undefined &&
        this.#evidence.verify(this.#origin, span) !== anchor.excerpt
      )
        return { kind: 'invalid' };
      return { kind: 'verified', span };
    } catch (error) {
      return this.#evidenceIssue(error);
    }
  }

  /** Rechecks an established witness against the same authorized source used for citations. */
  public excerpt(span: Record_SourceSpan): string | undefined {
    if (this.#excluded.has(span.path)) return undefined;
    try {
      return this.#evidence.verify(this.#origin, span);
    } catch (error) {
      this.#evidenceIssue(error);
      return undefined;
    }
  }

  #index(snapshot: Snapshot): void {
    for (const relationship of snapshot.associations) {
      if (
        relationship.kind === AssociationKinds.StructuralPart ||
        relationship.kind === AssociationKinds.Declares ||
        relationship.kind === AssociationKinds.CallableHasInput
      )
        this.#addParent(relationship.targetId, relationship.sourceId);
    }
    for (const record of snapshot.records) {
      if (record.kind !== RecordKinds.CallSite || record.ownerId === undefined) continue;
      this.#addParent(record.targetReferenceId, record.ownerId);
      for (const binding of record.applicableBindingIds) this.#addParent(binding, record.ownerId);
    }
    for (const context of snapshot.contexts) {
      if (context.kind === 'compiler-configuration')
        this.#contextPaths.set(
          context.id,
          new Set(this.#spans(context.evidenceIds).map(({ path }) => path)),
        );
    }
    const anchorKinds = new Set<RecordKind>(
      Object.values(SOURCE_REFERENT_KINDS).flatMap((kinds) => [...kinds]),
    );
    for (const record of snapshot.records) {
      if (!anchorKinds.has(record.kind)) continue;
      const owner = this.#owner(record);
      const qualifiers = this.#qualifiers(record);
      for (const span of this.#spans(record.evidenceIds)) {
        if (span.revisionId !== snapshot.sourceRevisionId) continue;
        const candidate = {
          record,
          span,
          ...(owner === undefined ? {} : { owner }),
          qualifiers,
        };
        this.#add(this.#byByte, this.#key(record.kind, span, 'columns'), candidate);
        this.#add(this.#byLine, this.#key(record.kind, span, 'lines'), candidate);
        if (record.kind === RecordKinds.SourceModule)
          this.#add(
            this.#namedReferents,
            this.#symbolKey(span.path, record.kind, undefined),
            candidate,
          );
        if (record.kind === RecordKinds.CallSite || this.#isDeclaration(record)) {
          for (const qualifier of qualifiers)
            this.#add(
              this.#namedReferents,
              this.#symbolKey(span.path, record.kind, qualifier),
              candidate,
            );
        }
      }
    }
  }

  #namedCandidates(
    input: SourceReferent,
    kinds: readonly RecordKind[],
    interval: EvidenceSpan,
  ): Candidate[] {
    // Occurrences must fit inside the cited lines. A declaration may be identified by a
    // smaller excerpt when its exact compiler-qualified name also agrees.
    return kinds.flatMap((kind) =>
      (
        this.#namedReferents.get(this.#symbolKey(interval.path, kind, input.qualifiedSymbol)) ?? []
      ).filter(({ span }) =>
        kind === RecordKinds.CallSite
          ? interval.startLine <= span.startLine && span.endLine <= interval.endLine
          : span.startLine <= interval.endLine && interval.startLine <= span.endLine,
      ),
    );
  }

  #symbolKey(path: string, kind: RecordKind, qualifier: string | undefined): string {
    return CanonicalIdentity.tuple([path, kind, qualifier ?? null]);
  }

  #addParent(child: string, parent: string): void {
    const parents = this.#parents.get(child) ?? new Set<string>();
    parents.add(parent);
    this.#parents.set(child, parents);
  }

  #add(table: Map<string, Candidate[]>, key: string, candidate: Candidate): void {
    const entries = table.get(key);
    if (entries === undefined) table.set(key, [candidate]);
    else entries.push(candidate);
  }

  #key(kind: RecordKind, span: EvidenceSpan, range: SourceAnchor['range']['kind']): string {
    return CanonicalIdentity.tuple([
      span.path,
      kind,
      range === 'lines' ? span.startLine : span.startByte,
      range === 'lines' ? span.endLine : span.endByteExclusive,
    ]);
  }

  #spans(ids: readonly string[]): Record_SourceSpan[] {
    return ids.flatMap((id) => {
      const record = this.#records.get(id);
      return record?.kind === RecordKinds.SourceSpan ? [record] : [];
    });
  }

  #owner(record: SirRecord): SirRecord | undefined {
    if ('ownerId' in record && record.ownerId !== undefined)
      return this.#records.get(record.ownerId);
    const parents = this.#parents.get(record.id);
    if (parents?.size !== 1) return undefined;
    const [parent] = parents;
    return parent === undefined ? undefined : this.#records.get(parent);
  }

  #qualifiedSymbol(record: SirRecord): string | undefined {
    if (
      record.kind === RecordKinds.WrittenCallTargetReference ||
      record.kind === RecordKinds.WrittenCallableReference
    )
      return record.writtenReferenceText;
    if (record.kind === RecordKinds.Callable && record.callableName === undefined) return undefined;
    if (!this.#isDeclaration(record)) return undefined;
    const names = [];
    const seen = new Set<string>();
    let node: SirRecord | undefined = record;
    while (node !== undefined && !seen.has(node.id)) {
      seen.add(node.id);
      if (
        node.kind === RecordKinds.Callable ||
        node.kind === RecordKinds.ClassDeclaration ||
        node.kind === RecordKinds.InterfaceDeclaration ||
        node.kind === RecordKinds.TypeDeclaration
      ) {
        const name = node.kind === RecordKinds.Callable ? node.callableName : node.descriptiveName;
        if (name !== undefined) names.push(name);
      }
      node = this.#owner(node);
    }
    return names.length === 0 ? undefined : names.reverse().join('.');
  }

  #qualifiers(record: SirRecord): readonly string[] {
    if (record.kind !== RecordKinds.CallSite) {
      const name = this.#qualifiedSymbol(record);
      return name === undefined ? [] : [name];
    }
    const written = this.#records.get(record.targetReferenceId);
    const names = new Set<string>();
    if (written?.kind === RecordKinds.WrittenCallTargetReference)
      names.add(written.writtenReferenceText);
    for (const id of record.applicableBindingIds) {
      const binding = this.#records.get(id);
      if (
        binding?.kind !== RecordKinds.TargetBinding ||
        binding.referenceId !== record.targetReferenceId
      )
        continue;
      const callable = this.#records.get(binding.callableId);
      const qualified = callable === undefined ? undefined : this.#qualifiedSymbol(callable);
      if (qualified !== undefined) names.add(qualified);
    }
    return [...names];
  }

  #isDeclaration(record: SirRecord): boolean {
    return (
      record.kind === RecordKinds.Callable ||
      record.kind === RecordKinds.TypeDeclaration ||
      record.kind === RecordKinds.ClassDeclaration ||
      record.kind === RecordKinds.InterfaceDeclaration
    );
  }

  #inScope(candidate: Candidate, scope: EvidenceSpan, qualifier: string | undefined): boolean {
    const owner = candidate.owner;
    if (
      owner === undefined ||
      (qualifier !== undefined && this.#qualifiedSymbol(owner) !== qualifier)
    )
      return false;
    return this.#spans(owner.evidenceIds).some(
      (span) =>
        span.path === scope.path &&
        span.revisionId === candidate.span.revisionId &&
        (scope.startColumn === undefined
          ? span.startLine === scope.startLine && span.endLine === scope.endLine
          : span.startByte === scope.startByte && span.endByteExclusive === scope.endByteExclusive),
    );
  }

  #confirmExcerpt(
    anchor: SourceAnchor,
    interval: EvidenceSpan,
    candidates: Candidate[],
  ): Candidate[] | undefined {
    if (
      anchor.excerpt === undefined ||
      this.#evidence.verify(this.#origin, interval) === anchor.excerpt
    )
      return candidates;
    if (anchor.range.kind === 'columns') return undefined;
    const exact = candidates.filter(
      ({ span }) => this.#evidence.verify(this.#origin, span) === anchor.excerpt,
    );
    return exact.length === 0 ? undefined : exact;
  }

  #evidenceIssue(error: unknown): AnchorIssue {
    if (!(error instanceof EvidenceVerificationError)) throw error;
    switch (error.issue) {
      case EvidenceIssue.UnauthorizedOrigin:
        return { kind: 'unauthorized' };
      case EvidenceIssue.Unavailable:
        return { kind: 'unresolved' };
      case EvidenceIssue.InvalidPath:
      case EvidenceIssue.InvalidEncoding:
      case EvidenceIssue.InvalidRange:
      case EvidenceIssue.DigestMismatch:
        return { kind: 'invalid' };
    }
  }
}
