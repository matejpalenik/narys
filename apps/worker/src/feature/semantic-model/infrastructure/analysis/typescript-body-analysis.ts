import ts from 'typescript';
import type {
  IdentityKey,
  Placement,
  RecordId,
  RecordKind,
  Record_ControlFlowTransition,
  Record_CallSite,
} from '@narys/semantic-model';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';
import type { StatementInvocations } from './typescript-sqlite';
import type { StructuralKnowledge } from '../../domain/structural-knowledge';
import { type ExceptionRegion, TypeScriptControlFlow } from './typescript-control-flow';
import {
  TypeScriptFlowExpressions,
  type ChainStep,
  type FlowExpression,
} from './typescript-flow-expressions';
import {
  BodyIdentity,
  BodyReplay,
  type BodyRange,
  type BodyCoverage,
  type BodyCapture,
  type LocalRecord,
  type BodyFragment,
} from './typescript-body-fragment';
import { BodySyntax, type FlowChecker } from './typescript-body-dependencies';
import { TypeScriptNumericLocals } from './typescript-numeric-locals';

type ChildPlacement = Extract<Placement, { kind: 'child' }>;
type Parent = ChildPlacement['parentId'];
type FlowEndpoint = Record_ControlFlowTransition['sourceId'];

/** A concrete callee whose evidence is limited to one application configuration. */
export interface ImplementationTarget {
  readonly callableId: RecordId<typeof RecordKinds.Callable>;
  readonly contextId: string;
  readonly evidenceIds: readonly RecordId<typeof RecordKinds.SourceSpan>[];
}

/** Indexes contextual targets by the pinned interval of their call across compiler programs. */
export type ImplementationTargets = ReadonlyMap<
  RecordId<typeof RecordKinds.SourceSpan>,
  ReadonlyMap<string, ImplementationTarget>
>;

/** A declared target may still leave the purpose of that dispatch unresolved. */
export interface DeclaredCallTarget {
  readonly callableId: RecordId<typeof RecordKinds.Callable>;
  readonly receiverEvidence?: readonly RecordId<typeof RecordKinds.SourceSpan>[];
}
interface SqlDispatch {
  readonly invocations: StatementInvocations;
  readonly accessors: ReadonlySet<RecordId<'Callable'>>;
}

/** Extracts lexical executable knowledge and establishes flow only for checked statement forms. */
export class TypeScriptBodyAnalysis {
  readonly #order: Map<string, number> = new Map<string, number>();
  readonly #terminals: Map<
    ts.Statement,
    RecordId<
      | typeof RecordKinds.CallSite
      | typeof RecordKinds.Assignment
      | typeof RecordKinds.Evaluation
      | typeof RecordKinds.Return
      | typeof RecordKinds.Throw
      | typeof RecordKinds.Break
      | typeof RecordKinds.Continue
      | typeof RecordKinds.Await
      | typeof RecordKinds.ControlPoint
    >
  > = new Map<ts.Statement, FlowEndpoint>();
  readonly #occurrences: Map<
    ts.Node,
    RecordId<
      | typeof RecordKinds.CallSite
      | typeof RecordKinds.Assignment
      | typeof RecordKinds.Evaluation
      | typeof RecordKinds.Return
      | typeof RecordKinds.Throw
      | typeof RecordKinds.Break
      | typeof RecordKinds.Continue
      | typeof RecordKinds.Await
      | typeof RecordKinds.ControlPoint
    >
  > = new Map<ts.Node, FlowEndpoint>();
  readonly #iterations: Map<ts.ForOfStatement, RecordId<typeof RecordKinds.CollectionIteration>> =
    new Map<ts.ForOfStatement, RecordId<typeof RecordKinds.CollectionIteration>>();
  readonly #alternatives: Map<ts.ConditionalExpression, RecordId<typeof RecordKinds.Decision>> =
    new Map<ts.ConditionalExpression, RecordId<typeof RecordKinds.Decision>>();
  readonly #optional = new Map<
    ChainStep,
    {
      id: RecordId<typeof RecordKinds.Decision>;
      guard: RecordId<typeof RecordKinds.GuardCondition>;
    }
  >();
  readonly #tests = new Map<
    ts.Statement,
    {
      id: RecordId<typeof RecordKinds.Decision | typeof RecordKinds.Loop>;
      guard: RecordId<typeof RecordKinds.GuardCondition>;
      whenTrue?: RecordId<typeof RecordKinds.BranchRegion>;
      whenFalse?: RecordId<typeof RecordKinds.BranchRegion>;
    }
  >();

  readonly #switches: Map<
    ts.SwitchStatement,
    {
      id: RecordId<typeof RecordKinds.MultiWaySelection>;
      branches: readonly RecordId<typeof RecordKinds.BranchRegion>[];
    }
  > = new Map<
    ts.SwitchStatement,
    {
      id: RecordId<typeof RecordKinds.MultiWaySelection>;
      branches: readonly RecordId<typeof RecordKinds.BranchRegion>[];
    }
  >();
  readonly #exceptions: Map<ts.TryStatement, ExceptionRegion> = new Map<
    ts.TryStatement,
    ExceptionRegion
  >();
  readonly #origin: SourceOrigin;
  readonly #knowledge: StructuralKnowledge;
  readonly #ownerId: RecordId<typeof RecordKinds.Callable>;
  readonly #source: (node: ts.Node) => RecordId<typeof RecordKinds.SourceSpan>;
  readonly #declaredTarget: (
    expression: ts.CallExpression | ts.NewExpression,
  ) => DeclaredCallTarget | undefined;
  readonly #implementations: ImplementationTargets;
  readonly #sql: SqlDispatch | undefined;
  readonly #checker: FlowChecker;
  readonly #capture: BodyCapture | undefined;

  public constructor(
    origin: SourceOrigin,
    knowledge: StructuralKnowledge,
    ownerId: RecordId<typeof RecordKinds.Callable>,
    source: (node: ts.Node) => RecordId<typeof RecordKinds.SourceSpan>,
    declaredTarget: (
      expression: ts.CallExpression | ts.NewExpression,
    ) => DeclaredCallTarget | undefined,
    implementations: ImplementationTargets,
    checker: ts.TypeChecker,
    sql?: SqlDispatch,
    capture?: BodyCapture,
  ) {
    this.#origin = origin;
    this.#knowledge = knowledge;
    this.#ownerId = ownerId;
    this.#capture = capture;
    this.#source = capture
      ? (node) => {
          const id = source(node);
          capture.source(id, node, knowledge);
          return id;
        }
      : source;
    this.#declaredTarget = declaredTarget;
    this.#implementations = implementations;
    this.#sql = sql;
    this.#checker = capture?.checker ?? checker;
  }

  #emit(record: LocalRecord): void {
    this.#capture?.record(record);
    this.#knowledge.establish(record);
  }

  public replay(
    fragment: BodyFragment,
    syntax: BodySyntax,
    source: (range: BodyRange) => RecordId<'SourceSpan'>,
  ): void {
    const root = new BodyReplay(
      {
        origin: this.#origin,
        owner: this.#ownerId,
        knowledge: this.#knowledge,
        source,
        call: (node, action, written) => this.#call(node, action, written),
      },
      syntax,
    ).apply(fragment);
    this.#assess(fragment.coverage, [root]);
  }

  /** Keeps unsupported control flow separate from structurally established occurrences. */
  public analyze(body: ts.ConciseBody): BodyCoverage {
    const root = this.#occurrence(body, RecordKinds.Sequence, { kind: 'root' });
    this.#emit(root);
    if (!ts.isBlock(body)) {
      this.#expression(body, root.id);
      this.#disclosePartialFlow(root.evidenceIds, false);
      return 'unavailable';
    }
    this.#statements(body.statements, root.id);
    const numbers = new TypeScriptNumericLocals(body, this.#checker);
    const flow = new TypeScriptControlFlow(body, root.id, {
      origin: this.#origin,
      emit: (record) => this.#emit(record),
      owner: this.#ownerId,
      source: this.#source,
      tests: this.#tests,
      terminals: this.#terminals,
      occurrences: this.#occurrences,
      iterations: this.#iterations,
      alternatives: this.#alternatives,
      optional: this.#optional,
      checker: this.#checker,
      switches: this.#switches,
      exceptions: this.#exceptions,
      guard: (expression) => this.#guard(expression),
      mayThrow: (expression) =>
        TypeScriptFlowExpressions.mayThrow(expression) && !numbers.provesNoException(expression),
    });
    const coverage = flow.establish();
    this.#assess(coverage, root.evidenceIds);
    return coverage;
  }

  #assess(coverage: BodyCoverage, evidenceIds: readonly RecordId<'SourceSpan'>[]): void {
    if (coverage === 'complete') {
      this.#knowledge.assess({
        subjectId: this.#ownerId,
        analysis: 'behavior',
        status: 'complete',
        gapIds: [],
      });
      return;
    }
    this.#disclosePartialFlow(evidenceIds, coverage === 'partial');
  }

  #disclosePartialFlow(
    evidenceIds: readonly RecordId<typeof RecordKinds.SourceSpan>[],
    iteration: boolean,
  ): void {
    const identity: IdentityKey = {
      policy: 'contextual-finding',
      key: CanonicalIdentity.tuple([this.#ownerId, 'control-flow-not-established']),
    };
    const id = CanonicalIdentity.recordId<typeof RecordKinds.AnalysisGap>(this.#origin, identity);
    this.#knowledge.establish({
      kind: RecordKinds.AnalysisGap,
      id,
      identity,
      evidenceIds,
      subjectId: this.#ownerId,
      reason: iteration
        ? 'Checked iteration flow omits implicit iterator closing and binding failures.'
        : 'Intraprocedural control-flow transitions have not been established for this body.',
    });
    this.#knowledge.assess({
      subjectId: this.#ownerId,
      analysis: 'behavior',
      status: 'partial',
      gapIds: [id],
    });
  }

  #statements(statements: readonly ts.Statement[], parent: Parent): void {
    for (const statement of statements) this.#statement(statement, parent);
  }

  #statement(node: ts.Statement, parent: Parent): void {
    if (ts.isBlock(node)) {
      const sequence = this.#occurrence(node, RecordKinds.Sequence, this.#child(parent));
      this.#emit(sequence);
      this.#statements(node.statements, sequence.id);
    } else if (ts.isIfStatement(node)) this.#decision(node, parent);
    else if (ts.isWhileStatement(node) || ts.isDoStatement(node) || ts.isForStatement(node))
      this.#loop(node, parent);
    else if (ts.isForOfStatement(node) || ts.isForInStatement(node)) {
      const region = this.#occurrence(node, RecordKinds.CollectionIteration, this.#child(parent));
      this.#emit({
        ...region,
        loopKind: 'collection',
        iterationSource: node.expression.getText(),
      });
      if (ts.isForOfStatement(node)) this.#iterations.set(node, region.id);
      this.#expression(node.expression, region.id);
      this.#statement(node.statement, region.id);
    } else if (ts.isSwitchStatement(node)) this.#selection(node, parent);
    else if (ts.isTryStatement(node)) this.#exception(node, parent);
    else if (ts.isReturnStatement(node) || ts.isThrowStatement(node)) {
      const transfer = ts.isReturnStatement(node)
        ? this.#occurrence(node, RecordKinds.Return, this.#child(parent))
        : this.#occurrence(node, RecordKinds.Throw, this.#child(parent));
      this.#emit(transfer);
      this.#terminals.set(node, transfer.id);
      if (node.expression !== undefined) this.#expression(node.expression, transfer.id);
    } else if (ts.isBreakStatement(node) || ts.isContinueStatement(node)) {
      const transfer = ts.isBreakStatement(node)
        ? this.#occurrence(node, RecordKinds.Break, this.#child(parent))
        : this.#occurrence(node, RecordKinds.Continue, this.#child(parent));
      this.#emit(transfer);
      this.#terminals.set(node, transfer.id);
    } else if (ts.isVariableStatement(node)) {
      for (const declaration of node.declarationList.declarations) {
        if (declaration.initializer === undefined) continue;
        const action = this.#occurrence(declaration, RecordKinds.Assignment, this.#child(parent));
        this.#emit(action);
        this.#occurrences.set(declaration, action.id);
        this.#expression(declaration.initializer, action.id);
      }
    } else if (ts.isExpressionStatement(node)) this.#expression(node.expression, parent);
  }

  #decision(node: ts.IfStatement, parent: Parent): void {
    const region = this.#occurrence(node, RecordKinds.Decision, this.#child(parent));
    const guard = this.#guard(node.expression);
    this.#emit({ ...region, guardId: guard });
    this.#expression(node.expression, region.id);
    const whenTrue = this.#branch(node.thenStatement, region.id, 'true');
    const whenFalse =
      node.elseStatement === undefined
        ? undefined
        : this.#branch(node.elseStatement, region.id, 'false');
    this.#tests.set(node, {
      id: region.id,
      guard,
      whenTrue,
      ...(whenFalse === undefined ? {} : { whenFalse }),
    });
  }

  #branch(
    node: ts.Statement,
    parent: Parent,
    branchKind: 'true' | 'false',
  ): RecordId<typeof RecordKinds.BranchRegion> {
    const branch = this.#occurrence(node, RecordKinds.BranchRegion, this.#child(parent));
    this.#emit({ ...branch, branchKind });
    this.#body(node, branch.id);
    return branch.id;
  }

  #loop(node: ts.WhileStatement | ts.DoStatement | ts.ForStatement, parent: Parent): void {
    const region = this.#occurrence(node, RecordKinds.Loop, this.#child(parent));
    const condition = ts.isForStatement(node) ? node.condition : node.expression;
    const guardId = condition === undefined ? undefined : this.#guard(condition);
    this.#emit({
      ...region,
      loopKind:
        guardId === undefined ? 'unconditional' : ts.isDoStatement(node) ? 'post-test' : 'pre-test',
      ...(guardId === undefined ? {} : { guardId }),
    });
    if (guardId !== undefined) this.#tests.set(node, { id: region.id, guard: guardId });
    if (condition !== undefined) this.#expression(condition, region.id);
    this.#statement(node.statement, region.id);
  }

  #selection(node: ts.SwitchStatement, parent: Parent): void {
    const region = this.#occurrence(node, RecordKinds.MultiWaySelection, this.#child(parent));
    this.#emit(region);
    this.#expression(node.expression, region.id);
    const branches: RecordId<typeof RecordKinds.BranchRegion>[] = [];
    for (const clause of node.caseBlock.clauses) {
      const branch = this.#occurrence(clause, RecordKinds.BranchRegion, this.#child(region.id));
      branches.push(branch.id);
      if (ts.isCaseClause(clause)) {
        this.#emit({
          ...branch,
          branchKind: 'case',
          caseExpression: clause.expression.getText(),
        });
        this.#expression(clause.expression, branch.id);
      } else this.#emit({ ...branch, branchKind: 'default' });
      this.#statements(clause.statements, branch.id);
    }
    this.#switches.set(node, { id: region.id, branches });
  }

  #exception(node: ts.TryStatement, parent: Parent): void {
    const region = this.#occurrence(node, RecordKinds.ExceptionBoundary, this.#child(parent));
    this.#emit(region);
    const protectedBlock = this.#occurrence(
      node.tryBlock,
      RecordKinds.Sequence,
      this.#child(region.id, 'protected'),
    );
    this.#emit(protectedBlock);
    this.#body(node.tryBlock, protectedBlock.id);
    let catchId: RecordId<typeof RecordKinds.CatchClause> | undefined;
    if (node.catchClause !== undefined) {
      const handler = this.#occurrence(
        node.catchClause,
        RecordKinds.CatchClause,
        this.#child(region.id, 'catch'),
      );
      this.#emit(handler);
      catchId = handler.id;
      this.#body(node.catchClause.block, handler.id);
    }
    let finallyId: RecordId<typeof RecordKinds.FinallyClause> | undefined;
    if (node.finallyBlock !== undefined) {
      const cleanup = this.#occurrence(
        node.finallyBlock,
        RecordKinds.FinallyClause,
        this.#child(region.id, 'finally'),
      );
      this.#emit(cleanup);
      finallyId = cleanup.id;
      this.#body(node.finallyBlock, cleanup.id);
    }
    this.#exceptions.set(node, {
      id: region.id,
      protectedId: protectedBlock.id,
      ...(catchId === undefined ? {} : { catchId }),
      ...(finallyId === undefined ? {} : { finallyId }),
    });
  }

  #expression(input: FlowExpression, parent: Parent): void {
    const node = TypeScriptFlowExpressions.unwrap(input);
    if (ts.isFunctionLike(node)) return;
    const optional = TypeScriptFlowExpressions.chain(node) && node.questionDotToken !== undefined;
    if (optional) {
      // The token distinguishes this implicit predicate from an enclosing truth test of the same expression.
      const decision = this.#occurrence(node, RecordKinds.Decision, this.#child(parent));
      const guard = this.#guard(
        node,
        node.questionDotToken,
        BodySyntax.optionalTest(node.expression),
      );
      this.#emit({ ...decision, guardId: guard });
      this.#optional.set(node, { id: decision.id, guard });
      parent = decision.id;
      this.#expression(node.expression, parent);
    }
    let enclosing = parent;
    if (ts.isConditionalExpression(node)) {
      const decision = this.#occurrence(node, RecordKinds.Decision, this.#child(parent));
      this.#emit({ ...decision, guardId: this.#guard(node.condition) });
      this.#alternatives.set(node, decision.id);
      this.#expression(node.condition, decision.id);
      for (const [branchKind, value] of [
        ['true', node.whenTrue],
        ['false', node.whenFalse],
      ] as const) {
        const branch = this.#occurrence(value, RecordKinds.BranchRegion, this.#child(decision.id));
        this.#emit({ ...branch, branchKind });
        const expression = TypeScriptFlowExpressions.unwrap(value);
        this.#expression(expression, branch.id);
        if (TypeScriptFlowExpressions.operands(expression)?.length === 0) {
          const action = this.#occurrence(
            expression,
            RecordKinds.Evaluation,
            this.#child(branch.id),
          );
          this.#emit({ ...action, writtenExpression: expression.getText() });
          this.#occurrences.set(expression, action.id);
        }
      }
      return;
    } else if (ts.isAwaitExpression(node)) {
      const action = this.#occurrence(node, RecordKinds.Await, this.#child(parent));
      this.#emit(action);
      this.#occurrences.set(node, action.id);
      enclosing = action.id;
    } else if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const anchor = node.expression;
      const identity = this.#identity(anchor, RecordKinds.WrittenCallTargetReference);
      const targetReferenceId = CanonicalIdentity.recordId<
        typeof RecordKinds.WrittenCallTargetReference
      >(this.#origin, identity);
      const written = this.#source(anchor);
      this.#emit({
        kind: RecordKinds.WrittenCallTargetReference,
        id: targetReferenceId,
        identity,
        writtenReferenceText: anchor.getText(),
        evidenceIds: [written],
      });
      const action = this.#occurrence(node, RecordKinds.CallSite, this.#child(parent));
      const pending = {
        ...action,
        targetReferenceId,
        callerId: this.#ownerId,
        applicableBindingIds: [],
      };
      this.#capture?.record(pending);
      this.#call(node, pending, written);
      this.#occurrences.set(node, action.id);
      enclosing = action.id;
    } else if (
      ts.isPostfixUnaryExpression(node) ||
      (ts.isPrefixUnaryExpression(node) &&
        (node.operator === ts.SyntaxKind.PlusPlusToken ||
          node.operator === ts.SyntaxKind.MinusMinusToken)) ||
      (ts.isBinaryExpression(node) &&
        node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        node.operatorToken.kind <= ts.SyntaxKind.LastAssignment)
    ) {
      const action = this.#occurrence(node, RecordKinds.Assignment, this.#child(parent));
      this.#emit(action);
      this.#occurrences.set(node, action.id);
      enclosing = action.id;
    } else if (TypeScriptFlowExpressions.mayThrow(node)) {
      const action = this.#occurrence(node, RecordKinds.Evaluation, this.#child(parent));
      this.#emit({ ...action, writtenExpression: node.getText() });
      this.#occurrences.set(node, action.id);
      enclosing = action.id;
    }
    const operands = TypeScriptFlowExpressions.operands(node);
    if (operands === undefined) {
      ts.forEachChild(node, (child) => this.#expressionChild(child, enclosing));
    } else {
      for (const operand of optional ? operands.slice(1) : operands)
        this.#expression(operand, enclosing);
    }
  }

  #expressionChild(node: ts.Node, parent: Parent): void {
    if (ts.isExpression(node)) {
      this.#expression(node, parent);
    } else if (ts.isPropertyAssignment(node)) {
      if (ts.isComputedPropertyName(node.name)) this.#expression(node.name.expression, parent);
      this.#expression(node.initializer, parent);
    } else if (ts.isSpreadAssignment(node)) {
      this.#expression(node.expression, parent);
    }
  }

  #call(
    node: ts.CallExpression | ts.NewExpression,
    action: Record_CallSite,
    written: RecordId<'SourceSpan'>,
  ): void {
    const targetReferenceId = action.targetReferenceId;
    const target = this.#declaredTarget(node);
    const bindings =
      target === undefined
        ? []
        : [
            this.#bind(targetReferenceId, target.callableId, [
              ...new Set([written, ...(target.receiverEvidence ?? [])]),
            ]),
          ];
    const [callSpan] = action.evidenceIds;
    if (ts.isCallExpression(node) && callSpan !== undefined) {
      const statement = this.#sql?.invocations.get(node);
      if (statement)
        this.#knowledge.relate({
          kind: AssociationKinds.SqlDatabase.HasStatementInvocation,
          sourceId: statement,
          targetId: action.id,
        });
      if (target?.receiverEvidence !== undefined && this.#sql?.accessors.has(target.callableId)) {
        const body = this.#knowledge.find(target.callableId);
        if (body?.kind === RecordKinds.Callable)
          bindings.push(
            this.#bind(
              targetReferenceId,
              target.callableId,
              [...new Set([callSpan, ...target.receiverEvidence, ...body.evidenceIds])],
              undefined,
              'implementation',
            ),
          );
      }
      for (const resolved of this.#implementations.get(callSpan)?.values() ?? [])
        bindings.push(
          this.#bind(
            targetReferenceId,
            resolved.callableId,
            resolved.evidenceIds,
            resolved.contextId,
          ),
        );
    }
    this.#knowledge.establish({
      ...action,
      applicableBindingIds: bindings,
    });
    if (target !== undefined && target.receiverEvidence === undefined)
      this.#knowledge.discloseCoverageGap(
        action.id,
        'behavior',
        'Source analysis could not establish a unique implementation for this call.',
        action.evidenceIds,
      );
  }

  #bind(
    referenceId: RecordId<typeof RecordKinds.WrittenCallTargetReference>,
    callableId: RecordId<typeof RecordKinds.Callable>,
    evidenceIds: readonly RecordId<typeof RecordKinds.SourceSpan>[],
    contextId?: string,
    bindingLevel: 'declared' | 'implementation' = contextId === undefined
      ? 'declared'
      : 'implementation',
  ): RecordId<typeof RecordKinds.TargetBinding> {
    const identity: IdentityKey = {
      policy: 'contextual-finding',
      key: CanonicalIdentity.tuple([
        referenceId,
        callableId,
        bindingLevel,
        ...(contextId === undefined ? [] : [contextId]),
      ]),
    };
    const id = CanonicalIdentity.recordId<typeof RecordKinds.TargetBinding>(this.#origin, identity);
    this.#knowledge.establish({
      kind: RecordKinds.TargetBinding,
      id,
      identity,
      evidenceIds,
      referenceId,
      callableId,
      bindingLevel,
      ...(contextId === undefined ? {} : { contextId }),
    });
    return id;
  }

  #guard(
    node: ts.Expression,
    anchor: ts.Node = node,
    guardExpression = node.getText(),
  ): RecordId<typeof RecordKinds.GuardCondition> {
    const identity = this.#identity(anchor, RecordKinds.GuardCondition);
    const id = CanonicalIdentity.recordId<typeof RecordKinds.GuardCondition>(
      this.#origin,
      identity,
    );
    this.#emit({
      kind: RecordKinds.GuardCondition,
      id,
      identity,
      evidenceIds: [this.#source(node)],
      guardExpression,
      checkedInputIds: [],
    });
    return id;
  }

  #body(node: ts.Statement, parent: Parent): void {
    if (ts.isBlock(node)) this.#statements(node.statements, parent);
    else this.#statement(node, parent);
  }

  #occurrence<Kind extends RecordKind>(
    node: ts.Node,
    kind: Kind,
    placement: Placement,
  ): {
    kind: Kind;
    id: RecordId<Kind>;
    identity: IdentityKey;
    ownerId: RecordId<typeof RecordKinds.Callable>;
    placement: Placement;
    evidenceIds: RecordId<typeof RecordKinds.SourceSpan>[];
  } {
    const identity = this.#identity(node, kind);
    return {
      kind,
      id: CanonicalIdentity.recordId<Kind>(this.#origin, identity),
      identity,
      ownerId: this.#ownerId,
      placement,
      evidenceIds: [this.#source(node)],
    };
  }

  #identity(node: ts.Node, kind: RecordKind): IdentityKey {
    const identity = TypeScriptBodyAnalysis.occurrenceKey(this.#ownerId, node, kind);
    this.#capture?.anchor(identity, node);
    return identity;
  }

  /** Locates an already established occurrence without allocating a second structural fact. */
  public static occurrenceKey(
    owner: RecordId<typeof RecordKinds.Callable>,
    node: ts.Node,
    kind: RecordKind,
  ): IdentityKey {
    return BodyIdentity.occurrence(owner, node, kind);
  }

  #child(parentId: Parent, exceptionRole?: ChildPlacement['exceptionRole']): ChildPlacement {
    const sourceOrder = (this.#order.get(parentId) ?? 0) + 1;
    this.#order.set(parentId, sourceOrder);
    return {
      kind: 'child',
      parentId,
      sourceOrder,
      ...(exceptionRole === undefined ? {} : { exceptionRole }),
    };
  }
}
