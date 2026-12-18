import ts from 'typescript';
import type {
  IdentityKey,
  Placement,
  RecordId,
  RecordKind,
  Record_CallSite,
  Record_ControlPoint,
  Record_ControlFlowTransition,
  SirRecord,
} from '@narys/semantic-model';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import { BodySymbols, type BodySyntax, type FlowChecker } from './typescript-body-dependencies';
import type { StructuralKnowledge } from '../../domain/structural-knowledge';

type Parent = Extract<Placement, { kind: 'child' }>['parentId'];
type Occurrence = Extract<SirRecord, { kind: Parent extends RecordId<infer K> ? K : never }>;
export type LocalRecord =
  | Occurrence
  | Extract<
      SirRecord,
      {
        kind:
          | 'WrittenCallTargetReference'
          | 'GuardCondition'
          | 'ControlPoint'
          | 'ControlFlowTransition';
      }
    >;
type Slot<K extends RecordKind> = { readonly kind: K | undefined; readonly index: number };
type Position =
  | {
      readonly parent: Slot<Parent extends RecordId<infer K> ? K : never>;
      readonly order: number;
      readonly role: Extract<Placement, { kind: 'child' }>['exceptionRole'];
    }
  | undefined;
type Endpoint = Record_ControlFlowTransition['sourceId'] extends RecordId<infer K> ? K : never;
type Region = Record_ControlPoint['regionId'] extends RecordId<infer K> ? K : never;
type Control =
  | {
      readonly kind: 'ControlPoint';
      readonly region: Slot<Region>;
      readonly point: Record_ControlPoint['pointKind'];
    }
  | {
      readonly kind: 'ControlFlowTransition';
      readonly from: Slot<Endpoint>;
      readonly to: Slot<Endpoint>;
      readonly transition: Record_ControlFlowTransition['transitionKind'];
      readonly guard: Slot<'GuardCondition'> | undefined;
      readonly label: number | undefined;
    };
type Lexical =
  | { readonly kind: 'GuardCondition'; readonly expression: number }
  | { readonly kind: 'WrittenCallTargetReference'; readonly text: number }
  | { readonly kind: 'CallSite'; readonly reference: Slot<'WrittenCallTargetReference'> }
  | {
      readonly kind: 'Loop';
      readonly loopKind: Extract<Occurrence, { kind: 'Loop' }>['loopKind'];
      readonly guard: Slot<'GuardCondition'> | undefined;
    }
  | { readonly kind: 'Decision'; readonly guard: Slot<'GuardCondition'> | undefined }
  | {
      readonly kind: 'BranchRegion';
      readonly branch: Extract<Occurrence, { kind: 'BranchRegion' }>['branchKind'];
      readonly label: number | undefined;
    }
  | { readonly kind: 'CollectionIteration'; readonly iteration: number }
  | { readonly kind: 'Evaluation'; readonly text: number | undefined }
  | {
      readonly kind:
        | 'Sequence'
        | 'Assignment'
        | 'MultiWaySelection'
        | 'Return'
        | 'Throw'
        | 'Break'
        | 'Continue'
        | 'Await'
        | 'ExceptionBoundary'
        | 'CatchClause';
    };
type Step =
  | { readonly source: number; readonly data: Control }
  | {
      readonly source: number;
      readonly anchor: number;
      readonly position: Position;
      readonly data: Lexical;
    };
export type BodyCoverage = 'complete' | 'partial' | 'unavailable';
/** Only a column range is stable. Path, origin, content digest and evidence ID come from the current input. */
export interface BodyRange {
  readonly startByte: number;
  readonly endByteExclusive: number;
  readonly startLine: number;
  readonly endLine: number;
  readonly startColumn: number;
  readonly endColumn: number;
}

interface SpanStep extends BodyRange {
  readonly before: number;
}

export interface BodyFragment {
  readonly steps: readonly Step[];
  /** Preserve source emission order even if a guard is emitted before its enclosing decision. */
  readonly spans: readonly SpanStep[];
  readonly observations: readonly number[];
  readonly coverage: BodyCoverage;
}

/** Records only local construction inputs. Calls are rebound against the new compiler and SQL results. */
export class BodyCapture {
  readonly #steps: Step[] = [];
  readonly #slots = new Map<RecordId, Slot<RecordKind>>();
  readonly #spans: SpanStep[] = [];
  readonly #spanNodes: ts.Node[] = [];
  readonly #sources = new Map<RecordId<'SourceSpan'>, number>();
  readonly #anchors = new Map<IdentityKey, number>();
  readonly #syntax: BodySyntax;
  readonly #symbols: BodySymbols;
  #valid = true;
  public constructor(syntax: BodySyntax, checker: FlowChecker) {
    this.#syntax = syntax;
    this.#symbols = new BodySymbols(checker, syntax);
  }
  public get checker(): FlowChecker {
    return this.#symbols;
  }
  public source(id: RecordId<'SourceSpan'>, node: ts.Node, knowledge: StructuralKnowledge): void {
    if (!this.#valid || this.#sources.has(id)) return;
    const span = knowledge.find(id);
    if (
      span?.kind !== 'SourceSpan' ||
      span.startColumn === undefined ||
      span.endColumn === undefined
    ) {
      this.#valid = false;
      return;
    }
    const { startByte, endByteExclusive, startLine, endLine, startColumn, endColumn } = span;
    this.#spanNodes.push(node);
    this.#sources.set(id, this.#spans.length);
    this.#spans.push({
      before: this.#steps.length,
      startByte,
      endByteExclusive,
      startLine,
      endLine,
      startColumn,
      endColumn,
    });
  }
  public anchor(identity: IdentityKey, node: ts.Node): void {
    const index = this.#syntax.index(node);
    if (index === undefined) this.#valid = false;
    else this.#anchors.set(identity, index);
  }
  #slot<K extends RecordKind>(id: RecordId<K>): Slot<K> {
    const slot = this.#slots.get(id);
    if (!slot) {
      // A reference beyond this body requires a fresh build, even if it is valid in the full draft.
      this.#valid = false;
      return { index: -1, kind: undefined };
    }
    // The map is populated only from the typed producer record with this exact branded ID.
    return slot as Slot<K>;
  }
  #text(node: ts.Node | undefined, value: string): number {
    const index = node === undefined ? undefined : this.#syntax.index(node);
    if (index === undefined || this.#syntax.text(index) !== value) {
      this.#valid = false;
      return -1;
    }
    return index;
  }
  public record(record: LocalRecord): void {
    if (!this.#valid) return;
    const [span] = record.evidenceIds;
    const source = span === undefined ? undefined : this.#sources.get(span);
    if (
      source === undefined ||
      record.evidenceIds.length !== 1 ||
      record.kind === 'FinallyClause'
    ) {
      this.#valid = false;
      return;
    }
    this.#slots.set(record.id, { kind: record.kind, index: this.#steps.length });
    const guard = 'guardId' in record && record.guardId ? this.#slot(record.guardId) : undefined;
    if (record.kind === 'ControlPoint') {
      if (record.pointKind === 'resume') {
        this.#valid = false;
        return;
      }
      this.#steps.push({
        source,
        data: { kind: record.kind, region: this.#slot(record.regionId), point: record.pointKind },
      });
      return;
    }
    if (record.kind === 'ControlFlowTransition') {
      if (record.cleanup) {
        this.#valid = false;
        return;
      }
      this.#steps.push({
        source,
        data: {
          kind: record.kind,
          from: this.#slot(record.sourceId),
          to: this.#slot(record.targetId),
          transition: record.transitionKind,
          guard,
          label:
            record.caseExpression === undefined
              ? undefined
              : this.#text(this.#spanNodes[source], record.caseExpression),
        },
      });
      return;
    }
    const anchor = this.#anchors.get(record.identity);
    if (anchor === undefined) {
      this.#valid = false;
      return;
    }
    const position =
      'placement' in record && record.placement?.kind === 'child'
        ? {
            parent: this.#slot(record.placement.parentId),
            order: record.placement.sourceOrder,
            role: record.placement.exceptionRole,
          }
        : undefined;
    let data: Lexical;
    const kind = record.kind;
    const node = this.#syntax.node(anchor);
    switch (kind) {
      case 'GuardCondition':
        if (record.guardExpression === undefined || record.checkedInputIds.length) {
          this.#valid = false;
          return;
        }
        data = { kind, expression: this.#text(node, record.guardExpression) };
        break;
      case 'WrittenCallTargetReference':
        data = { kind, text: this.#text(node, record.writtenReferenceText) };
        break;
      case 'CallSite':
        data = { kind, reference: this.#slot(record.targetReferenceId) };
        break;
      case 'Loop':
        data = { kind, loopKind: record.loopKind, guard };
        break;
      case 'Decision':
        data = { kind, guard };
        break;
      case 'BranchRegion':
        data = {
          kind,
          branch: record.branchKind,
          label:
            record.caseExpression === undefined
              ? undefined
              : this.#text(
                  ts.isCaseClause(node) ? node.expression : undefined,
                  record.caseExpression,
                ),
        };
        break;
      case 'Evaluation':
        data = {
          kind,
          text:
            record.writtenExpression === undefined
              ? undefined
              : this.#text(node, record.writtenExpression),
        };
        break;
      case 'CollectionIteration':
        data = {
          kind,
          iteration: this.#text(
            ts.isForOfStatement(node) ? node.expression : undefined,
            record.iterationSource,
          ),
        };
        break;
      case 'Assignment':
      case 'Await':
      case 'Break':
      case 'CatchClause':
      case 'Continue':
      case 'ExceptionBoundary':
      case 'MultiWaySelection':
      case 'Return':
      case 'Sequence':
      case 'Throw':
        data = { kind };
    }
    this.#steps.push({ source, anchor, position, data });
  }
  public finish(coverage: BodyCoverage): BodyFragment | undefined {
    return this.#valid && this.#symbols.valid
      ? {
          spans: this.#spans,
          steps: this.#steps,
          observations: this.#symbols.observations,
          coverage,
        }
      : undefined;
  }
}

/** One identity policy for new analyses and replayed occurrences. */
export class BodyIdentity {
  private constructor() {}
  public static occurrence(
    owner: RecordId<'Callable'>,
    node: ts.Node,
    kind: RecordKind,
  ): IdentityKey {
    return {
      policy: 'source-occurrence',
      key: CanonicalIdentity.tuple([owner, node.getStart(), node.getEnd(), kind]),
    };
  }
  public static point(
    region: Record_ControlPoint['regionId'],
    kind: Record_ControlPoint['pointKind'],
    discriminator?: string,
  ): IdentityKey {
    return {
      policy: 'synthetic-control',
      key: CanonicalIdentity.tuple(
        discriminator === undefined ? [region, kind] : [region, kind, discriminator],
      ),
    };
  }
  public static transfer(
    owner: RecordId<'Callable'>,
    from: Record_ControlFlowTransition['sourceId'],
    to: Record_ControlFlowTransition['targetId'],
    kind: Record_ControlFlowTransition['transitionKind'],
    token?: string,
  ): IdentityKey {
    return {
      policy: 'synthetic-control',
      key: CanonicalIdentity.tuple(
        token === undefined ? [owner, from, to, kind] : [owner, from, to, kind, token],
      ),
    };
  }
}

interface BodyTarget {
  readonly origin: SourceOrigin;
  readonly owner: RecordId<'Callable'>;
  readonly knowledge: StructuralKnowledge;
  readonly source: (range: BodyRange) => RecordId<'SourceSpan'>;
  readonly call: (
    node: ts.CallExpression | ts.NewExpression,
    action: Record_CallSite,
    written: RecordId<'SourceSpan'>,
  ) => void;
}

/** Binds local graph slots to this revision. No ID or compiler object survives in a fragment. */
export class BodyReplay {
  readonly #ids: RecordId[] = [];
  readonly #target: BodyTarget;
  readonly #syntax: BodySyntax;
  public constructor(target: BodyTarget, syntax: BodySyntax) {
    this.#target = target;
    this.#syntax = syntax;
  }
  public static matches(fragment: BodyFragment, checker: FlowChecker, syntax: BodySyntax): boolean {
    return new BodySymbols(checker, syntax).matches(fragment.observations);
  }
  public apply(fragment: BodyFragment): RecordId<'SourceSpan'> {
    const spans: RecordId<'SourceSpan'>[] = [];
    for (const [ordinal, step] of fragment.steps.entries()) {
      let next = fragment.spans[spans.length];
      while (next?.before === ordinal) {
        spans.push(this.#target.source(next));
        next = fragment.spans[spans.length];
      }
      const source = spans[step.source];
      if (!source) throw Error('Missing local evidence');
      if ('anchor' in step)
        this.#occurrence(step.data, step.position, this.#syntax.node(step.anchor), source);
      else this.#control(step.data, source);
    }
    const [root] = spans;
    if (!root || spans.length !== fragment.spans.length) throw Error('Incomplete body evidence');
    return root;
  }
  #ref<K extends RecordKind>(slot: Slot<K>): RecordId<K> {
    const id = this.#ids[slot.index];
    if (!id) throw Error('Missing local body slot');
    // The slot and its source kind are assigned together before a reference can be emitted.
    return id as RecordId<K>;
  }
  #allocate<K extends RecordKind>(_kind: K, identity: IdentityKey): RecordId<K> {
    const id = CanonicalIdentity.recordId<K>(this.#target.origin, identity);
    this.#ids.push(id);
    return id;
  }
  #control(data: Control, span: RecordId<'SourceSpan'>): void {
    const { knowledge, owner: ownerId } = this.#target;
    if (data.kind === 'ControlPoint') {
      const regionId = this.#ref(data.region);
      const identity = BodyIdentity.point(
        regionId,
        data.point,
        data.point === 'test' ? span : undefined,
      );
      knowledge.establish({
        id: this.#allocate(data.kind, identity),
        kind: data.kind,
        identity,
        evidenceIds: [span],
        regionId,
        ownerId,
        pointKind: data.point,
      });
      return;
    }
    const sourceId = this.#ref(data.from);
    const targetId = this.#ref(data.to);
    const identity = BodyIdentity.transfer(ownerId, sourceId, targetId, data.transition);
    knowledge.establish({
      kind: data.kind,
      id: this.#allocate(data.kind, identity),
      identity,
      evidenceIds: [span],
      ownerId,
      sourceId,
      targetId,
      transitionKind: data.transition,
      ...(data.guard ? { guardId: this.#ref(data.guard) } : {}),
      ...(data.label === undefined ? {} : { caseExpression: this.#syntax.text(data.label) }),
    });
  }
  #occurrence(
    data: Lexical,
    position: Position,
    node: ts.Node,
    span: RecordId<'SourceSpan'>,
  ): void {
    const { knowledge, owner: ownerId } = this.#target;
    const identity = BodyIdentity.occurrence(ownerId, node, data.kind);
    const placement: Placement =
      position === undefined
        ? { kind: 'root' }
        : {
            kind: 'child',
            parentId: this.#ref(position.parent),
            sourceOrder: position.order,
            ...(position.role ? { exceptionRole: position.role } : {}),
          };
    const member = <K extends RecordKind>(kind: K) => ({
      kind,
      id: this.#allocate(kind, identity),
      identity,
      ownerId,
      placement,
      evidenceIds: [span],
    });
    switch (data.kind) {
      case 'GuardCondition':
        knowledge.establish({
          kind: data.kind,
          id: this.#allocate(data.kind, identity),
          identity,
          evidenceIds: [span],
          guardExpression: this.#syntax.text(data.expression),
          checkedInputIds: [],
        });
        return;
      case 'WrittenCallTargetReference':
        knowledge.establish({
          kind: data.kind,
          id: this.#allocate(data.kind, identity),
          identity,
          writtenReferenceText: this.#syntax.text(data.text),
          evidenceIds: [span],
        });
        return;
      case 'CallSite': {
        const targetReferenceId = this.#ref(data.reference);
        const written = knowledge.find(targetReferenceId)?.evidenceIds[0];
        if (!written) throw Error('Missing written call evidence');
        if (!ts.isNewExpression(node) && !ts.isCallExpression(node))
          throw Error('Expected call location in unchanged body');
        this.#target.call(
          node,
          {
            ...member(data.kind),
            targetReferenceId,
            callerId: ownerId,
            applicableBindingIds: [],
          },
          written,
        );
        return;
      }
      case 'Loop':
        knowledge.establish({
          ...member(data.kind),
          loopKind: data.loopKind,
          ...(data.guard ? { guardId: this.#ref(data.guard) } : {}),
        });
        return;
      case 'Decision':
        knowledge.establish({
          ...member(data.kind),
          ...(data.guard ? { guardId: this.#ref(data.guard) } : {}),
        });
        return;
      case 'BranchRegion':
        knowledge.establish({
          ...member(data.kind),
          branchKind: data.branch,
          ...(data.label === undefined ? {} : { caseExpression: this.#syntax.text(data.label) }),
        });
        return;
      case 'Evaluation':
        knowledge.establish({
          ...member(data.kind),
          ...(data.text === undefined ? {} : { writtenExpression: this.#syntax.text(data.text) }),
        });
        return;
      case 'CollectionIteration':
        knowledge.establish({
          ...member(data.kind),
          loopKind: 'collection',
          iterationSource: this.#syntax.text(data.iteration),
        });
        return;
      case 'Sequence':
        knowledge.establish(member(data.kind));
        return;
      case 'Assignment':
        knowledge.establish(member(data.kind));
        return;
      case 'MultiWaySelection':
        knowledge.establish(member(data.kind));
        return;
      case 'Return':
        knowledge.establish(member(data.kind));
        return;
      case 'Throw':
        knowledge.establish(member(data.kind));
        return;
      case 'Continue':
        knowledge.establish(member(data.kind));
        return;
      case 'Break':
        knowledge.establish(member(data.kind));
        return;
      case 'Await':
        knowledge.establish(member(data.kind));
        return;
      case 'ExceptionBoundary':
        knowledge.establish(member(data.kind));
        return;
      case 'CatchClause':
        knowledge.establish(member(data.kind));
        return;
    }
  }
}
