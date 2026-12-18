import type {
  Coverage,
  Record_CallSite,
  Record_Callable,
  Record_ClassDeclaration,
  Record_SourceSpan,
  Record_TargetBinding,
  SirRecord,
} from '@narys/semantic-model';
import type { EvidenceSpan } from '@narys/semantic-model/domain/source-evidence';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import type { SourceAnchorResolver } from './source-anchor-resolver';

type Entry = Record_CallSite | Record_Callable;
type Implementation = Record_ClassDeclaration | Record_Callable;

interface SourceReachability {
  possible(span: EvidenceSpan, start: number, end: number, ownerStart: number): boolean;
  invocationPossible(span: EvidenceSpan, ownerStart: number): boolean;
}

interface CallPath {
  readonly target: Record_Callable;
  readonly calls: readonly CheckedCall[];
  readonly cited: boolean;
}

interface CheckedCall {
  readonly site: Record_CallSite;
  readonly binding: Record_TargetBinding;
  readonly target: Record_Callable;
}

interface Witness {
  readonly entry: Entry;
  readonly target: Record_Callable;
  readonly evidence: readonly Record_SourceSpan[];
  readonly headers: readonly {
    readonly declaration: Record_SourceSpan;
    readonly body: Record_SourceSpan;
  }[];
  readonly citations: ReadonlySet<Record_SourceSpan['id']>;
}

type SearchResult =
  | { readonly kind: 'witnessed'; readonly witness: Witness }
  | {
      readonly kind: 'unconfirmed';
      readonly reason: string;
      readonly reachedId?: Record_Callable['id'];
    };

/** Finds a concrete, cited source relationship for each proposed entry and implementation pair. */
export class CapabilitySourceWitnesses {
  static readonly #maxHops = 16;
  static readonly #maxCalls = 2048;
  static readonly #statements: ReadonlySet<SirRecord['kind']> = new Set([
    RecordKinds.Assignment,
    RecordKinds.Evaluation,
    RecordKinds.Return,
    RecordKinds.Throw,
    RecordKinds.Await,
    RecordKinds.Break,
    RecordKinds.Continue,
    RecordKinds.GuardCondition,
  ]);
  readonly #records: ReadonlyMap<string, SirRecord>;
  readonly #owners: ReadonlyMap<string, string>;
  readonly #bodies: Map<string, Record_SourceSpan> = new Map<string, Record_SourceSpan>();
  readonly #calls: Map<string, Record_CallSite[]> = new Map<string, Record_CallSite[]>();
  #incoming: ReadonlyMap<string, readonly CheckedCall[]> | undefined;
  readonly #bodySpans: Map<string, Record_SourceSpan[]> = new Map<string, Record_SourceSpan[]>();
  readonly #flow: {
    readonly completeOwners: ReadonlySet<string>;
    readonly reachable: ReadonlySet<string>;
  };
  readonly #source: SourceAnchorResolver;
  readonly #reachability: SourceReachability;
  readonly #unconfirmedDispatches: ReadonlySet<string>;

  public constructor(
    records: ReadonlyMap<string, SirRecord>,
    owners: ReadonlyMap<string, string>,
    source: SourceAnchorResolver,
    coverage: readonly Coverage[],
    reachability: SourceReachability,
  ) {
    this.#records = records;
    this.#owners = owners;
    this.#source = source;
    this.#reachability = reachability;
    this.#flow = CapabilitySourceWitnesses.#completeFlow(records, coverage);
    this.#unconfirmedDispatches = new Set(
      coverage.flatMap(({ subjectId, analysis, status }) =>
        analysis === 'behavior' &&
        status !== 'complete' &&
        records.get(subjectId)?.kind === RecordKinds.CallSite
          ? [subjectId]
          : [],
      ),
    );
    for (const record of records.values()) {
      if (record.kind === RecordKinds.Sequence && record.placement?.kind === 'root') {
        const [span] = this.#spans(record);
        if (span !== undefined) this.#bodies.set(record.ownerId, span);
      }
    }
    for (const record of records.values()) {
      if (record.kind === RecordKinds.CallSite && record.callerId !== undefined) {
        if (!this.#compiledReachability(record)) continue;
        const calls = this.#calls.get(record.callerId) ?? [];
        calls.push(record);
        this.#calls.set(record.callerId, calls);
      }
      if (
        CapabilitySourceWitnesses.#statements.has(record.kind) &&
        'ownerId' in record &&
        record.ownerId !== undefined
      ) {
        if (!this.#compiledReachability(record)) continue;
        const spans = this.#bodySpans.get(record.ownerId) ?? [];
        spans.push(...this.#spans(record));
        this.#bodySpans.set(record.ownerId, spans);
      }
    }
    for (const calls of this.#calls.values()) calls.sort((a, b) => a.id.localeCompare(b.id));
  }

  /** Bodyless declarations can name a callable but do not establish an implementation. */
  public executable(record: SirRecord): record is Entry {
    return (
      (record.kind === RecordKinds.Callable && this.#bodies.has(record.id)) ||
      (record.kind === RecordKinds.CallSite &&
        this.#compiledReachability(record) &&
        this.#reachableCall(record))
    );
  }

  /** An invocation claim must resolve to the same unique implementation as a path step. */
  public confirmsDispatch(site: Record_CallSite, targetId: Record_Callable['id']): boolean {
    return this.#uniqueTarget(site)?.target.id === targetId;
  }

  /** One reachable, unambiguous call between proposed members can explain a shared responsibility. */
  public *directCallsTo(
    target: Record_Callable,
    memberOf: (caller: string) => string | undefined,
    byMember: ReadonlyMap<string, ReadonlyMap<Record_SourceSpan['id'], EvidenceSpan>>,
  ): Iterable<{
    readonly memberId: string;
    readonly cited: boolean;
    readonly evidenceIds: readonly Record_SourceSpan['id'][];
  }> {
    if (this.#incoming === undefined) {
      const incoming = new Map<string, CheckedCall[]>();
      for (const calls of this.#calls.values()) {
        for (const site of calls) {
          const checked = this.#uniqueTarget(site);
          if (!checked) continue;
          const bucket = incoming.get(checked.target.id) ?? [];
          bucket.push(checked);
          incoming.set(checked.target.id, bucket);
        }
      }
      for (const calls of incoming.values())
        calls.sort((a, b) => a.site.id.localeCompare(b.site.id));
      this.#incoming = incoming;
    }
    for (const { site, binding } of this.#incoming.get(target.id) ?? []) {
      if (site.callerId === undefined) continue;
      const memberId = memberOf(site.callerId);
      if (memberId === undefined || memberId === target.id || !this.#reachableCall(site)) continue;
      const evidence = [...this.#spans(site), ...this.#spans(binding)];
      if (evidence.some((span) => this.#source.excerpt(span) === undefined)) continue;
      const citations = byMember.get(memberId);
      yield {
        memberId,
        cited: citations !== undefined && this.#matches(citations, site),
        evidenceIds: evidence.map((span) => span.id),
      };
    }
  }

  public find(
    entry: Entry,
    proposed: Implementation,
    citations: ReadonlyMap<Record_SourceSpan['id'], EvidenceSpan>,
  ): SearchResult {
    const firstCall = entry.kind === RecordKinds.CallSite ? this.#uniqueTarget(entry) : undefined;
    const first = entry.kind === RecordKinds.Callable ? entry : firstCall?.target;
    if (first === undefined || !this.#bodies.has(first.id))
      return { kind: 'unconfirmed', reason: 'capability-dispatch-unconfirmed' };
    const pending: CallPath[] = [
      {
        target: first,
        calls: firstCall === undefined ? [] : [firstCall],
        cited: entry.kind === RecordKinds.CallSite && this.#matches(citations, entry),
      },
    ];
    const visited = new Map<Record_Callable['id'], Set<boolean>>();
    const reached = new Set<Record_Callable['id']>();
    let best: Witness | undefined;
    let unresolved = false;
    let truncated = false;
    let calls = 0;
    for (const path of pending) {
      const { target } = path;
      const states = visited.get(target.id) ?? new Set<boolean>();
      if (states.has(path.cited)) continue;
      states.add(path.cited);
      visited.set(target.id, states);
      if (this.#matchesImplementation(proposed, target)) {
        reached.add(target.id);
        best ??= this.#witness(entry, path, citations);
        if (proposed.kind === RecordKinds.Callable && best !== undefined) break;
        if (reached.size > 1) return { kind: 'unconfirmed', reason: 'capability-class-ambiguous' };
        // An implementation ends the path. A class anchor names the first reached method.
        continue;
      }
      const outgoing = this.#calls.get(target.id) ?? [];
      if (path.calls.length >= CapabilitySourceWitnesses.#maxHops) {
        if (outgoing.some((call) => this.#reachableCall(call))) truncated = true;
        continue;
      }
      for (const call of outgoing) {
        calls += 1;
        if (calls > CapabilitySourceWitnesses.#maxCalls) {
          truncated = true;
          break;
        }
        if (!this.#reachableCall(call)) continue;
        const next = this.#uniqueTarget(call);
        if (next === undefined) unresolved = true;
        else if (
          next.target.id !== target.id &&
          !path.calls.some(({ site }) => site.callerId === next.target.id)
        )
          pending.push({
            target: next.target,
            calls: [...path.calls, next],
            cited: path.cited || this.#matches(citations, call),
          });
      }
      if (calls > CapabilitySourceWitnesses.#maxCalls) break;
    }
    if (best !== undefined && (!truncated || proposed.kind === RecordKinds.Callable))
      return { kind: 'witnessed', witness: best };
    const [reachedId] = reached;
    return {
      kind: 'unconfirmed',
      ...(reachedId === undefined ? {} : { reachedId }),
      reason: truncated
        ? 'capability-traversal-limit'
        : reached.size > 0
          ? 'capability-citation-unrelated'
          : unresolved
            ? 'capability-dispatch-unconfirmed'
            : 'capability-connection-unconfirmed',
    };
  }

  #matchesImplementation(proposed: Implementation, actual: Record_Callable): boolean {
    return proposed.kind === RecordKinds.Callable
      ? proposed.id === actual.id
      : actual.callableKind === 'method' && this.#owners.get(actual.id) === proposed.id;
  }

  #uniqueTarget(site: Record_CallSite): CheckedCall | undefined {
    if (
      site.contextId !== undefined ||
      this.#unconfirmedDispatches.has(site.id) ||
      site.callerId === undefined ||
      site.ownerId !== site.callerId ||
      !this.#bodies.has(site.callerId) ||
      this.#records.get(site.targetReferenceId)?.kind !== RecordKinds.WrittenCallTargetReference ||
      this.#spans(site).length === 0
    )
      return undefined;
    const targets = new Set<string>();
    let unqualified: Record_TargetBinding | undefined;
    for (const id of site.applicableBindingIds) {
      const binding = this.#records.get(id);
      if (
        binding?.kind !== RecordKinds.TargetBinding ||
        binding.referenceId !== site.targetReferenceId ||
        this.#spans(binding).length === 0
      )
        return undefined;
      targets.add(binding.callableId);
      if (binding.contextId === undefined) unqualified = binding;
    }
    // A contextual alternative cannot establish a globally applicable relationship.
    if (unqualified === undefined || targets.size !== 1) return undefined;
    const target = this.#records.get(unqualified.callableId);
    return target?.kind === RecordKinds.Callable && this.#bodies.has(target.id)
      ? { site, target, binding: unqualified }
      : undefined;
  }

  #witness(
    entry: Entry,
    path: CallPath,
    citations: ReadonlyMap<Record_SourceSpan['id'], EvidenceSpan>,
  ): Witness | undefined {
    const body = this.#bodies.get(path.target.id);
    if (body === undefined) return undefined;
    const calls = path.calls.flatMap(({ site, binding }) => {
      const location = this.#spans(site);
      return [
        ...location,
        ...this.#spans(binding).filter(
          (origin) =>
            !location.some(
              (span) =>
                span.path === origin.path &&
                span.fileSha256 === origin.fileSha256 &&
                span.startByte <= origin.startByte &&
                span.endByteExclusive >= origin.endByteExclusive,
            ),
        ),
      ];
    });
    const bodySpans = [
      ...(this.#bodySpans.get(path.target.id) ?? []),
      ...(this.#calls.get(path.target.id) ?? []).flatMap((call) => this.#referenceSpans(call)),
    ];
    if (bodySpans.length === 0 && this.#source.excerpt(body)?.startsWith('{') === false)
      bodySpans.push(body);
    const callSpans = path.calls.flatMap(({ site }) =>
      this.#referenceSpans(site).map((span) => ({ span, callerId: site.callerId })),
    );
    const used = new Set(
      [...citations].flatMap(([id, span]) =>
        bodySpans.some((occurrence) => this.#overlaps(span, occurrence, path.target.id)) ||
        callSpans.some(({ span: occurrence, callerId }) =>
          this.#overlaps(span, occurrence, callerId),
        )
          ? [id]
          : [],
      ),
    );
    if (used.size === 0) return undefined;
    const bodyWitness = bodySpans
      .filter((span) =>
        [...citations.values()].some((citation) => this.#overlaps(citation, span, path.target.id)),
      )
      .sort(
        (a, b) =>
          a.endByteExclusive - a.startByte - (b.endByteExclusive - b.startByte) ||
          a.startByte - b.startByte,
      )[0];
    const participants = new Set([
      ...(entry.kind === RecordKinds.Callable ? [entry.id] : []),
      ...path.calls.flatMap(({ site: { callerId } }) => (callerId === undefined ? [] : [callerId])),
      path.target.id,
    ]);
    const headers = [...participants].flatMap((id) => {
      const callable = this.#records.get(id);
      const root = this.#bodies.get(id);
      if (callable?.kind !== RecordKinds.Callable || root === undefined) return [];
      const [declaration] = this.#spans(callable);
      return declaration === undefined ? [] : [{ declaration, body: root }];
    });
    if (headers.length !== participants.size) return undefined;
    return {
      entry,
      target: path.target,
      evidence: [...calls, ...(bodyWitness === undefined ? [] : [bodyWitness])],
      headers,
      citations: used,
    };
  }

  #referenceSpans(call: Record_CallSite): readonly Record_SourceSpan[] {
    const reference = this.#records.get(call.targetReferenceId);
    return reference?.kind === RecordKinds.WrittenCallTargetReference ? this.#spans(reference) : [];
  }

  #spans(record: SirRecord): readonly Record_SourceSpan[] {
    return record.evidenceIds.flatMap((id) => {
      const span = this.#records.get(id);
      return span?.kind === RecordKinds.SourceSpan ? [span] : [];
    });
  }

  #matches(
    citations: ReadonlyMap<Record_SourceSpan['id'], EvidenceSpan>,
    call: Record_CallSite,
  ): boolean {
    const evidence = this.#referenceSpans(call);
    return [...citations.values()].some((span) =>
      evidence.some((occurrence) => this.#overlaps(span, occurrence, call.callerId)),
    );
  }

  #overlaps(
    citation: EvidenceSpan,
    occurrence: Record_SourceSpan,
    ownerId: string | undefined,
  ): boolean {
    if (citation.path !== occurrence.path || citation.fileSha256 !== occurrence.fileSha256)
      return false;
    const start = Math.max(citation.startByte, occurrence.startByte);
    const end = Math.min(citation.endByteExclusive, occurrence.endByteExclusive);
    const ownerStart = this.#ownerStart(occurrence, ownerId);
    return (
      start < end &&
      ownerStart !== undefined &&
      this.#reachability.possible(occurrence, start, end, ownerStart)
    );
  }

  #reachableCall(call: Record_CallSite): boolean {
    return this.#spans(call).some((span) => {
      const ownerStart = this.#ownerStart(span, call.callerId);
      return ownerStart !== undefined && this.#reachability.invocationPossible(span, ownerStart);
    });
  }

  #ownerStart(span: Record_SourceSpan, ownerId: string | undefined): number | undefined {
    const body = ownerId === undefined ? undefined : this.#bodies.get(ownerId);
    return body?.path === span.path && body.fileSha256 === span.fileSha256
      ? body.startByte
      : undefined;
  }

  #compiledReachability(occurrence: SirRecord): boolean {
    if (
      !('ownerId' in occurrence) ||
      occurrence.ownerId === undefined ||
      !this.#flow.completeOwners.has(occurrence.ownerId)
    )
      return true;
    const visited = new Set<string>();
    let node: SirRecord | undefined = occurrence;
    while (node !== undefined && !visited.has(node.id)) {
      if (this.#flow.reachable.has(node.id)) return true;
      if (!('placement' in node) || node.placement?.kind !== 'child') break;
      visited.add(node.id);
      node = this.#records.get(node.placement.parentId);
    }
    return false;
  }

  static #completeFlow(
    records: ReadonlyMap<string, SirRecord>,
    coverage: readonly Coverage[],
  ): { readonly completeOwners: ReadonlySet<string>; readonly reachable: ReadonlySet<string> } {
    const complete = new Set<string>(
      coverage.flatMap(({ subjectId, analysis, status }) =>
        analysis === 'behavior' && status === 'complete' ? [subjectId] : [],
      ),
    );
    const completeOwners = new Set<string>();
    for (const record of records.values()) {
      if (
        record.kind !== RecordKinds.ControlPoint ||
        record.pointKind !== 'entry' ||
        !complete.has(record.ownerId)
      )
        continue;
      const root = records.get(record.regionId);
      if (
        root?.kind === RecordKinds.Sequence &&
        root.placement?.kind === 'root' &&
        root.ownerId === record.ownerId
      )
        completeOwners.add(record.ownerId);
    }
    const reachable = new Set<string>();
    for (const record of records.values()) {
      if (record.kind !== RecordKinds.ControlFlowTransition || !completeOwners.has(record.ownerId))
        continue;
      // The compiler only publishes reachable transitions for these bodies.
      reachable.add(record.sourceId);
      reachable.add(record.targetId);
      if (record.guardId !== undefined) reachable.add(record.guardId);
    }
    return { completeOwners, reachable };
  }
}
