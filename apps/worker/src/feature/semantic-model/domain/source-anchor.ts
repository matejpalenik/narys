import type { RecordKind } from '@narys/semantic-model';
import {
  EvidenceIssue,
  EvidenceVerificationError,
  PinnedEvidence,
} from '@narys/semantic-model/domain/source-evidence';

/** Computational kinds an agent can name using source coordinates. */
export const SOURCE_REFERENT_KINDS = Object.freeze({
  module: ['SourceModule'],
  'type-declaration': ['TypeDeclaration'],
  class: ['ClassDeclaration'],
  interface: ['InterfaceDeclaration'],
  callable: ['Callable'],
  input: ['OperationInput'],
  region: [
    'Sequence',
    'Loop',
    'CollectionIteration',
    'Decision',
    'MultiWaySelection',
    'BranchRegion',
    'ExceptionBoundary',
    'CatchClause',
    'FinallyClause',
  ],
  iteration: ['Loop', 'CollectionIteration'],
  decision: ['Decision', 'MultiWaySelection'],
  guard: ['GuardCondition'],
  invocation: ['CallSite'],
  assignment: ['Assignment'],
  evaluation: ['Evaluation'],
  return: ['Return'],
  throw: ['Throw'],
  await: ['Await'],
  break: ['Break'],
  continue: ['Continue'],
  'written-reference': [
    'WrittenCallableReference',
    'WrittenCallTargetReference',
    'WrittenModuleReference',
  ],
  'target-binding': ['TargetBinding', 'ModuleReferenceResolution'],
  'control-transfer': ['ControlFlowTransition'],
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
