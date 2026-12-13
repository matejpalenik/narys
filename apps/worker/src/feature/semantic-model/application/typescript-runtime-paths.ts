import ts from 'typescript';
import { TypeScriptExpressionValue } from './typescript-expression-value';
import { TypeScriptRuntimeExpression } from './typescript-runtime-expression';
import { TypeScriptSourceConstants } from './typescript-source-constants';

export interface RuntimeSpan {
  readonly start: number;
  readonly end: number;
  readonly ownerStart: number | undefined;
}

type Jump = 'break' | 'continue';
type Completion = 'normal' | 'return' | 'throw' | Jump | `${Jump}:${string}`;
type Outcomes = Set<Completion>;
type Loop = ts.WhileStatement | ts.DoStatement | ts.ForStatement;

/** Visits evaluated syntax on supported paths and records the callable that executes each token. */
export class TypeScriptRuntimePaths {
  static readonly #maxDepth = 256;
  static readonly #numberOperators = new Set<ts.SyntaxKind>([
    ts.SyntaxKind.PlusToken,
    ts.SyntaxKind.MinusToken,
    ts.SyntaxKind.AsteriskToken,
    ts.SyntaxKind.AsteriskAsteriskToken,
    ts.SyntaxKind.SlashToken,
    ts.SyntaxKind.PercentToken,
    ts.SyntaxKind.LessThanLessThanToken,
    ts.SyntaxKind.GreaterThanGreaterThanToken,
    ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken,
    ts.SyntaxKind.AmpersandToken,
    ts.SyntaxKind.BarToken,
    ts.SyntaxKind.CaretToken,
  ]);
  readonly #source: ts.SourceFile;
  readonly #constants: TypeScriptSourceConstants;
  readonly #tokens = new Map<number, RuntimeSpan>();
  readonly #invocations: RuntimeSpan[] = [];
  #depth = 0;
  #ownerStart: number | undefined;

  public constructor(source: ts.SourceFile) {
    this.#source = source;
    this.#constants = new TypeScriptSourceConstants(source);
  }

  public collect(): {
    readonly tokens: readonly RuntimeSpan[];
    readonly invocations: readonly RuntimeSpan[];
  } {
    this.#visit(this.#source);
    // Evaluation order can differ from source order, for example in a switch.
    return {
      tokens: [...this.#tokens.values()].sort((a, b) => a.start - b.start),
      invocations: this.#invocations,
    };
  }

  #visit(node: ts.Node, labels: readonly string[] = []): Outcomes {
    if (this.#depth >= TypeScriptRuntimePaths.#maxDepth) return new Set();
    this.#depth += 1;
    try {
      return this.#evaluate(node, labels);
    } finally {
      this.#depth -= 1;
    }
  }

  #evaluate(node: ts.Node, labels: readonly string[]): Outcomes {
    if (ts.isTypeNode(node) || ts.isTypeParameterDeclaration(node)) return new Set(['normal']);
    if (ts.isToken(node)) {
      if (ts.isExpression(node) || ts.isTemplateLiteralToken(node)) this.#record(node);
      return new Set(['normal']);
    }
    if (ts.isBlock(node) || ts.isSourceFile(node) || ts.isModuleBlock(node))
      return this.#sequence(node.statements);
    if (ts.isClassLike(node)) return this.#class(node);
    if (ts.isFunctionLike(node) && 'body' in node && node.body !== undefined) {
      const outcomes = new Set<Completion>(['normal']);
      const name = node.name;
      if (name !== undefined && ts.isComputedPropertyName(name))
        this.#advance(outcomes, () => this.#visit(name.expression));
      if (outcomes.has('normal')) this.#functionBody(node, node.body);
      return outcomes;
    }
    if (ts.isLabeledStatement(node)) {
      const outcomes = this.#visit(node.statement, [...labels, node.label.text]);
      if (outcomes.delete(`break:${node.label.text}`)) outcomes.add('normal');
      return outcomes;
    }
    if (ts.isIfStatement(node))
      return this.#branch(node.expression, node.thenStatement, node.elseStatement);
    if (ts.isWhileStatement(node) || ts.isDoStatement(node) || ts.isForStatement(node))
      return this.#loop(node, labels);
    if (ts.isForOfStatement(node) || ts.isForInStatement(node)) {
      const outcomes = this.#visit(node.expression);
      const source = TypeScriptRuntimeExpression.unwrap(node.expression);
      // Only a fresh literal guarantees an empty collection. A const array can be mutated.
      if (
        (ts.isArrayLiteralExpression(source) && source.elements.length === 0) ||
        (ts.isForInStatement(node) &&
          ts.isObjectLiteralExpression(source) &&
          source.properties.length === 0) ||
        this.#value(source).primitive?.value === ''
      )
        return outcomes;
      this.#advance(outcomes, () => {
        const body = this.#visit(node.initializer);
        this.#advance(body, () => this.#visit(node.statement));
        this.#consume(body, 'break', labels);
        this.#consume(body, 'continue', labels);
        // Iteration can have no values, or it can throw.
        return body.add('normal').add('throw');
      });
      return outcomes;
    }
    if (ts.isSwitchStatement(node)) return this.#switch(node);
    if (ts.isTryStatement(node)) return this.#try(node);
    if (ts.isConditionalExpression(node))
      return this.#branch(node.condition, node.whenTrue, node.whenFalse);
    if (ts.isOptionalChain(node)) return this.#optionalChain(node);
    if (ts.isBinaryExpression(node)) {
      const gate = TypeScriptExpressionValue.shortCircuit(node.operatorToken.kind);
      if (gate !== undefined) {
        const outcomes = this.#visit(node.left);
        const skip = TypeScriptExpressionValue.skipsRight(this.#value(node.left), gate);
        if (skip !== true && outcomes.has('normal')) {
          this.#advance(outcomes, () => this.#visit(node.right));
          if (skip === undefined) outcomes.add('normal');
        }
        return outcomes;
      }
    }
    if (ts.isReturnStatement(node) || ts.isThrowStatement(node)) {
      const keyword = node.getFirstToken(this.#source);
      if (keyword !== undefined) this.#record(keyword);
      const outcomes =
        node.expression === undefined
          ? new Set<Completion>(['normal'])
          : this.#visit(node.expression);
      if (outcomes.delete('normal')) outcomes.add(ts.isReturnStatement(node) ? 'return' : 'throw');
      return outcomes;
    }
    if (ts.isBreakStatement(node) || ts.isContinueStatement(node)) {
      const keyword = node.getFirstToken(this.#source);
      if (keyword !== undefined) this.#record(keyword);
      const kind = ts.isBreakStatement(node) ? 'break' : 'continue';
      return new Set<Completion>([node.label === undefined ? kind : `${kind}:${node.label.text}`]);
    }
    if (ts.isAwaitExpression(node)) {
      const keyword = node.getFirstToken(this.#source);
      if (keyword !== undefined) this.#record(keyword);
    }
    return this.#ordinary(node);
  }

  #sequence(statements: readonly ts.Statement[]): Outcomes {
    const outcomes = new Set<Completion>(['normal']);
    for (const statement of statements) {
      if (outcomes.has('normal')) this.#advance(outcomes, () => this.#visit(statement));
      // A function declaration can have been called before the sequence stopped.
      else if (ts.isFunctionDeclaration(statement) && statement.body !== undefined)
        this.#visit(statement);
    }
    return outcomes;
  }

  #branch(condition: ts.Expression, consequent: ts.Node, alternate: ts.Node | undefined): Outcomes {
    const outcomes = this.#visit(condition);
    this.#advance(outcomes, () => {
      const truth = this.#value(condition).truth;
      const branches = truth === false ? new Set<Completion>() : this.#visit(consequent);
      if (truth !== true) {
        if (alternate === undefined) branches.add('normal');
        else for (const completion of this.#visit(alternate)) branches.add(completion);
      }
      return branches;
    });
    return outcomes;
  }

  #loop(node: Loop, labels: readonly string[]): Outcomes {
    const postTest = ts.isDoStatement(node);
    const condition = ts.isForStatement(node) ? node.condition : node.expression;
    const setup = new Set<Completion>(['normal']);
    if (ts.isForStatement(node) && node.initializer !== undefined) {
      const initializer = node.initializer;
      this.#advance(setup, () => this.#visit(initializer));
    }
    if (!postTest && condition !== undefined) this.#advance(setup, () => this.#visit(condition));
    const truth = condition === undefined ? true : this.#value(condition).truth;
    if (!postTest && truth === false) return setup;
    this.#advance(setup, () => {
      const outcomes = this.#visit(node.statement);
      const broke = this.#consume(outcomes, 'break', labels);
      const continued = this.#consume(outcomes, 'continue', labels);
      const repeats = outcomes.delete('normal') || continued;
      const next = new Set<Completion>(repeats ? ['normal'] : []);
      if (postTest) this.#advance(next, () => this.#visit(node.expression));
      if (ts.isForStatement(node) && node.incrementor !== undefined) {
        const incrementor = node.incrementor;
        this.#advance(next, () => this.#visit(incrementor));
      }
      const nextIsNormal = next.delete('normal');
      for (const completion of next) outcomes.add(completion);
      if (broke || (truth !== true && (!postTest || nextIsNormal))) outcomes.add('normal');
      return outcomes;
    });
    return setup;
  }

  #switch(node: ts.SwitchStatement): Outcomes {
    const outcomes = this.#visit(node.expression);
    let searching = outcomes.delete('normal');
    const selector = this.#value(node.expression).primitive;
    const seen = new Set<unknown>();
    const entries = new Set<number>();
    let defaultIndex: number | undefined;
    const clauses = node.caseBlock.clauses;
    for (const [index, clause] of clauses.entries()) {
      if (ts.isDefaultClause(clause)) defaultIndex = index;
      else if (searching) {
        const evaluated = this.#visit(clause.expression);
        searching = evaluated.delete('normal');
        for (const completion of evaluated) outcomes.add(completion);
        if (!searching) break;
        const test = this.#value(clause.expression).primitive;
        if (test === undefined) entries.add(index);
        else if (
          !(typeof test.value === 'number' && Number.isNaN(test.value)) &&
          !seen.has(test.value)
        ) {
          if (selector === undefined || selector.value === test.value) entries.add(index);
          if (selector !== undefined && selector.value === test.value) searching = false;
          seen.add(test.value);
        }
      }
    }
    if (searching && defaultIndex !== undefined) entries.add(defaultIndex);
    let fallThrough = false;
    for (const [index, clause] of clauses.entries()) {
      if (!fallThrough && !entries.has(index)) {
        // Case declarations are instantiated at the switch block boundary.
        for (const statement of clause.statements)
          if (ts.isFunctionDeclaration(statement) && statement.body !== undefined)
            this.#visit(statement);
        continue;
      }
      const body = this.#sequence(clause.statements);
      fallThrough = body.delete('normal');
      for (const completion of body) outcomes.add(completion);
    }
    const broke = outcomes.delete('break');
    if (fallThrough || broke || (searching && defaultIndex === undefined)) outcomes.add('normal');
    return outcomes;
  }

  #try(node: ts.TryStatement): Outcomes {
    const outcomes = this.#visit(node.tryBlock);
    const handler = node.catchClause;
    if (handler !== undefined && outcomes.delete('throw')) {
      const caught =
        handler.variableDeclaration === undefined
          ? new Set<Completion>(['normal'])
          : this.#visit(handler.variableDeclaration);
      this.#advance(caught, () => this.#visit(handler.block));
      for (const completion of caught) outcomes.add(completion);
    }
    if (node.finallyBlock === undefined || outcomes.size === 0) return outcomes;
    const final = this.#visit(node.finallyBlock);
    if (final.delete('normal')) for (const completion of outcomes) final.add(completion);
    return final;
  }

  #optionalChain(node: ts.OptionalChain): Outcomes {
    const steps: ts.OptionalChain[] = [node];
    let base = node.expression;
    while (ts.isOptionalChain(base)) {
      if (steps.length >= TypeScriptRuntimePaths.#maxDepth) return new Set();
      steps.push(base);
      base = base.expression;
    }
    const outcomes = this.#visit(base);
    let skipped = false;
    for (const step of steps.reverse()) {
      if (!outcomes.has('normal')) break;
      if ('questionDotToken' in step && step.questionDotToken !== undefined) {
        const nullish = this.#value(step.expression).nullish;
        if (nullish === true) break;
        if (nullish === undefined) skipped = true;
      }
      this.#advance(outcomes, () => {
        if (ts.isNonNullExpression(step)) return new Set(['normal']);
        const evaluated = new Set<Completion>(['normal']);
        if (ts.isCallExpression(step)) {
          for (const arg of step.arguments) this.#advance(evaluated, () => this.#visit(arg));
          if (evaluated.has('normal')) this.#invocations.push(this.#span(step));
        } else {
          const property = ts.isElementAccessExpression(step) ? step.argumentExpression : step.name;
          this.#advance(evaluated, () => this.#visit(property));
        }
        if (evaluated.has('normal')) evaluated.add('throw');
        return evaluated;
      });
    }
    if (skipped) outcomes.add('normal');
    return outcomes;
  }

  #class(node: ts.ClassLikeDeclaration): Outcomes {
    const outcomes = new Set<Completion>(['normal']);
    for (const clause of node.heritageClauses ?? []) {
      if (clause.token !== ts.SyntaxKind.ExtendsKeyword) continue;
      for (const { expression } of clause.types)
        this.#advance(outcomes, () => this.#visit(expression));
    }
    for (const member of node.members) {
      if (member.name !== undefined && ts.isComputedPropertyName(member.name)) {
        const name = member.name;
        this.#advance(outcomes, () => this.#visit(name.expression));
      }
    }
    for (const member of node.members) {
      if (!outcomes.has('normal')) break;
      if (ts.isFunctionLike(member) && 'body' in member && member.body !== undefined)
        this.#functionBody(member, member.body);
      else if (ts.isClassStaticBlockDeclaration(member))
        this.#advance(outcomes, () => this.#visit(member.body));
      else if (
        ts.isPropertyDeclaration(member) &&
        member.initializer !== undefined &&
        member.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.StaticKeyword)
      ) {
        const initializer = member.initializer;
        this.#advance(outcomes, () => this.#visit(initializer));
      }
      // An instance field belongs to construction, not to the class definition.
    }
    return outcomes;
  }

  #functionBody(node: ts.FunctionLikeDeclaration, body: ts.ConciseBody): void {
    const previous = this.#ownerStart;
    this.#ownerStart = body.getStart(this.#source);
    try {
      for (const parameter of node.parameters) this.#visit(parameter);
      this.#visit(body);
    } finally {
      this.#ownerStart = previous;
    }
  }

  #ordinary(node: ts.Node): Outcomes {
    const outcomes = new Set<Completion>(['normal']);
    if (ts.isWithStatement(node)) return new Set();
    if (
      ts.isExpression(node) ||
      ts.isExpressionStatement(node) ||
      ts.isVariableStatement(node) ||
      ts.isVariableDeclarationList(node) ||
      ts.isVariableDeclaration(node) ||
      ts.isBindingElement(node) ||
      ts.isArrayBindingPattern(node) ||
      ts.isObjectBindingPattern(node) ||
      ts.isParameter(node) ||
      ts.isComputedPropertyName(node) ||
      ts.isPropertyAssignment(node) ||
      ts.isShorthandPropertyAssignment(node) ||
      ts.isSpreadAssignment(node) ||
      ts.isTemplateSpan(node) ||
      ts.isExportAssignment(node) ||
      ts.isModuleDeclaration(node) ||
      ts.isEnumDeclaration(node) ||
      ts.isEnumMember(node) ||
      ts.isJsxExpression(node) ||
      ts.isJsxAttributes(node) ||
      ts.isJsxAttribute(node) ||
      ts.isJsxSpreadAttribute(node) ||
      ts.isJsxOpeningElement(node) ||
      ts.isJsxClosingElement(node)
    ) {
      ts.forEachChild(node, (child) => {
        this.#advance(outcomes, () => this.#visit(child));
      });
    }
    if (
      (ts.isPropertyAccessExpression(node) ||
        ts.isElementAccessExpression(node) ||
        ts.isCallExpression(node) ||
        ts.isNewExpression(node)) &&
      this.#value(node.expression).nullish === true
    ) {
      if (outcomes.delete('normal')) outcomes.add('throw');
    } else if (outcomes.has('normal') && this.#mayThrow(node)) outcomes.add('throw');
    // The callee and earlier arguments can be evaluated even when a later argument throws.
    if (outcomes.has('normal') && (ts.isCallExpression(node) || ts.isNewExpression(node)))
      this.#invocations.push(this.#span(node));
    return outcomes;
  }

  #advance(outcomes: Outcomes, next: () => Outcomes): void {
    if (outcomes.delete('normal')) for (const completion of next()) outcomes.add(completion);
  }

  #consume(outcomes: Outcomes, kind: Jump, labels: readonly string[]): boolean {
    let matched = outcomes.delete(kind);
    for (const label of labels) if (outcomes.delete(`${kind}:${label}`)) matched = true;
    return matched;
  }

  #record(token: ts.Node): void {
    const span = this.#span(token);
    if (span.start < span.end) this.#tokens.set(span.start, span);
  }

  #span(node: ts.Node): RuntimeSpan {
    return { start: node.getStart(this.#source), end: node.end, ownerStart: this.#ownerStart };
  }

  #value(expression: ts.Expression): ReturnType<typeof TypeScriptExpressionValue.of> {
    return TypeScriptExpressionValue.of(expression, (reference) =>
      this.#constants.resolve(reference),
    );
  }

  #mayThrow(node: ts.Node): boolean {
    if (ts.isPrefixUnaryExpression(node)) {
      return (
        node.operator !== ts.SyntaxKind.ExclamationToken &&
        this.#value(node).primitive === undefined
      );
    }
    if (ts.isBinaryExpression(node)) {
      const operator = node.operatorToken.kind;
      if (TypeScriptExpressionValue.isNumericComparison(operator))
        return this.#value(node).primitive === undefined;
      if (
        operator === ts.SyntaxKind.CommaToken ||
        operator === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        operator === ts.SyntaxKind.ExclamationEqualsEqualsToken
      )
        return false;
      return (
        !TypeScriptRuntimePaths.#numberOperators.has(operator) ||
        typeof this.#value(node.left).primitive?.value !== 'number' ||
        typeof this.#value(node.right).primitive?.value !== 'number'
      );
    }
    // Calls, member lookup, iteration and coercion can execute unknown code.
    return (
      ts.isCallExpression(node) ||
      ts.isNewExpression(node) ||
      ts.isPropertyAccessExpression(node) ||
      ts.isElementAccessExpression(node) ||
      ts.isAwaitExpression(node) ||
      ts.isYieldExpression(node) ||
      ts.isTaggedTemplateExpression(node) ||
      ts.isTemplateExpression(node) ||
      ts.isSpreadElement(node) ||
      ts.isSpreadAssignment(node) ||
      ts.isArrayBindingPattern(node) ||
      ts.isObjectBindingPattern(node) ||
      ts.isDeleteExpression(node) ||
      ts.isPostfixUnaryExpression(node)
    );
  }
}
