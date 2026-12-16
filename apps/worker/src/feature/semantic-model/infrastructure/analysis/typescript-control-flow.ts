import ts from 'typescript';
import type {
  Cleanup,
  Record_ControlFlowTransition,
  Record_ControlPoint,
  RecordId,
} from '@narys/semantic-model';
import type { SourceOrigin } from '@narys/semantic-model/domain/canonical-identity';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import { TypeScriptExpressionValue } from '../../application/typescript-expression-value';
import { TypeScriptSourceConstants } from '../../application/typescript-source-constants';
import type { StructuralKnowledge } from '../../domain/structural-knowledge';
import {
  TypeScriptFlowExpressions,
  type ChainStep,
  type FlowExpression,
} from './typescript-flow-expressions';

type Endpoint = Record_ControlFlowTransition['sourceId'];
type Region = Record_ControlPoint['regionId'];
type StepKind = Extract<
  Record_ControlFlowTransition['transitionKind'],
  | 'normal'
  | 'true'
  | 'false'
  | 'return'
  | 'throw'
  | 'break'
  | 'continue'
  | 'case'
  | 'default'
  | 'case-unmatched'
  | 'iteration-next'
  | 'iteration-exhausted'
  | 'exception'
  | 'finally-enter'
  | 'finally-resume'
>;

interface TestRegion {
  readonly id: RecordId<typeof RecordKinds.Decision | typeof RecordKinds.Loop>;
  readonly guard: RecordId<typeof RecordKinds.GuardCondition>;
  readonly whenTrue?: RecordId<typeof RecordKinds.BranchRegion>;
  readonly whenFalse?: RecordId<typeof RecordKinds.BranchRegion>;
}

/** Lexically established parts of one exception boundary. */
export interface ExceptionRegion {
  readonly id: RecordId<typeof RecordKinds.ExceptionBoundary>;
  readonly protectedId: RecordId<typeof RecordKinds.Sequence>;
  readonly catchId?: RecordId<typeof RecordKinds.CatchClause>;
  readonly finallyId?: RecordId<typeof RecordKinds.FinallyClause>;
}

interface FlowKnowledge {
  readonly checker: ts.TypeChecker;
  readonly optional: ReadonlyMap<ChainStep, TestRegion>;
  readonly origin: SourceOrigin;
  readonly knowledge: StructuralKnowledge;
  readonly owner: RecordId<typeof RecordKinds.Callable>;
  readonly source: (node: ts.Node) => RecordId<typeof RecordKinds.SourceSpan>;
  readonly tests: ReadonlyMap<ts.Statement, TestRegion>;
  readonly terminals: ReadonlyMap<ts.Statement, Endpoint>;
  readonly occurrences: ReadonlyMap<ts.Node, Endpoint>;
  readonly alternatives: ReadonlyMap<
    ts.ConditionalExpression,
    RecordId<typeof RecordKinds.Decision>
  >;
  readonly iterations: ReadonlyMap<
    ts.ForOfStatement,
    RecordId<typeof RecordKinds.CollectionIteration>
  >;
  readonly guard: (expression: ts.Expression) => RecordId<typeof RecordKinds.GuardCondition>;
  readonly mayThrow: (expression: FlowExpression) => boolean;
  readonly exceptions: ReadonlyMap<ts.TryStatement, ExceptionRegion>;
  readonly switches: ReadonlyMap<
    ts.SwitchStatement,
    {
      readonly id: RecordId<typeof RecordKinds.MultiWaySelection>;
      readonly branches: readonly RecordId<typeof RecordKinds.BranchRegion>[];
    }
  >;
}

interface PlannedTransfer {
  readonly from: Endpoint;
  readonly to: Endpoint;
  readonly kind: StepKind;
  readonly source: ts.Node;
  readonly guard?: RecordId<typeof RecordKinds.GuardCondition>;
  readonly caseExpression?: string;
  readonly cleanup?: Cleanup;
  readonly discard?: readonly Cleanup['boundaryId'][];
}

interface CompletionTarget {
  readonly to: Endpoint;
  readonly kind: StepKind;
  readonly cleanup?: Cleanup;
  readonly discard?: readonly Cleanup['boundaryId'][];
}

interface CompletionTargets {
  readonly return: CompletionTarget;
  readonly throw: CompletionTarget;
  readonly exception: CompletionTarget;
  readonly break?: CompletionTarget;
  readonly continue?: CompletionTarget;
}

/** Composes checked intraprocedural control flow from immutable TypeScript syntax. */
export class TypeScriptControlFlow {
  readonly #transfers: Map<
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
    >,
    PlannedTransfer[]
  > = new Map<Endpoint, PlannedTransfer[]>();
  readonly #root: RecordId<typeof RecordKinds.Sequence>;
  readonly #body: ts.Block;
  readonly #constants: TypeScriptSourceConstants;
  readonly #input: FlowKnowledge;

  public constructor(
    body: ts.Block,
    root: RecordId<typeof RecordKinds.Sequence>,
    input: FlowKnowledge,
  ) {
    this.#body = body;
    this.#constants = new TypeScriptSourceConstants(body.getSourceFile(), input.checker);
    this.#root = root;
    this.#input = input;
  }

  /** Establishes all reachable edges of the supported body, or leaves coverage to the caller. */
  public establish(): 'complete' | 'partial' | 'unavailable' {
    if (!this.#supports(this.#body, false, false)) return 'unavailable';
    const entry = this.#point(this.#root, 'entry', this.#body);
    const exit = this.#point(this.#root, 'exit', this.#body);
    const exceptionalExit = this.#point(this.#root, 'exception-exit', this.#body);
    const start = this.#sequence(this.#body.statements, exit, {
      return: { kind: 'return', to: exit },
      throw: { kind: 'throw', to: exceptionalExit },
      exception: { kind: 'exception', to: exceptionalExit },
    });
    this.#link(entry, start, 'normal', this.#firstSource(start));
    this.#reachable(entry);
    return this.#input.iterations.size === 0 ? 'complete' : 'partial';
  }

  #supports(statement: ts.Statement, breakable: boolean, continuable: boolean): boolean {
    if (ts.isBlock(statement))
      return statement.statements.every((child) => this.#supports(child, breakable, continuable));
    if (ts.isEmptyStatement(statement)) return true;
    if (ts.isReturnStatement(statement) || ts.isThrowStatement(statement))
      return statement.expression === undefined || this.#supportedValue(statement.expression);
    if (ts.isExpressionStatement(statement)) return this.#supportedValue(statement.expression);
    if (ts.isVariableStatement(statement))
      return statement.declarationList.declarations.every(({ name, initializer }) =>
        initializer === undefined
          ? ts.isIdentifier(name)
          : this.#supportsBinding(name) && this.#supportedValue(initializer),
      );
    if (ts.isIfStatement(statement)) {
      return (
        this.#safeGuard(statement.expression) &&
        this.#supports(statement.thenStatement, breakable, continuable) &&
        (statement.elseStatement === undefined ||
          this.#supports(statement.elseStatement, breakable, continuable))
      );
    }
    if (ts.isWhileStatement(statement))
      return (
        this.#safeGuard(statement.expression) && this.#supports(statement.statement, true, true)
      );
    if (ts.isForOfStatement(statement))
      return (
        statement.awaitModifier === undefined &&
        ts.isVariableDeclarationList(statement.initializer) &&
        statement.initializer.declarations.length === 1 &&
        statement.initializer.declarations.every(({ name }) => ts.isIdentifier(name)) &&
        this.#supportedValue(statement.expression) &&
        this.#supports(statement.statement, true, true)
      );
    if (ts.isTryStatement(statement)) {
      const { tryBlock, catchClause, finallyBlock } = statement;
      const variable = catchClause?.variableDeclaration;
      return (
        this.#supports(tryBlock, breakable, continuable) &&
        (catchClause === undefined ||
          ((variable === undefined || ts.isIdentifier(variable.name)) &&
            this.#supports(catchClause.block, breakable, continuable))) &&
        (finallyBlock === undefined || this.#supports(finallyBlock, breakable, continuable))
      );
    }
    if (ts.isSwitchStatement(statement)) {
      const keys = new Set<string>();
      return (
        this.#supportedValue(statement.expression) &&
        statement.caseBlock.clauses.every((clause) => {
          const key = ts.isDefaultClause(clause) ? 'default' : this.#caseKey(clause.expression);
          if (key === undefined || keys.has(key)) return false;
          keys.add(key);
          return clause.statements.every((child) => this.#supports(child, true, continuable));
        })
      );
    }
    if (ts.isBreakStatement(statement)) return breakable && statement.label === undefined;
    return ts.isContinueStatement(statement) && continuable && statement.label === undefined;
  }

  #supportsBinding(name: ts.BindingName): boolean {
    return (
      ts.isIdentifier(name) ||
      (ts.isObjectBindingPattern(name) &&
        name.elements.every(
          (element) =>
            element.dotDotDotToken === undefined &&
            element.initializer === undefined &&
            ts.isIdentifier(element.name) &&
            (element.propertyName === undefined ||
              ts.isIdentifier(element.propertyName) ||
              ts.isStringLiteral(element.propertyName) ||
              ts.isNumericLiteral(element.propertyName)),
        ))
    );
  }

  // An unresolvable reference, a temporal dead zone and a nullish value have
  // different semantics. Only use a binding whose initialization we can locate.
  #knownBase(expression: ts.Expression): boolean {
    let node = TypeScriptFlowExpressions.unwrap(expression);
    while (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
      node = TypeScriptFlowExpressions.unwrap(node.expression);
    if (
      !ts.isIdentifier(node) ||
      TypeScriptFlowExpressions.globalUndefined(node, this.#input.checker)
    )
      return true;
    const declaration = this.#input.checker.getSymbolAtLocation(node)?.valueDeclaration;
    return (
      declaration !== undefined &&
      (ts.isParameter(declaration) ||
        (ts.isVariableDeclaration(declaration) &&
          declaration.getSourceFile() === node.getSourceFile() &&
          declaration.getStart() >= this.#body.getStart() &&
          declaration.getEnd() < node.getStart()))
    );
  }

  #supportedValue(expression: FlowExpression): boolean {
    const node = TypeScriptFlowExpressions.unwrap(expression);
    if (
      (ts.isTypeOfExpression(node) || TypeScriptFlowExpressions.chain(node)) &&
      !this.#knownBase(node.expression)
    )
      return false;
    if (ts.isBinaryExpression(node) && TypeScriptFlowExpressions.compoundUpdate(node)) {
      const declaration = this.#input.checker.getSymbolAtLocation(node.left)?.valueDeclaration;
      return (
        !!declaration &&
        ts.findAncestor(declaration.parent, ts.isFunctionLike) === this.#body.parent &&
        (ts.isParameter(declaration) ||
          (ts.isVariableDeclaration(declaration) &&
            ts.isVariableDeclarationList(declaration.parent) &&
            !!(declaration.parent.flags & ts.NodeFlags.Let) &&
            !!declaration.initializer)) &&
        this.#knownBase(node.left) &&
        this.#knownBase(node.right)
      );
    }
    // At a grouped suffix or a membership test the skipped value would have
    // to reach a shared operation with a distinct, obligatory exception.
    if (
      (ts.isPropertyAccessExpression(node) ||
        ts.isElementAccessExpression(node) ||
        ts.isCallExpression(node) ||
        ts.isNewExpression(node)) &&
      ts.isParenthesizedExpression(node.expression) &&
      TypeScriptFlowExpressions.chain(TypeScriptFlowExpressions.unwrap(node.expression))
    )
      return false;
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.InKeyword) {
      const right = TypeScriptFlowExpressions.unwrap(node.right);
      if (TypeScriptFlowExpressions.chain(right) || !this.#knownBase(right)) return false;
    }
    if (ts.isConditionalExpression(node))
      return (
        this.#safeGuard(node.condition) &&
        this.#supportedValue(node.whenTrue) &&
        this.#supportedValue(node.whenFalse)
      );
    return (
      TypeScriptFlowExpressions.operands(node)?.every((operand) => this.#supportedValue(operand)) ??
      false
    );
  }

  #caseKey(expression: ts.Expression): string | undefined {
    const node = TypeScriptFlowExpressions.unwrap(expression);
    if (ts.isStringLiteralLike(node)) return 'string:' + node.text;
    if (ts.isNumericLiteral(node)) return 'number:' + Number(node.text.replaceAll('_', ''));
    if (
      node.kind === ts.SyntaxKind.NullKeyword ||
      node.kind === ts.SyntaxKind.TrueKeyword ||
      node.kind === ts.SyntaxKind.FalseKeyword
    )
      return 'keyword:' + node.kind;
    return undefined;
  }

  #logical(expression: ts.Expression): ts.BinaryExpression | undefined {
    const node = TypeScriptFlowExpressions.unwrap(expression);
    return ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
        node.operatorToken.kind === ts.SyntaxKind.BarBarToken)
      ? node
      : undefined;
  }

  #safeGuard(expression: ts.Expression): boolean {
    const logical = this.#logical(expression);
    if (logical !== undefined)
      return this.#safeGuard(logical.left) && this.#safeGuard(logical.right);
    const node = TypeScriptFlowExpressions.unwrap(expression);
    return (
      !(ts.isCallExpression(node) && !ts.isCallChain(node) && ts.isIdentifier(node.expression)) &&
      this.#supportedValue(node)
    );
  }

  #guardEntry(region: Region, expression: ts.Expression): Endpoint {
    const logical = this.#logical(expression);
    return logical === undefined
      ? this.#point(region, 'test', expression)
      : this.#guardEntry(region, logical.left);
  }

  #value(expression: ts.Expression) {
    return TypeScriptExpressionValue.of(expression, (reference) =>
      this.#constants.resolve(reference),
    );
  }

  #condition(
    region: Region,
    expression: ts.Expression,
    whenTrue: Endpoint,
    whenFalse: Endpoint,
    targets: CompletionTargets,
  ): Endpoint {
    const logical = this.#logical(expression);
    if (logical !== undefined) {
      const right = this.#condition(region, logical.right, whenTrue, whenFalse, targets);
      return logical.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
        ? this.#condition(region, logical.left, right, whenFalse, targets)
        : this.#condition(region, logical.left, whenTrue, right, targets);
    }
    const test = this.#guardEntry(region, expression);
    const guard = this.#input.guard(expression);
    // Keep evaluation (including exceptions) even when only one result is possible.
    const truth = this.#value(expression).truth;
    if (truth !== false) this.#link(test, whenTrue, 'true', expression, { guard });
    if (truth !== true) this.#link(test, whenFalse, 'false', expression, { guard });
    const skipped = TypeScriptFlowExpressions.skippedTest(expression, this.#input.checker);
    if (skipped)
      return this.#expression(skipped.chain, test, targets, skipped.result ? whenTrue : whenFalse);
    return this.#expression(expression, test, targets);
  }

  #expression(
    expression: FlowExpression,
    next: Endpoint,
    targets: CompletionTargets,
    skipped: Endpoint = next,
  ): Endpoint {
    const node = TypeScriptFlowExpressions.unwrap(expression);
    if (ts.isConditionalExpression(node)) {
      const region = this.#input.alternatives.get(node);
      if (region === undefined) throw new Error('Checked alternative has no canonical region.');
      return this.#condition(
        region,
        node.condition,
        this.#expression(node.whenTrue, next, targets),
        this.#expression(node.whenFalse, next, targets),
        targets,
      );
    }
    let start = next;
    const occurrence = this.#input.occurrences.get(node);
    if (occurrence !== undefined) {
      if (!TypeScriptFlowExpressions.failsMembership(node, this.#input.checker))
        this.#link(occurrence, next, 'normal', node);
      if (this.#input.mayThrow(node)) this.#transfer(occurrence, targets.exception, node);
      start = occurrence;
    }
    const operands = TypeScriptFlowExpressions.operands(node);
    if (operands === undefined) throw new Error('Checked expression has no evaluation rule.');
    if (TypeScriptFlowExpressions.chain(node)) {
      // Keys and arguments run only on the taken path. A skip bypasses every
      // suffix in this chain, but parentheses start a separate expression.
      for (const operand of operands.slice(1).reverse())
        start = this.#expression(operand, start, targets);
      if (node.questionDotToken) {
        const check = this.#input.optional.get(node);
        if (!check) throw new Error('Checked optional access has no guard.');
        const test = this.#point(check.id, 'test', node);
        const { nullish } = this.#value(node.expression);
        if (nullish !== true) this.#link(test, start, 'true', node, { guard: check.guard });
        if (nullish !== false) this.#link(test, skipped, 'false', node, { guard: check.guard });
        start = test;
      }
      return this.#expression(
        node.expression,
        start,
        targets,
        TypeScriptFlowExpressions.chain(node.expression) ? skipped : start,
      );
    }
    for (const operand of operands.toReversed()) start = this.#expression(operand, start, targets);
    return start;
  }

  #guardHasOccurrences(expression: ts.Expression): boolean {
    const logical = this.#logical(expression);
    return logical === undefined
      ? this.#hasOccurrences(expression)
      : this.#guardHasOccurrences(logical.left) || this.#guardHasOccurrences(logical.right);
  }

  #hasOccurrences(expression: FlowExpression): boolean {
    const node = TypeScriptFlowExpressions.unwrap(expression);
    return (
      this.#input.occurrences.has(node) ||
      ts.isConditionalExpression(node) ||
      (TypeScriptFlowExpressions.operands(node)?.some((operand) => this.#hasOccurrences(operand)) ??
        false)
    );
  }

  #sequence(
    statements: readonly ts.Statement[],
    next: Endpoint,
    targets: CompletionTargets,
  ): Endpoint {
    let entry = next;
    for (const statement of statements.toReversed()) {
      entry = this.#statement(statement, entry, targets);
    }
    return entry;
  }

  #statement(statement: ts.Statement, next: Endpoint, targets: CompletionTargets): Endpoint {
    if (ts.isBlock(statement)) return this.#sequence(statement.statements, next, targets);
    if (ts.isEmptyStatement(statement)) return next;
    if (ts.isIfStatement(statement)) {
      const test = this.#test(statement);
      const consequent = this.#branch(statement.thenStatement, test.whenTrue, next, targets);
      const alternative =
        statement.elseStatement === undefined
          ? next
          : this.#branch(statement.elseStatement, test.whenFalse, next, targets);
      return this.#condition(test.id, statement.expression, consequent, alternative, targets);
    }
    if (ts.isWhileStatement(statement)) {
      const test = this.#test(statement);
      const hasEffects = this.#guardHasOccurrences(statement.expression);
      const entry = hasEffects
        ? this.#point(test.id, 'entry', statement.expression)
        : this.#guardEntry(test.id, statement.expression);
      const body = this.#statement(statement.statement, entry, {
        ...targets,
        continue: { kind: 'continue', to: entry },
        break: { kind: 'break', to: next },
      });
      const first = this.#condition(test.id, statement.expression, body, next, targets);
      if (entry !== first) this.#link(entry, first, 'normal', statement.expression);
      return entry;
    }
    if (ts.isForOfStatement(statement)) return this.#iteration(statement, next, targets);
    if (ts.isSwitchStatement(statement)) {
      return this.#selection(statement, next, targets);
    }
    if (ts.isTryStatement(statement)) return this.#exception(statement, next, targets);
    if (ts.isExpressionStatement(statement))
      return this.#expression(statement.expression, next, targets);
    if (ts.isVariableStatement(statement)) {
      let first = next;
      for (const declaration of statement.declarationList.declarations.toReversed()) {
        if (declaration.initializer === undefined) continue;
        const write = this.#input.occurrences.get(declaration);
        if (write === undefined)
          throw new Error('Checked initializer has no canonical occurrence.');
        this.#link(write, first, 'normal', declaration);
        if (ts.isObjectBindingPattern(declaration.name))
          this.#transfer(write, targets.exception, declaration);
        first = this.#expression(declaration.initializer, write, targets);
      }
      return first;
    }
    const terminal = this.#input.terminals.get(statement);
    if (terminal === undefined) throw new Error('Checked statement has no canonical occurrence.');
    const destination = ts.isReturnStatement(statement)
      ? targets.return
      : ts.isThrowStatement(statement)
        ? targets.throw
        : ts.isBreakStatement(statement)
          ? targets.break
          : targets.continue;
    if (destination === undefined) throw new Error('Unexpected checked completion.');
    this.#transfer(terminal, destination, statement);
    if (
      (ts.isReturnStatement(statement) || ts.isThrowStatement(statement)) &&
      statement.expression !== undefined
    )
      return this.#expression(statement.expression, terminal, targets);
    return terminal;
  }

  #iteration(statement: ts.ForOfStatement, next: Endpoint, targets: CompletionTargets): Endpoint {
    const region = this.#input.iterations.get(statement);
    if (region === undefined) throw new Error('Checked iteration has no canonical region.');
    const dispatch = this.#point(region, 'dispatch', statement.expression);
    const body = this.#statement(statement.statement, dispatch, {
      ...targets,
      continue: { kind: 'continue', to: dispatch },
      break: { kind: 'break', to: next },
    });
    // A const binding to an array does not make the array immutable.
    const source = TypeScriptFlowExpressions.unwrap(statement.expression);
    if (
      !(ts.isArrayLiteralExpression(source) && source.elements.length === 0) &&
      this.#value(statement.expression).primitive?.value !== ''
    )
      this.#link(dispatch, body, 'iteration-next', statement.expression);
    this.#link(dispatch, next, 'iteration-exhausted', statement.expression);
    this.#transfer(dispatch, targets.exception, statement.expression);
    return this.#expression(statement.expression, dispatch, targets);
  }

  #exception(statement: ts.TryStatement, next: Endpoint, outer: CompletionTargets): Endpoint {
    const region = this.#input.exceptions.get(statement);
    if (region === undefined)
      throw new Error('Checked exception boundary has no canonical region.');
    const { tryBlock, catchClause, finallyBlock } = statement;
    let normal = next;
    let targets = outer;
    if (finallyBlock !== undefined && region.finallyId !== undefined) {
      const entry = this.#point(region.finallyId, 'entry', finallyBlock);
      const exit = this.#point(region.finallyId, 'exit', finallyBlock);
      const body = this.#statement(finallyBlock, exit, this.#overrides(outer, region.id));
      this.#link(entry, body, 'normal', finallyBlock);
      const through = (completion: Cleanup['completionKind'], destination: CompletionTarget) =>
        this.#throughCleanup(region, finallyBlock, entry, exit, completion, destination);
      normal = this.#point(region.id, 'exit', statement);
      this.#transfer(normal, through('normal', { kind: 'normal', to: next }), statement);
      targets = {
        return: through('return', outer.return),
        throw: through('throw', outer.throw),
        exception: through('throw', outer.exception),
        ...(outer.break === undefined ? {} : { break: through('break', outer.break) }),
        ...(outer.continue === undefined ? {} : { continue: through('continue', outer.continue) }),
      };
    }
    if (catchClause !== undefined && region.catchId !== undefined) {
      const caught = this.#point(region.catchId, 'entry', catchClause);
      const handler = this.#statement(catchClause.block, normal, targets);
      this.#link(caught, handler, 'normal', catchClause);
      targets = {
        ...targets,
        throw: { kind: 'throw', to: caught },
        exception: { kind: 'exception', to: caught },
      };
    }
    const start = this.#point(region.protectedId, 'entry', tryBlock);
    this.#link(start, this.#statement(tryBlock, normal, targets), 'normal', tryBlock);
    return start;
  }

  #overrides(targets: CompletionTargets, boundaryId: Cleanup['boundaryId']): CompletionTargets {
    const replace = (target: CompletionTarget): CompletionTarget => ({
      ...target,
      discard: [...(target.discard ?? []), boundaryId],
    });
    return {
      return: replace(targets.return),
      throw: replace(targets.throw),
      exception: replace(targets.exception),
      ...(targets.break === undefined ? {} : { break: replace(targets.break) }),
      ...(targets.continue === undefined ? {} : { continue: replace(targets.continue) }),
    };
  }

  #throughCleanup(
    region: ExceptionRegion,
    source: ts.Block,
    entry: Endpoint,
    exit: Endpoint,
    completionKind: Cleanup['completionKind'],
    destination: CompletionTarget,
  ): CompletionTarget {
    const cleanup = {
      boundaryId: region.id,
      completionKind,
      token: CanonicalIdentity.sha256(
        CanonicalIdentity.tuple([
          region.id,
          completionKind,
          destination.kind,
          destination.to,
          destination.cleanup?.token ?? null,
        ]),
      ),
    };
    const next =
      destination.cleanup === undefined
        ? destination.to
        : this.#point(region.id, 'resume', source, cleanup.token);
    this.#link(exit, next, 'finally-resume', source, {
      cleanup,
      ...(destination.cleanup === undefined && destination.discard !== undefined
        ? { discard: destination.discard }
        : {}),
    });
    if (destination.cleanup !== undefined) this.#transfer(next, destination, source);
    return { kind: 'finally-enter', to: entry, cleanup };
  }

  #transfer(source: Endpoint, target: CompletionTarget, evidence: ts.Node): void {
    this.#link(source, target.to, target.kind, evidence, {
      ...(target.cleanup === undefined ? {} : { cleanup: target.cleanup }),
      ...(target.discard === undefined ? {} : { discard: target.discard }),
    });
  }

  #selection(statement: ts.SwitchStatement, next: Endpoint, outer: CompletionTargets): Endpoint {
    const selection = this.#input.switches.get(statement);
    if (selection === undefined) throw new Error('Checked switch has no canonical region.');
    const dispatch = this.#point(selection.id, 'dispatch', statement.expression);
    const clauses = statement.caseBlock.clauses.map((clause, index) => {
      const region = selection.branches[index];
      if (region === undefined) throw new Error('Checked case has no canonical region.');
      return { clause, entry: this.#point(region, 'entry', clause) };
    });
    let continuation = next;
    for (const { clause, entry } of clauses.toReversed()) {
      const body = this.#sequence(clause.statements, continuation, {
        ...outer,
        break: { kind: 'break', to: next },
      });
      this.#link(entry, body, 'normal', clause);
      continuation = entry;
    }
    // Supported case tests are distinct literals. Restrict dispatch only, so
    // fall-through between the selected case and following clauses stays intact.
    const value = this.#value(statement.expression).primitive;
    const match =
      value &&
      clauses.find(
        ({ clause }) =>
          ts.isCaseClause(clause) &&
          TypeScriptExpressionValue.of(clause.expression).primitive?.value === value.value,
      );
    for (const { clause, entry } of clauses) {
      if (value && (match ? match.entry !== entry : !ts.isDefaultClause(clause))) continue;
      if (ts.isDefaultClause(clause)) this.#link(dispatch, entry, 'default', clause);
      else
        this.#link(dispatch, entry, 'case', clause.expression, {
          caseExpression: clause.expression.getText(),
        });
    }
    if (!match && !clauses.some(({ clause }) => ts.isDefaultClause(clause)))
      this.#link(dispatch, next, 'case-unmatched', statement.expression);
    return this.#expression(statement.expression, dispatch, outer);
  }

  #branch(
    statement: ts.Statement,
    region: RecordId<typeof RecordKinds.BranchRegion> | undefined,
    next: Endpoint,
    targets: CompletionTargets,
  ): Endpoint {
    if (region === undefined) throw new Error('Checked branch has no canonical region.');
    const entry = this.#point(region, 'entry', statement);
    const body = this.#statement(statement, next, targets);
    this.#link(entry, body, 'normal', statement);
    return entry;
  }

  #test(statement: ts.Statement): TestRegion {
    const test = this.#input.tests.get(statement);
    if (test === undefined) throw new Error('Checked guard has no canonical region.');
    return test;
  }

  #point(
    regionId: Region,
    pointKind: Record_ControlPoint['pointKind'],
    source: ts.Node,
    discriminator?: string,
  ): RecordId<typeof RecordKinds.ControlPoint> {
    const identity = {
      policy: 'synthetic-control' as const,
      key: CanonicalIdentity.tuple(
        pointKind === 'test'
          ? [regionId, pointKind, this.#input.source(source)]
          : discriminator === undefined
            ? [regionId, pointKind]
            : [regionId, pointKind, discriminator],
      ),
    };
    const id = CanonicalIdentity.recordId<typeof RecordKinds.ControlPoint>(
      this.#input.origin,
      identity,
    );
    this.#input.knowledge.establish({
      id,
      kind: RecordKinds.ControlPoint,
      identity,
      evidenceIds: [this.#input.source(source)],
      regionId,
      ownerId: this.#input.owner,
      pointKind,
    });
    return id;
  }

  #firstSource(start: Endpoint): ts.Node {
    return this.#transfers.get(start)?.[0]?.source ?? this.#body;
  }

  #link(
    from: Endpoint,
    to: Endpoint,
    kind: StepKind,
    source: ts.Node,
    qualifiers: Pick<PlannedTransfer, 'guard' | 'caseExpression' | 'cleanup' | 'discard'> = {},
  ): void {
    const outgoing = this.#transfers.get(from) ?? [];
    outgoing.push({ from, to, kind, source, ...qualifiers });
    this.#transfers.set(from, outgoing);
  }

  #reachable(entry: Endpoint): void {
    const visited = new Set<string>();
    const pending: { readonly from: Endpoint; readonly completions: readonly Cleanup[] }[] = [
      { from: entry, completions: [] },
    ];
    for (const { from, completions } of pending) {
      const key = CanonicalIdentity.tuple([from, ...completions.map(({ token }) => token)]);
      if (visited.has(key)) continue;
      visited.add(key);
      for (const transfer of this.#transfers.get(from) ?? []) {
        let next = completions;
        if (transfer.kind === 'finally-enter' && transfer.cleanup !== undefined) {
          next = [...completions, transfer.cleanup];
        } else if (transfer.kind === 'finally-resume') {
          if (completions.at(-1)?.token !== transfer.cleanup?.token) continue;
          next = completions.slice(0, -1);
        }
        if (transfer.discard !== undefined)
          next = next.filter(({ boundaryId }) => !transfer.discard?.includes(boundaryId));
        this.#establishTransfer(transfer);
        pending.push({ from: transfer.to, completions: next });
      }
    }
  }

  #establishTransfer({
    from,
    to,
    kind,
    source,
    guard,
    caseExpression,
    cleanup,
  }: PlannedTransfer): void {
    const identity = {
      policy: 'synthetic-control' as const,
      key: CanonicalIdentity.tuple(
        cleanup === undefined
          ? [this.#input.owner, from, to, kind]
          : [this.#input.owner, from, to, kind, cleanup.token],
      ),
    };
    this.#input.knowledge.establish({
      kind: RecordKinds.ControlFlowTransition,
      id: CanonicalIdentity.recordId<typeof RecordKinds.ControlFlowTransition>(
        this.#input.origin,
        identity,
      ),
      identity,
      evidenceIds: [this.#input.source(source)],
      ownerId: this.#input.owner,
      sourceId: from,
      targetId: to,
      transitionKind: kind,
      ...(guard === undefined ? {} : { guardId: guard }),
      ...(caseExpression === undefined ? {} : { caseExpression }),
      ...(cleanup === undefined ? {} : { cleanup }),
    });
  }
}
