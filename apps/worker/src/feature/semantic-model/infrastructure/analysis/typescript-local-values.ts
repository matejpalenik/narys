import ts from 'typescript';
import type {
  LocalBindingAnalysis,
  LocalDeclaration,
  LocalRange,
  LocalTest,
  LocalWriteRange,
} from '@narys/semantic-model/domain/sir-local-origins';
import { TypeScriptLocalProgram } from './typescript-local-program';
import { TypeScriptLocalTests } from './typescript-local-tests';
import { TypeScriptFlowExpressions } from './typescript-flow-expressions';
import { TypeScriptValueReferences } from './typescript-value-references';

type Reference = {
  name: string;
  field: boolean;
  uses: LocalRange[];
  tests?: LocalTest[];
  declarations: LocalDeclaration[];
};

function base(value: ts.Expression): ts.Identifier | undefined {
  while (
    ts.isPropertyAccessExpression(value) ||
    ts.isParenthesizedExpression(value) ||
    ts.isNonNullExpression(value) ||
    ts.isAsExpression(value)
  )
    value = value.expression;
  return ts.isIdentifier(value) ? value : undefined;
}

function localParent(node: ts.Node) {
  return ts.findAncestor(node.parent, ts.isFunctionLike);
}

/** Only follow a local alias or receiver, never the internals or arguments of a call. */
function upstream(value: ts.Expression) {
  while (ts.isParenthesizedExpression(value) || ts.isAwaitExpression(value))
    value = value.expression;
  if (ts.isCallExpression(value)) {
    return ts.isPropertyAccessExpression(value.expression)
      ? base(value.expression.expression)
      : undefined;
  }
  return base(value);
}

/** Resolve local identifiers in a sealed source file, without loading imports or host files. */
export class TypeScriptLocalValues implements LocalBindingAnalysis {
  public resolve(
    file: string,
    text: string,
    owner: LocalRange,
    target: LocalRange,
    condition?: LocalRange,
  ): readonly Reference[] {
    const local = TypeScriptLocalProgram.open(file, text);
    if (!local) return [];
    const { source, program } = local;
    const range = (node: ts.Node): LocalRange => ({
      startByte: Buffer.byteLength(text.slice(0, node.getStart(source))),
      endByteExclusive: Buffer.byteLength(text.slice(0, node.end)),
    });
    const exact = (node: ts.Node, span: LocalRange) => {
      const loc = range(node);
      return loc.startByte === span.startByte && loc.endByteExclusive === span.endByteExclusive;
    };
    // Prune by the UTF-16 position, then compare the compiler's exact UTF-8 spans.
    const start = Buffer.from(text).subarray(0, target.startByte).toString().length;
    const find = (node: ts.Node): ts.IfStatement | ts.SwitchStatement | undefined => {
      if (node.pos > start || node.end <= start) return;
      if (ts.isSwitchStatement(node) && !condition && exact(node, target)) return node;
      if (
        ts.isIfStatement(node) &&
        condition &&
        exact(node, target) &&
        exact(node.expression, condition)
      )
        return node;
      return ts.forEachChild(node, find);
    };
    const statement = find(source);
    if (!statement) return [];
    const conditionNode = statement.expression;
    const body = localParent(statement);
    if (!body || !exact(body, owner)) return [];
    const binding = new TypeScriptValueReferences(program.getTypeChecker());
    // Only the compiler symbol identifies the storage being changed. A closure
    // can run at a different time, outside the selected callable's flow.
    const writes = new Map<ts.Declaration, LocalWriteRange[] | null>();
    let dynamic = false;
    function withhold(target: ts.Node): void {
      if (ts.isIdentifier(target)) {
        const decl = binding.symbol(target)?.valueDeclaration;
        if (decl && localParent(decl) === body) writes.set(decl, null);
      } else if (!ts.isPropertyAccessExpression(target) && !ts.isElementAccessExpression(target)) {
        ts.forEachChild(target, withhold);
      }
    }
    function scan(node: ts.Node): void {
      if (ts.isCallExpression(node)) {
        const callee = TypeScriptFlowExpressions.unwrap(node.expression);
        if (ts.isIdentifier(callee) && callee.text === 'eval') dynamic = true;
      }
      if (
        (ts.isForOfStatement(node) || ts.isForInStatement(node)) &&
        !ts.isVariableDeclarationList(node.initializer)
      )
        withhold(node.initializer);
      const update =
        (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
        (node.operator === ts.SyntaxKind.PlusPlusToken ||
          node.operator === ts.SyntaxKind.MinusMinusToken);
      const assignment =
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        node.operatorToken.kind <= ts.SyntaxKind.LastAssignment;
      const target = update ? node.operand : assignment ? node.left : undefined;
      if (target && !ts.isIdentifier(target)) withhold(target);
      else if (target) {
        const decl = binding.symbol(target)?.valueDeclaration;
        if (decl && localParent(decl) === body && writes.get(decl) !== null) {
          const kind = update
            ? node.operator === ts.SyntaxKind.PlusPlusToken
              ? 'increment'
              : 'decrement'
            : assignment && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
              ? 'assignment'
              : assignment && TypeScriptFlowExpressions.compoundUpdate(node)
                ? 'compound'
                : undefined;
          if (
            !kind ||
            localParent(node) !== body ||
            (node.pos >= conditionNode.pos && node.end <= conditionNode.end)
          )
            writes.set(decl, null);
          else {
            const sites = writes.get(decl) ?? [];
            sites.push({ ...range(node), kind });
            writes.set(decl, sites);
          }
        }
      }
      ts.forEachChild(node, scan);
    }
    scan(body);
    function trace(id: ts.Identifier): LocalDeclaration[] {
      const result: LocalDeclaration[] = [];
      let current: ts.Identifier | undefined = id;
      const seen = new Set<ts.Declaration>();
      while (current && result.length < 12) {
        const declarations = binding.symbol(current)?.declarations;
        const decl: ts.Declaration | undefined = declarations?.[0];
        if (
          !decl ||
          declarations?.length !== 1 ||
          seen.has(decl) ||
          localParent(decl) !== body ||
          !(ts.isParameter(decl) || ts.isVariableDeclaration(decl)) ||
          !ts.isIdentifier(decl.name)
        )
          break;
        seen.add(decl);
        const sites = !dynamic && result.length === 0 ? writes.get(decl) : undefined;
        const row = { ...range(decl), name: decl.name.text };
        if (ts.isParameter(decl)) {
          result.push({ ...row, kind: 'parameter', ...(sites && { writes: sites }) });
          break;
        }
        if (
          !ts.isVariableDeclarationList(decl.parent) ||
          decl.getStart(source) >= current.getStart(source)
        )
          break;
        const holder = decl.parent.parent;
        if (!(decl.parent.flags & ts.NodeFlags.Const)) {
          result.push({ ...row, kind: 'declaration', ...(sites && { writes: sites }) });
          break;
        }
        if (ts.isForOfStatement(holder)) {
          if (holder.awaitModifier || !ts.findAncestor(current, (n) => n === holder.statement))
            break;
          result.push({
            ...row,
            ...range(holder),
            kind: 'iteration',
            expression: range(holder.expression),
          });
          current = base(holder.expression);
        } else if (decl.initializer && decl.initializer.end <= current.getStart(source)) {
          result.push({
            ...row,
            kind: 'initializer',
            expression: range(decl.initializer),
          });
          current = upstream(decl.initializer);
        } else break;
      }
      return result;
    }
    const refs = new Map<string, Reference>();
    function visit(node: ts.Expression): void {
      if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
        const id = base(node);
        if (!id) return;
        const name = node.getText(source);
        const ref = refs.get(name) ?? {
          name,
          field: ts.isPropertyAccessExpression(node),
          uses: [],
          declarations: trace(id),
        };
        ref.uses.push(range(node));
        refs.set(name, ref);
      } else if (ts.isBinaryExpression(node)) {
        if (node.operatorToken.kind !== ts.SyntaxKind.EqualsToken) visit(node.left);
        visit(node.right);
      } else if (ts.isPrefixUnaryExpression(node)) visit(node.operand);
      else if (
        ts.isTypeOfExpression(node) ||
        ts.isParenthesizedExpression(node) ||
        ts.isNonNullExpression(node)
      )
        visit(node.expression);
      else if (ts.isCallExpression(node)) {
        if (ts.isPropertyAccessExpression(node.expression)) visit(node.expression.expression);
        node.arguments.forEach(visit);
      }
    }
    visit(statement.expression);
    if (!dynamic && ts.isIfStatement(statement)) {
      new TypeScriptLocalTests(program.getTypeChecker()).collect(
        conditionNode,
        range,
        (name, test) => {
          const ref = refs.get(name);
          if (ref) (ref.tests ??= []).push(test);
        },
      );
    }
    return [...refs.values()];
  }
}
