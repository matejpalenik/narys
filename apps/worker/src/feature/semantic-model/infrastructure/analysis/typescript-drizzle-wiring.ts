import ts from 'typescript';
import type { TypeScriptDrizzleSyntax } from './typescript-drizzle-syntax';

export interface DrizzleStoreCall {
  readonly entry: ts.CallExpression;
  readonly method: ts.MethodDeclaration;
  readonly invocation: ts.CallExpression;
  readonly construction: ts.NewExpression;
}

/** Establishes a particular store method through a verified constructor dependency. */
export class TypeScriptDrizzleWiring {
  readonly #syntax: TypeScriptDrizzleSyntax;

  public constructor(syntax: TypeScriptDrizzleSyntax) {
    this.#syntax = syntax;
  }

  public calls(
    entry: ts.CallExpression,
    storeMethod: ts.MethodDeclaration,
  ): readonly DrizzleStoreCall[] {
    if (!ts.isPropertyAccessExpression(entry.expression) || !ts.isIdentifier(storeMethod.name))
      return [];
    const receiver = entry.expression.expression;
    const worker = ts.isIdentifier(receiver)
      ? this.#syntax.precedingConst(entry, receiver.text)
      : receiver;
    if (worker === undefined || !ts.isNewExpression(worker) || !ts.isIdentifier(worker.expression))
      return [];
    const workerClass = this.#syntax.classNamed(worker.expression);
    const entryName = entry.expression.name.text;
    const methods =
      workerClass?.members
        .filter(ts.isMethodDeclaration)
        .filter(({ name }) => this.#syntax.sameIdentifier(name, entryName)) ?? [];
    const [method] = methods;
    const constructors = workerClass?.members.filter(ts.isConstructorDeclaration) ?? [];
    const [constructor] = constructors;
    const parameter = constructor?.parameters[0];
    const dependencies = this.#syntax.properties(worker.arguments?.[0]);
    if (
      methods.length !== 1 ||
      method?.body === undefined ||
      constructors.length !== 1 ||
      constructor?.body?.statements.length !== 0 ||
      parameter === undefined ||
      !ts.isIdentifier(parameter.name) ||
      !ts.isParameterPropertyDeclaration(parameter, constructor) ||
      !parameter.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ReadonlyKeyword) ||
      dependencies === undefined
    )
      return [];
    const namespace = parameter.name.text;
    const target = storeMethod.name.text;
    const confirmed: DrizzleStoreCall[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
      if (ts.isCallExpression(node)) {
        const path = this.#syntax.path(node.expression);
        const field = path?.[2];
        const argument = field === undefined ? undefined : dependencies.get(field);
        const store =
          argument !== undefined && ts.isIdentifier(argument)
            ? this.#syntax.precedingConst(argument, argument.text)
            : argument;
        if (
          path?.length === 4 &&
          path[0] === 'this' &&
          path[1] === namespace &&
          path[3] === target &&
          store !== undefined &&
          ts.isNewExpression(store) &&
          ts.isIdentifier(store.expression) &&
          this.#syntax.classNamed(store.expression) === storeMethod.parent &&
          !this.#syntax.unreachable(node)
        )
          confirmed.push({ entry, method, invocation: node, construction: store });
      }
      node.forEachChild(visit);
    };
    visit(method.body);
    return confirmed;
  }

  public guardsBetween(
    first: ts.CallExpression,
    second: ts.CallExpression,
  ): readonly ts.Expression[] {
    let node: ts.Node = second;
    while (!ts.isBlock(node.parent) && !ts.isSourceFile(node.parent)) node = node.parent;
    if (!ts.isBlock(node.parent)) return [];
    return node.parent.statements.flatMap((statement) => {
      if (
        statement.getStart() <= first.getEnd() ||
        statement.getEnd() >= second.getStart() ||
        !ts.isIfStatement(statement) ||
        statement.elseStatement !== undefined
      )
        return [];
      const { thenStatement } = statement;
      const terminal =
        ts.isBlock(thenStatement) && thenStatement.statements.length === 1
          ? thenStatement.statements[0]
          : thenStatement;
      return terminal !== undefined &&
        (ts.isReturnStatement(terminal) || ts.isThrowStatement(terminal))
        ? [statement.expression]
        : [];
    });
  }
}
