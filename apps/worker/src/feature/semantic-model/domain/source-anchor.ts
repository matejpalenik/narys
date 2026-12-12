import type { RecordKind } from '@narys/semantic-model';
import {
  EvidenceIssue,
  EvidenceVerificationError,
  PinnedEvidence,
} from '@narys/semantic-model/domain/source-evidence';
import { RecordKinds } from '@narys/semantic-model/vocabulary';

/** Computational kinds an agent can name using source coordinates. */
export const SOURCE_REFERENT_KINDS = Object.freeze({
  module: [RecordKinds.SourceModule],
  'type-declaration': [RecordKinds.TypeDeclaration],
  class: [RecordKinds.ClassDeclaration],
  interface: [RecordKinds.InterfaceDeclaration],
  callable: [RecordKinds.Callable],
  input: [RecordKinds.OperationInput],
  region: [
    RecordKinds.Sequence,
    RecordKinds.Loop,
    RecordKinds.CollectionIteration,
    RecordKinds.Decision,
    RecordKinds.MultiWaySelection,
    RecordKinds.BranchRegion,
    RecordKinds.ExceptionBoundary,
    RecordKinds.CatchClause,
    RecordKinds.FinallyClause,
  ],
  iteration: [RecordKinds.Loop, RecordKinds.CollectionIteration],
  decision: [RecordKinds.Decision, RecordKinds.MultiWaySelection],
  guard: [RecordKinds.GuardCondition],
  invocation: [RecordKinds.CallSite],
  assignment: [RecordKinds.Assignment],
  evaluation: [RecordKinds.Evaluation],
  return: [RecordKinds.Return],
  throw: [RecordKinds.Throw],
  await: [RecordKinds.Await],
  break: [RecordKinds.Break],
  continue: [RecordKinds.Continue],
  'written-reference': [
    RecordKinds.WrittenCallableReference,
    RecordKinds.WrittenCallTargetReference,
    RecordKinds.WrittenModuleReference,
  ],
  'target-binding': [RecordKinds.TargetBinding, RecordKinds.ModuleReferenceResolution],
  'control-transfer': [RecordKinds.ControlFlowTransition],
} as const satisfies Readonly<Record<string, readonly RecordKind[]>>);

/** A named class of computational source referent. */
export type SourceReferentKind = keyof typeof SOURCE_REFERENT_KINDS;

/** An inclusive line range or an exact span in one-based Unicode scalar coordinates. */
export type SourceRange =
  | { readonly kind: 'lines'; readonly startLine: number; readonly endLine: number }
  | {
      readonly kind: 'columns';
      readonly startLine: number;
      readonly startColumn: number;
      readonly endLine: number;
      readonly endColumn: number;
    };

/** Coordinates supplied by the semantic producer without a trusted source origin. */
export interface SourceLocation {
  readonly path: string;
  readonly range: SourceRange;
  readonly excerpt?: string | undefined;
}

/** A source location with the computational class and disambiguation context. */
export interface SourceReferent extends SourceLocation {
  readonly kind: SourceReferentKind;
  readonly qualifiedSymbol?: string | undefined;
  readonly enclosing?:
    { readonly range: SourceRange; readonly qualifiedSymbol?: string | undefined } | undefined;
  readonly projectPath?: string | undefined;
}

/** Valid coordinates which still need to be verified against a pinned file. */
export class SourceAnchor {
  private constructor(
    readonly path: string,
    readonly range: SourceRange,
    readonly excerpt: string | undefined,
  ) {
    Object.freeze(this);
  }

  public static at({ path, range, excerpt }: SourceLocation): SourceAnchor {
    PinnedEvidence.assertPath(path);
    if (
      !SourceAnchor.#positive(range.startLine) ||
      !SourceAnchor.#positive(range.endLine) ||
      range.startLine > range.endLine ||
      (range.kind === 'columns' &&
        (!SourceAnchor.#positive(range.startColumn) ||
          !SourceAnchor.#positive(range.endColumn) ||
          (range.startLine === range.endLine && range.startColumn > range.endColumn)))
    ) {
      throw new EvidenceVerificationError(EvidenceIssue.InvalidRange);
    }
    return new SourceAnchor(path, Object.freeze({ ...range }), excerpt);
  }

  static #positive(value: number): boolean {
    return Number.isSafeInteger(value) && value > 0;
  }
}
