import ts from 'typescript';
import type {
  IdentityKey,
  Placement,
  RecordId,
  RecordKind,
  Record_ControlFlowTransition,
} from '@narys/semantic-model';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import type { StructuralKnowledge } from '../../domain/structural-knowledge';
import { type ExceptionRegion, TypeScriptControlFlow } from './typescript-control-flow';
import { TypeScriptFlowExpressions, type FlowExpression } from './typescript-flow-expressions';
import { TypeScriptNumericLocals } from './typescript-numeric-locals';

type ChildPlacement = Extract<Placement, { kind: 'child' }>;
type Parent = ChildPlacement['parentId'];
type FlowEndpoint = Record_ControlFlowTransition['sourceId'];

/** A concrete callee whose evidence is limited to one application configuration. */
export interface ImplementationTarget {
  readonly callableId: RecordId<'Callable'>;
  readonly contextId: string;
  readonly evidenceIds: readonly RecordId<'SourceSpan'>[];
}

/** Extracts lexical executable knowledge and establishes flow only for checked statement forms. */
export class TypeScriptBodyAnalysis {
  private readonly order = new Map<string, number>();
  private readonly terminals = new Map<ts.Statement, FlowEndpoint>();
  private readonly occurrences = new Map<ts.Node, FlowEndpoint>();
  private readonly iterations = new Map<ts.ForOfStatement, RecordId<'CollectionIteration'>>();
  private readonly alternatives = new Map<ts.ConditionalExpression, RecordId<'Decision'>>();
  private readonly tests = new Map<
    ts.Statement,
    {
      id: RecordId<'Decision' | 'Loop'>;
      guard: RecordId<'GuardCondition'>;
      whenTrue?: RecordId<'BranchRegion'>;
      whenFalse?: RecordId<'BranchRegion'>;
    }
  >();

  private readonly switches = new Map<
    ts.SwitchStatement,
    {
      id: RecordId<'MultiWaySelection'>;
      branches: readonly RecordId<'BranchRegion'>[];
    }
  >();
  private readonly exceptions = new Map<ts.TryStatement, ExceptionRegion>();

  constructor(
    private readonly origin: SourceOrigin,
    private readonly knowledge: StructuralKnowledge,
    private readonly ownerId: RecordId<'Callable'>,
    private readonly source: (node: ts.Node) => RecordId<'SourceSpan'>,
    private readonly declaredTarget: (
      expression: ts.CallExpression | ts.NewExpression,
    ) => RecordId<'Callable'> | undefined,
    private readonly implementations: ReadonlyMap<
      ts.CallExpression,
      readonly ImplementationTarget[]
    >,
    private readonly checker: ts.TypeChecker,
  ) {}

  /** Keeps unsupported control flow separate from structurally established occurrences. */
  analyze(body: ts.ConciseBody): void {
    const root = this.occurrence(body, 'Sequence', { kind: 'root' });
    this.knowledge.establish(root);
    if (!ts.isBlock(body)) {
      this.expression(body, root.id);
      this.disclosePartialFlow(root.evidenceIds, false);
      return;
    }
    this.statements(body.statements, root.id);
    const numbers = new TypeScriptNumericLocals(body, this.checker);
    const flow = new TypeScriptControlFlow(body, root.id, {
      origin: this.origin,
      knowledge: this.knowledge,
      owner: this.ownerId,
      source: this.source,
      tests: this.tests,
      terminals: this.terminals,
      occurrences: this.occurrences,
      iterations: this.iterations,
      alternatives: this.alternatives,
      switches: this.switches,
      exceptions: this.exceptions,
      guard: (expression) => this.guard(expression),
      mayThrow: (expression) =>
        TypeScriptFlowExpressions.mayThrow(expression) && !numbers.provesNoException(expression),
    });
    const coverage = flow.establish();
    if (coverage === 'complete') {
      this.knowledge.assess({
        subjectId: this.ownerId,
        analysis: 'behavior',
        status: 'complete',
        gapIds: [],
      });
      return;
    }
    this.disclosePartialFlow(root.evidenceIds, coverage === 'partial');
  }

  private disclosePartialFlow(
    evidenceIds: readonly RecordId<'SourceSpan'>[],
    iteration: boolean,
  ): void {
    const identity: IdentityKey = {
      policy: 'contextual-finding',
      key: CanonicalIdentity.tuple([this.ownerId, 'control-flow-not-established']),
    };
    const id = CanonicalIdentity.recordId<'AnalysisGap'>(this.origin, identity);
    this.knowledge.establish({
      kind: 'AnalysisGap',
      id,
      identity,
      evidenceIds,
      subjectId: this.ownerId,
      reason: iteration
        ? 'Checked iteration flow omits implicit iterator closing and binding failures.'
        : 'Intraprocedural control-flow transitions have not been established for this body.',
    });
    this.knowledge.assess({
      subjectId: this.ownerId,
      analysis: 'behavior',
      status: 'partial',
      gapIds: [id],
    });
  }

  private statements(statements: readonly ts.Statement[], parent: Parent): void {
    for (const statement of statements) this.statement(statement, parent);
  }

  private statement(node: ts.Statement, parent: Parent): void {
    if (ts.isBlock(node)) {
      const sequence = this.occurrence(node, 'Sequence', this.child(parent));
      this.knowledge.establish(sequence);
      this.statements(node.statements, sequence.id);
    } else if (ts.isIfStatement(node)) this.decision(node, parent);
    else if (ts.isWhileStatement(node) || ts.isDoStatement(node) || ts.isForStatement(node))
      this.loop(node, parent);
    else if (ts.isForOfStatement(node) || ts.isForInStatement(node)) {
      const region = this.occurrence(node, 'CollectionIteration', this.child(parent));
      this.knowledge.establish({
        ...region,
        loopKind: 'collection',
        iterationSource: node.expression.getText(),
      });
      if (ts.isForOfStatement(node)) this.iterations.set(node, region.id);
      this.expression(node.expression, region.id);
      this.statement(node.statement, region.id);
    } else if (ts.isSwitchStatement(node)) this.selection(node, parent);
    else if (ts.isTryStatement(node)) this.exception(node, parent);
    else if (ts.isReturnStatement(node) || ts.isThrowStatement(node)) {
      const transfer = ts.isReturnStatement(node)
        ? this.occurrence(node, 'Return', this.child(parent))
        : this.occurrence(node, 'Throw', this.child(parent));
      this.knowledge.establish(transfer);
      this.terminals.set(node, transfer.id);
      if (node.expression !== undefined) this.expression(node.expression, transfer.id);
    } else if (ts.isBreakStatement(node) || ts.isContinueStatement(node)) {
      const transfer = ts.isBreakStatement(node)
        ? this.occurrence(node, 'Break', this.child(parent))
        : this.occurrence(node, 'Continue', this.child(parent));
      this.knowledge.establish(transfer);
      this.terminals.set(node, transfer.id);
    } else if (ts.isVariableStatement(node)) {
      for (const declaration of node.declarationList.declarations) {
        if (declaration.initializer === undefined) continue;
        const action = this.occurrence(declaration, 'Assignment', this.child(parent));
        this.knowledge.establish(action);
        this.occurrences.set(declaration, action.id);
        this.expression(declaration.initializer, action.id);
      }
    } else if (ts.isExpressionStatement(node)) this.expression(node.expression, parent);
  }

  private decision(node: ts.IfStatement, parent: Parent): void {
    const region = this.occurrence(node, 'Decision', this.child(parent));
    const guard = this.guard(node.expression);
    this.knowledge.establish({ ...region, guardId: guard });
    this.expression(node.expression, region.id);
    const whenTrue = this.branch(node.thenStatement, region.id, 'true');
    const whenFalse =
      node.elseStatement === undefined
        ? undefined
        : this.branch(node.elseStatement, region.id, 'false');
    this.tests.set(node, {
      id: region.id,
      guard,
      whenTrue,
      ...(whenFalse === undefined ? {} : { whenFalse }),
    });
  }

  private branch(
    node: ts.Statement,
    parent: Parent,
    branchKind: 'true' | 'false',
  ): RecordId<'BranchRegion'> {
    const branch = this.occurrence(node, 'BranchRegion', this.child(parent));
    this.knowledge.establish({ ...branch, branchKind });
    this.body(node, branch.id);
    return branch.id;
  }

  private loop(node: ts.WhileStatement | ts.DoStatement | ts.ForStatement, parent: Parent): void {
    const region = this.occurrence(node, 'Loop', this.child(parent));
    const condition = ts.isForStatement(node) ? node.condition : node.expression;
    const guardId = condition === undefined ? undefined : this.guard(condition);
    this.knowledge.establish({
      ...region,
      loopKind:
        guardId === undefined ? 'unconditional' : ts.isDoStatement(node) ? 'post-test' : 'pre-test',
      ...(guardId === undefined ? {} : { guardId }),
    });
    if (guardId !== undefined) this.tests.set(node, { id: region.id, guard: guardId });
    if (condition !== undefined) this.expression(condition, region.id);
    this.statement(node.statement, region.id);
  }

  private selection(node: ts.SwitchStatement, parent: Parent): void {
    const region = this.occurrence(node, 'MultiWaySelection', this.child(parent));
    this.knowledge.establish(region);
    this.expression(node.expression, region.id);
    const branches: RecordId<'BranchRegion'>[] = [];
    for (const clause of node.caseBlock.clauses) {
      const branch = this.occurrence(clause, 'BranchRegion', this.child(region.id));
      branches.push(branch.id);
      if (ts.isCaseClause(clause)) {
        this.knowledge.establish({
          ...branch,
          branchKind: 'case',
          caseExpression: clause.expression.getText(),
        });
        this.expression(clause.expression, branch.id);
      } else this.knowledge.establish({ ...branch, branchKind: 'default' });
      this.statements(clause.statements, branch.id);
    }
    this.switches.set(node, { id: region.id, branches });
  }

  private exception(node: ts.TryStatement, parent: Parent): void {
    const region = this.occurrence(node, 'ExceptionBoundary', this.child(parent));
    this.knowledge.establish(region);
    const protectedBlock = this.occurrence(
      node.tryBlock,
      'Sequence',
      this.child(region.id, 'protected'),
    );
    this.knowledge.establish(protectedBlock);
    this.body(node.tryBlock, protectedBlock.id);
    let catchId: RecordId<'CatchClause'> | undefined;
    if (node.catchClause !== undefined) {
      const handler = this.occurrence(
        node.catchClause,
        'CatchClause',
        this.child(region.id, 'catch'),
      );
      this.knowledge.establish(handler);
      catchId = handler.id;
      this.body(node.catchClause.block, handler.id);
    }
    let finallyId: RecordId<'FinallyClause'> | undefined;
    if (node.finallyBlock !== undefined) {
      const cleanup = this.occurrence(
        node.finallyBlock,
        'FinallyClause',
        this.child(region.id, 'finally'),
      );
      this.knowledge.establish(cleanup);
      finallyId = cleanup.id;
      this.body(node.finallyBlock, cleanup.id);
    }
    this.exceptions.set(node, {
      id: region.id,
      protectedId: protectedBlock.id,
      ...(catchId === undefined ? {} : { catchId }),
      ...(finallyId === undefined ? {} : { finallyId }),
    });
  }

  private expression(input: FlowExpression, parent: Parent): void {
    const node = TypeScriptFlowExpressions.unwrap(input);
    if (ts.isFunctionLike(node)) return;
    let enclosing = parent;
    if (ts.isConditionalExpression(node)) {
      const decision = this.occurrence(node, 'Decision', this.child(parent));
      this.knowledge.establish({ ...decision, guardId: this.guard(node.condition) });
      this.alternatives.set(node, decision.id);
      this.expression(node.condition, decision.id);
      for (const [branchKind, value] of [
        ['true', node.whenTrue],
        ['false', node.whenFalse],
      ] as const) {
        const branch = this.occurrence(value, 'BranchRegion', this.child(decision.id));
        this.knowledge.establish({ ...branch, branchKind });
        const expression = TypeScriptFlowExpressions.unwrap(value);
        this.expression(expression, branch.id);
        if (TypeScriptFlowExpressions.operands(expression)?.length === 0) {
          const action = this.occurrence(expression, 'Evaluation', this.child(branch.id));
          this.knowledge.establish({ ...action, writtenExpression: expression.getText() });
          this.occurrences.set(expression, action.id);
        }
      }
      return;
    } else if (ts.isAwaitExpression(node)) {
      const action = this.occurrence(node, 'Await', this.child(parent));
      this.knowledge.establish(action);
      this.occurrences.set(node, action.id);
      enclosing = action.id;
    } else if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const anchor = node.expression;
      const identity = this.identity(anchor, 'WrittenCallTargetReference');
      const targetReferenceId = CanonicalIdentity.recordId<'WrittenCallTargetReference'>(
        this.origin,
        identity,
      );
      this.knowledge.establish({
        kind: 'WrittenCallTargetReference',
        id: targetReferenceId,
        identity,
        writtenReferenceText: anchor.getText(),
        evidenceIds: [this.source(anchor)],
      });
      const action = this.occurrence(node, 'CallSite', this.child(parent));
      const target = this.declaredTarget(node);
      const bindings =
        target === undefined ? [] : [this.bind(targetReferenceId, target, [this.source(anchor)])];
      if (ts.isCallExpression(node)) {
        for (const resolved of this.implementations.get(node) ?? [])
          bindings.push(
            this.bind(
              targetReferenceId,
              resolved.callableId,
              resolved.evidenceIds,
              resolved.contextId,
            ),
          );
      }
      this.knowledge.establish({
        ...action,
        targetReferenceId,
        callerId: this.ownerId,
        applicableBindingIds: bindings,
      });
      this.occurrences.set(node, action.id);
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
      const action = this.occurrence(node, 'Assignment', this.child(parent));
      this.knowledge.establish(action);
      this.occurrences.set(node, action.id);
      enclosing = action.id;
    } else if (TypeScriptFlowExpressions.mayThrow(node)) {
      const action = this.occurrence(node, 'Evaluation', this.child(parent));
      this.knowledge.establish({ ...action, writtenExpression: node.getText() });
      this.occurrences.set(node, action.id);
      enclosing = action.id;
    }
    const operands = TypeScriptFlowExpressions.operands(node);
    if (operands === undefined) {
      ts.forEachChild(node, (child) => this.expressionChild(child, enclosing));
    } else {
      for (const operand of operands) this.expression(operand, enclosing);
    }
  }

  private expressionChild(node: ts.Node, parent: Parent): void {
    if (ts.isExpression(node)) {
      this.expression(node, parent);
    } else if (ts.isPropertyAssignment(node)) {
      if (ts.isComputedPropertyName(node.name)) this.expression(node.name.expression, parent);
      this.expression(node.initializer, parent);
    } else if (ts.isSpreadAssignment(node)) {
      this.expression(node.expression, parent);
    }
  }

  private bind(
    referenceId: RecordId<'WrittenCallTargetReference'>,
    callableId: RecordId<'Callable'>,
    evidenceIds: readonly RecordId<'SourceSpan'>[],
    contextId?: string,
  ): RecordId<'TargetBinding'> {
    const bindingLevel = contextId === undefined ? 'declared' : 'implementation';
    const identity: IdentityKey = {
      policy: 'contextual-finding',
      key: CanonicalIdentity.tuple([
        referenceId,
        callableId,
        bindingLevel,
        ...(contextId === undefined ? [] : [contextId]),
      ]),
    };
    const id = CanonicalIdentity.recordId<'TargetBinding'>(this.origin, identity);
    this.knowledge.establish({
      kind: 'TargetBinding',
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

  private guard(node: ts.Expression): RecordId<'GuardCondition'> {
    const identity = this.identity(node, 'GuardCondition');
    const id = CanonicalIdentity.recordId<'GuardCondition'>(this.origin, identity);
    this.knowledge.establish({
      kind: 'GuardCondition',
      id,
      identity,
      evidenceIds: [this.source(node)],
      guardExpression: node.getText(),
      checkedInputIds: [],
    });
    return id;
  }

  private body(node: ts.Statement, parent: Parent): void {
    if (ts.isBlock(node)) this.statements(node.statements, parent);
    else this.statement(node, parent);
  }

  private occurrence<Kind extends RecordKind>(node: ts.Node, kind: Kind, placement: Placement) {
    const identity = this.identity(node, kind);
    return {
      kind,
      id: CanonicalIdentity.recordId<Kind>(this.origin, identity),
      identity,
      ownerId: this.ownerId,
      placement,
      evidenceIds: [this.source(node)],
    };
  }

  private identity(node: ts.Node, kind: RecordKind): IdentityKey {
    return TypeScriptBodyAnalysis.occurrenceKey(this.ownerId, node, kind);
  }

  /** Locates an already established occurrence without allocating a second structural fact. */
  static occurrenceKey(owner: RecordId<'Callable'>, node: ts.Node, kind: RecordKind): IdentityKey {
    return {
      policy: 'source-occurrence',
      key: CanonicalIdentity.tuple([owner, node.getStart(), node.getEnd(), kind]),
    };
  }

  private child(parentId: Parent, exceptionRole?: ChildPlacement['exceptionRole']): ChildPlacement {
    const sourceOrder = (this.order.get(parentId) ?? 0) + 1;
    this.order.set(parentId, sourceOrder);
    return {
      kind: 'child',
      parentId,
      sourceOrder,
      ...(exceptionRole === undefined ? {} : { exceptionRole }),
    };
  }
}
