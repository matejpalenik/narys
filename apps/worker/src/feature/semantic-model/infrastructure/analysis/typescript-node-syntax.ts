import ts from 'typescript';
import type { NodeSyntax, NodeSyntaxAnalysis } from '@narys/semantic-model/domain/node-syntax';
import type { LocalRange } from '@narys/semantic-model/domain/sir-local-origins';
import { TypeScriptLocalProgram } from './typescript-local-program';

/** Describe only a complete compiler node in the original file, including its lexical scope. */
export class TypeScriptNodeSyntax implements NodeSyntaxAnalysis {
  readonly #files = new Map<string, NonNullable<ReturnType<typeof TypeScriptLocalProgram.open>>>();

  public describe(
    file: string,
    text: string,
    span: LocalRange,
    kind: string,
  ): NodeSyntax | undefined {
    let local = this.#files.get(file);
    if (!local || local.source.text !== text) {
      local = TypeScriptLocalProgram.open(file, text);
      if (!local) return;
      this.#files.set(file, local);
    }
    const { source, program } = local;
    const bytes = Buffer.from(text);
    const start = bytes.subarray(0, span.startByte).toString().length;
    const end = bytes.subarray(0, span.endByteExclusive).toString().length;
    const find = (node: ts.Node): NodeSyntax | undefined => {
      if (node.pos > start || node.end < end) return;
      if (node.end === end && node.getStart(source) === start) {
        const syntax = this.#syntax(node, program);
        if (syntax?.kind === kind) return syntax;
      }
      return ts.forEachChild(node, find);
    };
    return find(source);
  }

  #syntax(node: ts.Node, program: ts.Program): NodeSyntax | undefined {
    if (ts.isIfStatement(node)) {
      const expression = node.expression;
      const op = ts.isBinaryExpression(expression) ? expression.operatorToken.kind : undefined;
      const operator =
        op === ts.SyntaxKind.AmpersandAmpersandToken
          ? 'and'
          : op === ts.SyntaxKind.BarBarToken
            ? 'or'
            : 'single';
      const operands: string[] = [];
      const collect = (e: ts.Expression): void => {
        if (operator !== 'single' && ts.isBinaryExpression(e) && e.operatorToken.kind === op) {
          collect(e.left);
          collect(e.right);
        } else operands.push(e.getText());
      };
      collect(expression);
      const operand =
        ts.isPrefixUnaryExpression(expression) &&
        expression.operator === ts.SyntaxKind.ExclamationToken
          ? expression.operand
          : undefined;
      const check =
        operand && ts.isCallExpression(operand) && !ts.isCallChain(operand)
          ? operand.expression
          : operand;
      const negatedCheck =
        check &&
        (ts.isIdentifier(check) ||
          (ts.isPropertyAccessExpression(check) && !ts.isPropertyAccessChain(check)))
          ? check.getText()
          : undefined;
      return {
        kind: 'Decision',
        expression: expression.getText(),
        operator,
        operands,
        ...(negatedCheck && { negatedCheck }),
      };
    }
    if (ts.isSwitchStatement(node))
      return { kind: 'MultiWaySelection', subject: node.expression.getText() };
    if (ts.isForOfStatement(node) && ts.isVariableDeclarationList(node.initializer)) {
      const binding = node.initializer.declarations[0]?.name;
      if (binding && ts.isIdentifier(binding))
        return { kind: 'CollectionIteration', binding: binding.text };
    }
    if (ts.isContinueStatement(node) || ts.isBreakStatement(node)) {
      return {
        kind: ts.isContinueStatement(node) ? 'Continue' : 'Break',
        ...(node.label && { label: node.label.text }),
      };
    }
    if (ts.isThrowStatement(node)) {
      const value = node.expression;
      return {
        kind: 'Throw',
        ...(ts.isNewExpression(value) &&
          ts.isIdentifier(value.expression) && { constructorName: value.expression.text }),
      };
    }
    if (ts.isReturnStatement(node)) return this.#result(node.expression, program);
    if (ts.isCallExpression(node) && !ts.isCallChain(node))
      return {
        kind: 'CallSite',
        callee: node.expression.getText(),
        arguments: node.arguments.length,
      };
    if (ts.isVariableDeclaration(node) && node.initializer) {
      const { name, initializer } = node;
      if (ts.isObjectBindingPattern(name) && name.elements.length === 1) {
        const first = name.elements[0];
        if (first && !first.dotDotDotToken && !first.propertyName && ts.isIdentifier(first.name))
          return { kind: 'Assignment', operation: 'extract', name: first.name.text };
      }
      if (!ts.isIdentifier(name)) return;
      const value = ts.isAwaitExpression(initializer) ? initializer.expression : initializer;
      return {
        kind: 'Assignment',
        operation: 'initialize',
        name: name.text,
        ...(ts.isCallExpression(value) &&
          !ts.isCallChain(value) && { callee: value.expression.getText() }),
      };
    }
    if (
      (ts.isPostfixUnaryExpression(node) || ts.isPrefixUnaryExpression(node)) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken ||
        node.operator === ts.SyntaxKind.MinusMinusToken)
    ) {
      return {
        kind: 'Assignment',
        operation: node.operator === ts.SyntaxKind.PlusPlusToken ? 'increment' : 'decrement',
        name: node.operand.getText(),
      };
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      return { kind: 'Assignment', operation: 'assign', name: node.left.getText() };
    }
    return;
  }

  #result(value: ts.Expression | undefined, program: ts.Program): NodeSyntax {
    if (!value) return { kind: 'Return', result: 'empty', value: '' };
    if (ts.isStringLiteral(value) && /^[a-zA-Z][a-zA-Z -]{0,20}$/u.test(value.text))
      return { kind: 'Return', result: 'literal', value: value.text };
    if (ts.isIdentifier(value)) return { kind: 'Return', result: 'name', value: value.text };
    if (ts.isConditionalExpression(value))
      return { kind: 'Return', result: 'conditional', value: '' };
    if (
      ts.isBinaryExpression(value) &&
      (value.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        value.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken)
    )
      return { kind: 'Return', result: 'comparison', value: '' };
    if (ts.isObjectLiteralExpression(value) && value.properties.length > 0) {
      const fields = value.properties.flatMap((p) =>
        (ts.isShorthandPropertyAssignment(p) || ts.isPropertyAssignment(p)) &&
        ts.isIdentifier(p.name)
          ? [p.name.text]
          : [],
      );
      if (fields.length === value.properties.length)
        return { kind: 'Return', result: 'fields', value: fields.join(',') };
    }
    if (ts.isCallExpression(value) || ts.isNewExpression(value)) {
      const callee = value.expression;
      const response = ts.isNewExpression(value)
        ? callee
        : !ts.isCallChain(value) &&
            ts.isPropertyAccessExpression(callee) &&
            callee.name.text === 'json'
          ? callee.expression
          : undefined;
      const options = value.arguments?.[1];
      const standard =
        response &&
        ts.isIdentifier(response) &&
        response.text === 'Response' &&
        !program.getTypeChecker().getSymbolAtLocation(response);
      if (standard && ts.isCallExpression(value) && value.arguments.length === 1)
        return { kind: 'Return', result: 'json', value: '' };
      if (
        standard &&
        options &&
        ts.isObjectLiteralExpression(options) &&
        value.arguments?.length === 2 &&
        value.arguments[0] &&
        !ts.isSpreadElement(value.arguments[0])
      ) {
        const [status] = options.properties;
        if (
          options.properties.length === 1 &&
          status &&
          ts.isPropertyAssignment(status) &&
          ts.isIdentifier(status.name) &&
          status.name.text === 'status' &&
          ts.isNumericLiteral(status.initializer) &&
          /^[2-5][0-9]{2}$/u.test(status.initializer.getText())
        )
          return { kind: 'Return', result: 'status', value: status.initializer.text };
      }
      if (ts.isCallExpression(value) && !ts.isCallChain(value))
        return { kind: 'Return', result: 'call', value: callee.getText() };
    }
    return { kind: 'Return', result: 'value', value: '' };
  }
}
