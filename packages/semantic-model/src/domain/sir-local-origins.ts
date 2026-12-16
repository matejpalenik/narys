import type { Association, RecordId, Record_SourceSpan, SirRecord } from '@narys/semantic-model';
import { CanonicalIdentity } from './canonical-identity';
import type { AcquiredSirSource } from './sir-snapshot';
import { EvidenceRevisions, EvidenceVerificationError, PinnedEvidence } from './source-evidence';

/** Exact byte ranges in one acquired file. */
export type LocalRange = Pick<Record_SourceSpan, 'startByte' | 'endByteExclusive'>;

/** A compiler-resolved direct write, before reachability is checked. */
export interface LocalWriteRange extends LocalRange {
  readonly kind: 'increment' | 'decrement' | 'assignment' | 'compound';
}

export interface LocalWrite {
  readonly kind: LocalWriteRange['kind'];
  readonly recordId: RecordId<'Assignment'>;
  readonly evidenceId: RecordId<'SourceSpan'>;
  readonly line: number;
}

export interface LocalMutation {
  readonly declarationId: RecordId;
  readonly parameter: boolean;
  readonly reads: readonly RecordId<'ControlPoint'>[];
  readonly readExpression?: string;
  readonly writes: readonly LocalWrite[];
}

/** Source-language predicates. The successful polarity is applied only on a witnessed path. */
export type LocalPredicate =
  | { readonly kind: 'positive-count' | 'boolean' | 'present' | 'empty' | 'null' | 'blank' }
  | { readonly kind: 'trim' }
  | { readonly kind: 'equals'; readonly value: string }
  | { readonly kind: 'type'; readonly type: string }
  | { readonly kind: 'property'; readonly key: string }
  | { readonly kind: 'method'; readonly method: string }
  | { readonly kind: 'at-least'; readonly limit: string };

export type LocalTest = LocalRange & {
  readonly test: LocalPredicate;
  readonly negated: boolean;
};

export interface BoundTest {
  readonly pointId: RecordId<'ControlPoint'>;
  readonly evidenceId: RecordId<'SourceSpan'>;
  readonly expression: string;
  readonly test: LocalPredicate;
  readonly negated: boolean;
}

/** A compiler-resolved declaration, ordered from the selected use outwards. */
export interface LocalDeclaration extends LocalRange {
  readonly name: string;
  readonly kind: 'parameter' | 'initializer' | 'iteration' | 'declaration';
  readonly expression?: LocalRange;
  readonly writes?: readonly LocalWriteRange[];
}

/** Language-specific lexical resolution. Offsets alone never authorize a source read. */
export interface LocalBindingAnalysis {
  resolve(
    file: string,
    text: string,
    owner: LocalRange,
    target: LocalRange,
    condition?: LocalRange,
  ): readonly {
    readonly name: string;
    readonly field: boolean;
    readonly uses: readonly LocalRange[];
    readonly declarations: readonly LocalDeclaration[];
    readonly tests?: readonly LocalTest[];
  }[];
}

/** One source-backed step. Inputs are inspected through their owning callable. */
export interface LocalOriginStep extends Pick<LocalDeclaration, 'name' | 'kind'> {
  /** UTF-8 offsets relative to the verified excerpt. The caller must acquire that excerpt separately. */
  readonly expression?: LocalRange;
  readonly recordId: RecordId;
  readonly evidenceId: RecordId<'SourceSpan'>;
  readonly sourceId: RecordId;
  readonly sourceEvidenceId: RecordId<'SourceSpan'>;
  readonly line: number;
}

/** A local binding trace, not a reaching definition or an observed field value. */
export interface LocalValueOrigin {
  readonly name: string;
  readonly field: boolean;
  readonly uses: readonly LocalRange[];
  readonly steps: readonly LocalOriginStep[];
  readonly mutation?: LocalMutation;
  readonly tests?: readonly BoundTest[];
  readonly partial?: true;
}

type Choice = Extract<SirRecord, { kind: 'Decision' | 'MultiWaySelection' }>;
type LocalScope = {
  readonly revisionId: RecordId<'SourceRevision'>;
  readonly owner: Extract<SirRecord, { kind: 'Callable' }>;
  readonly target: Choice;
  readonly records: ReadonlyMap<string, SirRecord>;
  readonly associations: readonly Association[];
  readonly supported: (row: SirRecord) => boolean;
  readonly charge?: (bytes: number) => void;
};

/** Derives local witnesses from the selected SIR body and the exact acquired file. */
export class SirLocalOrigins {
  readonly #source: AcquiredSirSource;
  readonly #analysis: LocalBindingAnalysis;

  public constructor(source: AcquiredSirSource, analysis: LocalBindingAnalysis) {
    this.#source = source;
    this.#analysis = analysis;
  }

  /** Stops at the first missing, ambiguous or ineligible endpoint of each reference. */
  public derive(scope: LocalScope): readonly LocalValueOrigin[] {
    const { primary, source } = this.#source;
    const { owner, target, records, revisionId } = scope;
    if (
      target.ownerId !== owner.id ||
      CanonicalIdentity.recordId(primary, CanonicalIdentity.revisionKey(primary)) !== revisionId
    )
      return [];
    const span = (row: SirRecord) => {
      const s = records.get(row.evidenceIds[0] ?? '');
      return row.evidenceIds.length === 1 &&
        scope.supported(row) &&
        s?.kind === 'SourceSpan' &&
        s.revisionId === revisionId &&
        s.id === CanonicalIdentity.recordId(primary, CanonicalIdentity.spanKey(primary, s))
        ? s
        : undefined;
    };
    const body = span(owner);
    const choice = span(target);
    if (
      !body ||
      !choice ||
      choice.path !== body.path ||
      choice.fileSha256 !== body.fileSha256 ||
      choice.startByte < body.startByte ||
      choice.endByteExclusive > body.endByteExclusive
    )
      return [];
    const guard =
      target.kind === 'Decision' && target.guardId ? records.get(target.guardId) : undefined;
    const condition = guard?.kind === 'GuardCondition' ? span(guard) : undefined;
    const inside = (a: LocalRange, b: LocalRange) =>
      a.startByte >= b.startByte &&
      a.endByteExclusive <= b.endByteExclusive &&
      a.startByte < a.endByteExclusive;
    if (
      target.kind === 'Decision' &&
      (!condition || condition.path !== body.path || !inside(condition, choice))
    )
      return [];
    PinnedEvidence.assertPath(body.path);
    const bytes = source.read(primary, body.path);
    if (!bytes || bytes.byteLength > 2_000_000) return [];
    scope.charge?.(bytes.byteLength);
    const evidence = new PinnedEvidence(EvidenceRevisions.create(primary, []), {
      read: () => bytes,
    });
    try {
      evidence.verify(primary, body);
      evidence.verify(primary, choice);
      if (
        condition &&
        guard?.kind === 'GuardCondition' &&
        evidence.verify(primary, condition) !== guard.guardExpression
      )
        return [];
      const decode = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
      const slice = (r: LocalRange) =>
        decode.decode(bytes.subarray(r.startByte, r.endByteExclusive));
      const references = this.#analysis.resolve(
        body.path,
        decode.decode(bytes),
        body,
        choice,
        condition,
      );
      const inputs = new Set(
        scope.associations.flatMap((link) =>
          link.kind === 'CallableHasInput' &&
          link.sourceId === owner.id &&
          link.id === CanonicalIdentity.associationId(link.kind, link.sourceId, link.targetId)
            ? [link.targetId]
            : [],
        ),
      );
      const bySpan = new Map<string, SirRecord | null>();
      for (const row of records.values()) {
        if (
          row.kind === 'OperationInput'
            ? !inputs.has(row.id)
            : (row.kind !== 'Assignment' && row.kind !== 'CollectionIteration') ||
              row.ownerId !== owner.id
        )
          continue;
        const at = span(row);
        if (
          !at ||
          at.path !== body.path ||
          at.fileSha256 !== body.fileSha256 ||
          at.startByte < body.startByte ||
          at.endByteExclusive > body.endByteExclusive
        )
          continue;
        bySpan.set(at.id, bySpan.has(at.id) ? null : row);
      }
      const atRange = (range: LocalRange) =>
        bySpan.get(
          CanonicalIdentity.recordId(
            primary,
            CanonicalIdentity.spanKey(primary, {
              ...range,
              path: body.path,
              granularity: 'column',
            }),
          ),
        );
      // Resolve the test by its canonical byte span. Identical text can occur
      // more than once, even in one short-circuit expression.
      const points = [...records.values()].flatMap((point) => {
        if (
          point.kind !== 'ControlPoint' ||
          point.regionId !== target.id ||
          point.ownerId !== owner.id ||
          point.pointKind !== (target.kind === 'Decision' ? 'test' : 'dispatch')
        )
          return [];
        const at = span(point);
        if (
          !at ||
          at.path !== choice.path ||
          at.fileSha256 !== body.fileSha256 ||
          !inside(at, condition ?? choice)
        )
          return [];
        return [{ id: point.id, at }];
      });
      function mutation(
        uses: readonly LocalRange[],
        sites: readonly LocalWriteRange[],
        declaration: LocalOriginStep,
      ): LocalMutation | undefined {
        const writes: LocalWrite[] = [];
        for (const site of sites) {
          const row = atRange(site);
          if (row?.kind !== 'Assignment' || row.id === declaration.recordId || !row.placement)
            return;
          const at = span(row);
          if (!at) return;
          evidence.verify(primary, at);
          writes.push({ kind: site.kind, recordId: row.id, evidenceId: at.id, line: at.startLine });
        }
        const reads = new Set<RecordId<'ControlPoint'>>();
        for (const use of uses) {
          const matches = points.filter(({ at }) => inside(use, at));
          if (matches.length !== 1 || !matches[0]) return;
          evidence.verify(primary, matches[0].at);
          reads.add(matches[0].id);
        }
        const read = reads.size === 1 ? points.find((p) => reads.has(p.id)) : undefined;
        return {
          declarationId: declaration.recordId,
          parameter: declaration.kind === 'parameter',
          writes,
          reads: [...reads],
          ...(read && { readExpression: slice(read.at) }),
        };
      }
      return references.flatMap(({ name, field, uses, declarations, tests }) => {
        if (!uses.length || !uses.every((r) => inside(r, condition ?? choice) && slice(r) === name))
          return [];
        const steps: LocalOriginStep[] = [];
        for (const decl of declarations) {
          const row = atRange(decl);
          if (!row) break;
          const { kind, expression } = decl;
          const at = span(row);
          if (!at || (expression && !inside(expression, at))) break;
          if (
            kind === 'parameter'
              ? row.kind !== 'OperationInput' || row.inputName !== decl.name
              : kind === 'iteration'
                ? row.kind !== 'CollectionIteration' ||
                  !expression ||
                  row.iterationSource !== slice(expression)
                : row.kind !== 'Assignment'
          )
            break;
          evidence.verify(primary, at);
          const input = kind === 'parameter';
          steps.push({
            kind,
            name: decl.name,
            ...(expression && {
              expression: {
                startByte: expression.startByte - at.startByte,
                endByteExclusive: expression.endByteExclusive - at.startByte,
              },
            }),
            recordId: row.id,
            evidenceId: at.id,
            sourceId: input ? owner.id : row.id,
            sourceEvidenceId: input ? body.id : at.id,
            line: at.startLine,
          });
        }
        const sites = declarations[0]?.writes;
        const bound = sites && steps[0] ? mutation(uses, sites, steps[0]) : undefined;
        const verified: BoundTest[] = [];
        if (condition && steps.length && steps.length === declarations.length) {
          for (const test of tests ?? []) {
            if (!uses.some((use) => inside(use, test))) continue;
            const matches = points.filter(
              ({ at }) =>
                at.startByte === test.startByte && at.endByteExclusive === test.endByteExclusive,
            );
            const [point] = matches;
            if (matches.length !== 1 || !point) continue;
            verified.push({
              pointId: point.id,
              evidenceId: point.at.id,
              expression: evidence.verify(primary, point.at),
              test: test.test,
              negated: test.negated,
            });
          }
        }
        return [
          {
            name,
            field,
            ...(bound && { mutation: bound }),
            ...(verified.length && { tests: verified }),
            uses,
            steps: steps.reverse(),
            ...(steps.length < declarations.length && { partial: true as const }),
          },
        ];
      });
    } catch (error) {
      if (error instanceof EvidenceVerificationError) return [];
      throw error;
    }
  }
}
