import type { Record_SourceSpan, SirRecord } from '@narys/semantic-model';
import type { EvidenceSpan } from '@narys/semantic-model/domain/source-evidence';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import type { CapabilitySourceWitnesses } from './capability-source-witnesses';

type SpanId = Record_SourceSpan['id'];
interface Member {
  readonly record: SirRecord;
  readonly span: Record_SourceSpan;
}

/** Source support for an inferred grouping. Never infer a new call or a component boundary. */
export class ResponsibilityMembership {
  readonly #members = new Map<string, Member>();
  readonly #support = new Map<string, readonly SpanId[]>();
  readonly #used = new Set<SpanId>();

  public constructor(
    members: readonly Member[],
    citations: ReadonlyMap<SpanId, EvidenceSpan>,
    parents: ReadonlyMap<string, string>,
    witnesses: () => CapabilitySourceWitnesses,
  ) {
    const byPath = new Map<string, Map<SpanId, EvidenceSpan>>();
    for (const [id, span] of citations) {
      const file = byPath.get(span.path) ?? new Map<SpanId, EvidenceSpan>();
      file.set(id, span);
      byPath.set(span.path, file);
    }
    const byMember = new Map<string, ReadonlyMap<SpanId, EvidenceSpan>>();
    for (const member of members) {
      const { record, span } = member;
      this.#members.set(record.id, member);
      const direct = new Map<SpanId, EvidenceSpan>();
      for (const [id, citation] of byPath.get(span.path) ?? []) {
        if (citation.fileSha256 !== span.fileSha256) continue;
        const within =
          citation.startColumn === undefined
            ? span.startLine <= citation.startLine && citation.endLine <= span.endLine
            : span.startByte <= citation.startByte &&
              citation.endByteExclusive <= span.endByteExclusive;
        if (!within) continue;
        this.#used.add(id);
        direct.set(id, citation);
      }
      if (direct.size === 0) continue;
      byMember.set(record.id, direct);
      this.#support.set(record.id, [...new Set([span.id, ...direct.keys()])].sort());
    }
    if (this.#used.size === 0 || this.#support.size === this.#members.size) return;

    // A cited call can name its target. An uncited caller needs its own checked
    // invocation of a cited target. Never propagate support along a chain.
    const linked = new Map<string, readonly SpanId[]>();
    // Choose one reproducible witness per otherwise unsupported member, in
    // canonical target and call-site order, regardless of proposal order.
    for (const id of [...this.#members.keys()].sort()) {
      const member = this.#members.get(id);
      if (!member) continue;
      const { record, span } = member;
      if (record.kind !== RecordKinds.Callable) continue;
      const calls = [
        ...witnesses().directCallsTo(record, (id) => this.#enclosing(id, parents), byMember),
      ];
      const namedBy = calls.find((call) => call.cited);
      const target = this.#support.get(record.id) ?? (namedBy && [span.id, ...namedBy.evidenceIds]);
      if (!target) continue;
      if (namedBy) linked.set(record.id, target);
      for (const call of calls) {
        const caller = this.#members.get(call.memberId);
        if (!caller || this.#support.has(call.memberId) || linked.has(call.memberId)) continue;
        linked.set(call.memberId, [caller.span.id, ...call.evidenceIds, ...target]);
      }
    }
    for (const [member, ids] of linked) this.#support.set(member, [...new Set(ids)].sort());
  }

  public cited(id: SpanId): boolean {
    return this.#used.has(id);
  }

  public evidence(id: string): readonly SpanId[] | undefined {
    return this.#support.get(id);
  }

  #enclosing(caller: string, parents: ReadonlyMap<string, string>): string | undefined {
    const seen = new Set<string>();
    let id: string | undefined = caller;
    while (id !== undefined && !seen.has(id)) {
      if (this.#members.has(id)) return id;
      seen.add(id);
      id = parents.get(id);
    }
    return undefined;
  }
}
