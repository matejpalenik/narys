import ts from 'typescript';

type Callable =
  ts.FunctionDeclaration | ts.MethodDeclaration | ts.ArrowFunction | ts.FunctionExpression;

/** A first-party function or module with the receiver binding used at its invocation. */
export interface SourceFrame {
  readonly body: Callable | ts.SourceFile;
  readonly receiver?: SourceValue;
  readonly caller?: SourceCall;
}

/** A source expression and the frame needed to resolve its value. */
export interface SourceValue {
  readonly expression: ts.Expression;
  readonly frame?: SourceFrame | undefined;
}

/** A call expression paired with its source frame. */
export interface SourceCall {
  readonly node: ts.CallExpression;
  readonly frame: SourceFrame;
}

function isCallable(node: ts.Node): node is Callable {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node)
  );
}

/** Follows explicit first-party callable and constructor bindings in the scoped compiler program. */
export class OnboardingProgram {
  private readonly variableValues = new WeakMap<ts.VariableDeclaration, ts.Expression | null>();

  constructor(
    readonly checker: ts.TypeChecker,
    readonly files: readonly ts.SourceFile[],
    private readonly base: string,
  ) {}

  path(node: ts.Node): string {
    return node.getSourceFile().fileName.slice(this.base.length + 1);
  }

  /** Resolves basic constant guards without evaluating repository code. */
  truth(condition: ts.Expression, depth = 0): boolean | undefined {
    if (depth >= 8) return undefined;
    const node = this.access({ expression: condition }, 0, false).expression;
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (node.kind === ts.SyntaxKind.FalseKeyword || node.kind === ts.SyntaxKind.NullKeyword)
      return false;
    if (ts.isStringLiteralLike(node)) return node.text.length > 0;
    if (ts.isNumericLiteral(node)) return Number(node.text) !== 0;
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
      const truth = this.truth(node.operand, depth + 1);
      return truth === undefined ? undefined : !truth;
    }
    return undefined;
  }

  /** Visits possible paths through the current body, stopping at nested functions and exits. */
  reachableNodes<T extends ts.Node>(body: ts.Node, guard: (node: ts.Node) => node is T): T[] {
    const found: T[] = [];
    const visit = (node: ts.Node): boolean => {
      if (ts.isFunctionLike(node) || ts.isTypeNode(node)) return true;
      if (guard(node)) found.push(node);
      if (ts.isBlock(node) || ts.isSourceFile(node)) return node.statements.every(visit);
      if (ts.isIfStatement(node) || ts.isConditionalExpression(node)) {
        const condition = ts.isIfStatement(node) ? node.expression : node.condition;
        visit(condition);
        const truth = this.truth(condition);
        const yes = ts.isIfStatement(node) ? node.thenStatement : node.whenTrue;
        const no = ts.isIfStatement(node) ? node.elseStatement : node.whenFalse;
        const afterYes = truth !== false && visit(yes);
        const afterNo = truth !== true && (!no || visit(no));
        return afterYes || afterNo;
      }
      if (ts.isBinaryExpression(node)) {
        const operator = node.operatorToken.kind;
        if (
          operator === ts.SyntaxKind.AmpersandAmpersandToken ||
          operator === ts.SyntaxKind.BarBarToken
        ) {
          visit(node.left);
          const truth = this.truth(node.left);
          if (truth === undefined || truth === (operator === ts.SyntaxKind.AmpersandAmpersandToken))
            visit(node.right);
          return true;
        }
      }
      if (ts.isTryStatement(node)) {
        const afterTry = visit(node.tryBlock);
        const afterCatch = node.catchClause !== undefined && visit(node.catchClause.block);
        const afterFinally = !node.finallyBlock || visit(node.finallyBlock);
        return afterFinally && (afterTry || afterCatch);
      }
      if (ts.isWhileStatement(node) || ts.isForStatement(node)) {
        const condition = ts.isWhileStatement(node) ? node.expression : node.condition;
        if (condition && this.truth(condition) === false) {
          if (ts.isForStatement(node) && node.initializer) visit(node.initializer);
          visit(condition);
          return true;
        }
      }
      ts.forEachChild(node, (child) => {
        visit(child);
      });
      return (
        !ts.isReturnStatement(node) &&
        !ts.isThrowStatement(node) &&
        !ts.isBreakStatement(node) &&
        !ts.isContinueStatement(node)
      );
    };
    visit(body);
    return found;
  }

  nodes<T extends ts.Node>(
    node: ts.Node,
    guard: (node: ts.Node) => node is T,
    stop?: (node: ts.Node) => boolean,
  ): T[] {
    const found: T[] = [];
    function visit(child: ts.Node) {
      if (stop?.(child) || ts.isTypeNode(child)) return;
      if (guard(child)) found.push(child);
      ts.forEachChild(child, visit);
    }
    visit(node);
    return found;
  }

  declaration(node: ts.Node): ts.Declaration | undefined {
    const symbol =
      ts.isShorthandPropertyAssignment(node.parent) && node === node.parent.name
        ? this.checker.getShorthandAssignmentValueSymbol(node.parent)
        : this.checker.getSymbolAtLocation(node);
    if (!symbol) return undefined;
    if ((symbol.flags & ts.SymbolFlags.Alias) === 0) return symbol.valueDeclaration;
    const alias = symbol.declarations?.[0];
    if (!alias || (!ts.isImportSpecifier(alias) && !ts.isImportClause(alias))) return undefined;
    const clause = ts.isImportSpecifier(alias) ? alias.parent.parent : alias;
    if (clause.isTypeOnly || (ts.isImportSpecifier(alias) && alias.isTypeOnly)) return undefined;
    return this.checker.getAliasedSymbol(symbol).valueDeclaration;
  }

  imported(node: ts.Node, moduleId: string, exported: string): boolean {
    const alias = this.checker.getSymbolAtLocation(node)?.declarations?.[0];
    if (!alias) return false;
    const spec = ts.isImportSpecifier(alias) ? alias : undefined;
    const clause = spec ? spec.parent.parent : ts.isImportClause(alias) ? alias : undefined;
    return (
      !!clause &&
      !clause.isTypeOnly &&
      !spec?.isTypeOnly &&
      ts.isStringLiteral(clause.parent.moduleSpecifier) &&
      clause.parent.moduleSpecifier.text === moduleId &&
      (spec ? (spec.propertyName ?? spec.name).text : 'default') === exported
    );
  }

  property(object: ts.ObjectLiteralExpression, key: string): ts.Expression | undefined {
    if (object.properties.some(ts.isSpreadAssignment)) return undefined;
    const hits = object.properties.filter(
      (entry) =>
        entry.name &&
        (ts.isIdentifier(entry.name) || ts.isStringLiteral(entry.name)) &&
        entry.name.text === key,
    );
    const entry = hits.length === 1 ? hits[0] : undefined;
    if (entry && ts.isPropertyAssignment(entry)) return entry.initializer;
    return entry && ts.isShorthandPropertyAssignment(entry) ? entry.name : undefined;
  }

  access(value: SourceValue, depth = 0, followReturns = true): SourceValue {
    if (depth >= 16) return value;
    const { expression, frame } = value;
    const trace = (node: ts.Expression, owner = frame) =>
      this.access({ expression: node, frame: owner }, depth + 1, followReturns);
    if (ts.isParenthesizedExpression(expression) || ts.isAwaitExpression(expression))
      return trace(expression.expression);
    if (ts.isIdentifier(expression)) {
      const declaration = this.declaration(expression);
      if (declaration && ts.isVariableDeclaration(declaration)) {
        const assignment = this.variableValue(declaration);
        if (assignment) return trace(assignment);
      }
      if (
        declaration &&
        ts.isBindingElement(declaration) &&
        !declaration.initializer &&
        !declaration.dotDotDotToken &&
        ts.isObjectBindingPattern(declaration.parent) &&
        ts.isVariableDeclaration(declaration.parent.parent) &&
        declaration.parent.parent.initializer
      ) {
        const name = declaration.propertyName ?? declaration.name;
        const object = trace(declaration.parent.parent.initializer);
        if (ts.isIdentifier(name) && ts.isObjectLiteralExpression(object.expression)) {
          const selected = this.property(object.expression, name.text);
          if (selected) return trace(selected, object.frame);
        }
      }
    }
    if (ts.isPropertyAccessExpression(expression)) {
      const selected = this.member(
        { expression: expression.expression, frame },
        expression.name.text,
        depth + 1,
        followReturns,
      );
      if (selected) return this.access(selected, depth + 1, followReturns);
    }
    if (followReturns && ts.isCallExpression(expression) && frame) {
      const next = this.target({ node: expression, frame }, depth + 1);
      if (next && !ts.isSourceFile(next.body) && next.body.body) {
        const body = next.body.body;
        if (!ts.isBlock(body)) return trace(body, next);
        const returns = this.nodes(body, ts.isReturnStatement, isCallable);
        const returned = returns.length === 1 ? returns[0]?.expression : undefined;
        if (returned) return trace(returned, next);
      }
    }
    return value;
  }

  private variableValue(declaration: ts.VariableDeclaration): ts.Expression | undefined {
    if (!ts.isIdentifier(declaration.name)) return undefined;
    const cached = this.variableValues.get(declaration);
    if (cached !== undefined) return cached ?? undefined;
    const assigns = this.nodes(declaration.getSourceFile(), ts.isBinaryExpression).filter(
      (node) =>
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(node.left) &&
        this.declaration(node.left) === declaration,
    );
    const value =
      assigns.length === 0
        ? declaration.initializer
        : assigns.length === 1 && !declaration.initializer
          ? assigns[0]?.right
          : undefined;
    this.variableValues.set(declaration, value ?? null);
    return value;
  }

  member(
    value: SourceValue,
    key: string,
    depth = 0,
    followReturns = true,
  ): SourceValue | undefined {
    if (depth >= 16) return undefined;
    const resolved = this.access(value, depth + 1, followReturns);
    const { expression, frame } = resolved;
    if (ts.isObjectLiteralExpression(expression)) {
      const expressionValue = this.property(expression, key);
      return expressionValue && { expression: expressionValue, frame };
    }
    const receiver = expression.kind === ts.SyntaxKind.ThisKeyword ? frame?.receiver : resolved;
    if (!receiver || !ts.isNewExpression(receiver.expression)) return undefined;
    const allocated = receiver.expression;
    const owner = this.declaration(allocated.expression);
    if (
      !owner ||
      !ts.isClassDeclaration(owner) ||
      owner.heritageClauses?.some(({ token }) => token === ts.SyntaxKind.ExtendsKeyword)
    )
      return undefined;
    const constructor = owner.members.find(ts.isConstructorDeclaration);
    const writes = this.nodes(owner, ts.isBinaryExpression).filter(
      (node) =>
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(node.left) &&
        node.left.expression.kind === ts.SyntaxKind.ThisKeyword &&
        node.left.name.text === key,
    );
    if (writes.length > 0) return undefined;
    const position = constructor?.parameters.findIndex(
      (parameter) =>
        ts.isIdentifier(parameter.name) &&
        parameter.name.text === key &&
        parameter.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ReadonlyKeyword),
    );
    const argument =
      position !== undefined && position >= 0 ? allocated.arguments?.[position] : undefined;
    return argument && { expression: argument, frame: receiver.frame };
  }

  target(call: SourceCall, depth = 0): SourceFrame | undefined {
    if (depth >= 16) return undefined;
    const callee = call.node.expression;
    if (ts.isIdentifier(callee)) {
      const declaration = this.declaration(callee);
      if (declaration && isCallable(declaration) && declaration.body)
        return { body: declaration, caller: call };
      return undefined;
    }
    if (!ts.isPropertyAccessExpression(callee)) return undefined;
    const callback = this.member(
      { expression: callee.expression, frame: call.frame },
      callee.name.text,
      depth + 1,
    );
    if (
      callback &&
      (ts.isArrowFunction(callback.expression) || ts.isFunctionExpression(callback.expression))
    )
      return { body: callback.expression, caller: call };
    const raw = this.access({ expression: callee.expression, frame: call.frame }, depth + 1);
    const receiver = raw.expression.kind === ts.SyntaxKind.ThisKeyword ? call.frame.receiver : raw;
    if (!receiver) return undefined;
    const expr = receiver.expression;
    const isInstance = ts.isNewExpression(expr);
    const owner = this.declaration(isInstance ? expr.expression : expr);
    if (
      !owner ||
      !ts.isClassDeclaration(owner) ||
      owner.heritageClauses?.some(({ token }) => token === ts.SyntaxKind.ExtendsKeyword) ||
      (ts.canHaveDecorators(owner) && ts.getDecorators(owner)?.length)
    )
      return undefined;
    const matches = owner.members.filter(
      (member) =>
        ts.isMethodDeclaration(member) &&
        ts.isIdentifier(member.name) &&
        member.name.text === callee.name.text &&
        !!member.body &&
        (member.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.StaticKeyword) ?? false) !==
          isInstance,
    );
    const method = matches.length === 1 ? matches[0] : undefined;
    if (!method || !ts.isMethodDeclaration(method)) return undefined;
    return { body: method, caller: call, ...(isInstance && { receiver }) };
  }

  /** Traces a value through explicit positional arguments and constant aliases. */
  argument(value: SourceValue): SourceValue {
    let resolved = this.access(value, 0, false);
    for (let depth = 0; depth < 16; depth++) {
      const { expression, frame } = resolved;
      if (!frame?.caller || ts.isSourceFile(frame.body) || !ts.isIdentifier(expression)) break;
      const declaration = this.declaration(expression);
      if (!declaration || !ts.isParameter(declaration) || declaration.dotDotDotToken) break;
      const index = frame.body.parameters.findIndex((parameter) => parameter === declaration);
      if (index < 0 || frame.caller.node.arguments.some(ts.isSpreadElement)) break;
      const argument = frame.caller.node.arguments[index];
      if (!argument) break;
      resolved = this.access({ expression: argument, frame: frame.caller.frame }, 0, false);
    }
    return resolved;
  }

  calls(frame: SourceFrame): SourceCall[] {
    const body = ts.isSourceFile(frame.body) ? frame.body : frame.body.body;
    return body
      ? this.reachableNodes(body, ts.isCallExpression).map((node) => ({ node, frame }))
      : [];
  }

  /** Visits the bounded reachable call graph, keeping instance bindings with each call. */
  trace(entries: readonly SourceCall[]): readonly (readonly SourceCall[])[] {
    const paths: SourceCall[][] = [];
    const queue: { path: SourceCall[]; frame: SourceFrame }[] = [];
    const collect = (calls: readonly SourceCall[], prefix: readonly SourceCall[]) => {
      for (const call of calls) {
        if (paths.length >= 4096) break;
        const path = [...prefix, call];
        paths.push(path);
        if (path.length >= 9 || queue.length >= 256) continue;
        const frame = this.target(call);
        if (frame && !path.some((entry) => entry.frame.body === frame.body)) {
          queue.push({ path, frame });
        }
      }
    };
    collect(entries, []);
    for (const { path, frame } of queue) {
      if (paths.length >= 4096) break;
      collect(this.calls(frame), path);
    }
    return paths;
  }
}
