import ts from 'typescript';
import { TypeScriptRuntimeExpression } from '../../application/typescript-runtime-expression';
import {
  TypeScriptValueReferences,
  type DeclarationIdentity,
  type MemberAccess,
} from './typescript-value-references';

interface Use {
  readonly value: ts.Expression;
  readonly storedDepth: number;
}

type Boundary =
  | { readonly kind: 'storage' }
  | {
      readonly kind: 'instance';
      readonly owner: ts.ClassDeclaration;
      readonly unchanged: (member: ts.Symbol, key: string) => boolean;
    };

/** Checks whether an allocation can reach a write whose receiver origin is unknown. */
export class TypeScriptAllocationUses {
  static readonly #maxUses = 64;
  readonly #references: TypeScriptValueReferences;
  readonly #sourceUses = new Map<
    ts.SourceFile,
    ReadonlyMap<DeclarationIdentity, readonly ts.Identifier[]>
  >();
  readonly #closed = new WeakMap<ts.NewExpression, boolean>();
  readonly #closedStorage = new WeakMap<
    ts.ArrayLiteralExpression | ts.ObjectLiteralExpression,
    boolean
  >();
  readonly #trackedStorageUses = new WeakMap<
    ts.Expression,
    { readonly result: ts.CallExpression | undefined }
  >();

  public constructor(references: TypeScriptValueReferences) {
    this.#references = references;
  }

  public isLocal(
    allocation: ts.NewExpression,
    unchanged: (member: ts.Symbol, key: string) => boolean,
  ): boolean {
    const cached = this.#closed.get(allocation);
    if (cached !== undefined) return cached;
    const construction = TypeScriptRuntimeExpression.unwrap(allocation.expression);
    const owner = this.#references.symbol(construction)?.valueDeclaration;
    const result =
      owner !== undefined &&
      ts.isClassDeclaration(owner) &&
      owner.members.every((member) => this.#inertInitialization(member)) &&
      this.#inspectUses(allocation, { kind: 'instance', owner, unchanged });
    this.#closed.set(allocation, result);
    return result;
  }

  public trackStorageUse(operand: ts.Expression, result?: ts.CallExpression): void {
    this.#trackedStorageUses.set(operand, { result });
  }

  public isTrackedStorage(
    storage: ts.ArrayLiteralExpression | ts.ObjectLiteralExpression,
  ): boolean {
    const cached = this.#closedStorage.get(storage);
    if (cached !== undefined) return cached;
    const result = this.#inspectUses(storage, { kind: 'storage' });
    this.#closedStorage.set(storage, result);
    return result;
  }

  #inspectUses(origin: ts.Expression, boundary: Boundary): boolean {
    const pending: Use[] = [{ value: origin, storedDepth: 0 }];
    const visited = new Map<DeclarationIdentity, Set<number>>();
    for (let index = 0; index < pending.length; index += 1) {
      const current = pending[index];
      if (current === undefined || index >= TypeScriptAllocationUses.#maxUses) return false;
      const { storedDepth } = current;
      const value = TypeScriptValueReferences.wrappedUse(current.value);
      const use = value.parent;
      const tracked = boundary.kind === 'storage' ? this.#trackedStorageUses.get(value) : undefined;
      if (tracked !== undefined) {
        const result = tracked.result;
        if (
          result !== undefined &&
          !ts.isExpressionStatement(TypeScriptValueReferences.wrappedUse(result).parent)
        )
          pending.push({ value: result, storedDepth });
        continue;
      }
      if (
        (ts.isPropertyAccessExpression(use) || ts.isElementAccessExpression(use)) &&
        use.expression === value
      ) {
        const key = this.#references.accessKey(use);
        if (key === '__proto__' || key === 'constructor') return false;
        if (storedDepth > 0) pending.push({ value: use, storedDepth: storedDepth - 1 });
        else if (!this.#closedMemberUse(use, key, boundary)) return false;
        continue;
      }
      if (ts.isArrayLiteralExpression(use)) {
        pending.push({ value: use, storedDepth: storedDepth + 1 });
        continue;
      }
      if (
        ((ts.isPropertyAssignment(use) && use.initializer === value) ||
          ts.isShorthandPropertyAssignment(use)) &&
        ts.isObjectLiteralExpression(use.parent)
      ) {
        pending.push({ value: use.parent, storedDepth: storedDepth + 1 });
        continue;
      }
      if (
        !ts.isVariableDeclaration(use) ||
        use.initializer !== value ||
        !ts.isIdentifier(use.name) ||
        !ts.isVariableDeclarationList(use.parent) ||
        (use.parent.flags & ts.NodeFlags.Const) === 0 ||
        (ts.isVariableStatement(use.parent.parent) &&
          use.parent.parent.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword))
      )
        return false;
      const symbol = this.#references.symbol(use.name);
      if (symbol === undefined) return false;
      const identity = this.#references.identity(symbol);
      const depths = visited.get(identity) ?? new Set<number>();
      if (depths.has(storedDepth)) continue;
      depths.add(storedDepth);
      visited.set(identity, depths);
      const references = this.#uses(use.getSourceFile()).get(identity) ?? [];
      if (pending.length + references.length > TypeScriptAllocationUses.#maxUses) return false;
      for (const reference of references) pending.push({ value: reference, storedDepth });
    }
    return true;
  }

  #closedMemberUse(access: MemberAccess, key: string | undefined, boundary: Boundary): boolean {
    const value = TypeScriptValueReferences.wrappedUse(access);
    const use = value.parent;
    const invoked =
      (ts.isCallExpression(use) || ts.isNewExpression(use)) && use.expression === value;
    if (boundary.kind === 'storage') return !invoked;
    if (key === undefined) return false;
    const member = this.#references.symbol(access);
    if (invoked) {
      const method = member?.valueDeclaration;
      if (
        member === undefined ||
        method === undefined ||
        !ts.isMethodDeclaration(method) ||
        method.parent !== boundary.owner ||
        method.body === undefined ||
        !boundary.unchanged(member, key) ||
        !method.parameters.every(this.#plainParameter)
      )
        return false;
      // A call must be unable to expose its receiver even when its result is ignored.
      const [statement] = method.body.statements;
      if (statement === undefined) return true;
      if (method.body.statements.length !== 1 || !ts.isReturnStatement(statement)) return false;
      const returned = statement.expression;
      if (returned === undefined || this.#literal(returned)) return true;
      const name = TypeScriptRuntimeExpression.unwrap(returned);
      if (!ts.isIdentifier(name)) return false;
      const definition = this.#references.symbol(name)?.valueDeclaration;
      return method.parameters.some((parameter) => parameter === definition);
    }
    // Ordinary member assignment is accounted for by the write index. Accessors
    // and value reads are unconfirmed uses of the receiver.
    return (
      ts.isBinaryExpression(use) &&
      use.left === value &&
      use.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      member?.declarations?.some((declaration) => ts.isSetAccessorDeclaration(declaration)) !== true
    );
  }

  #inertInitialization(member: ts.ClassElement): boolean {
    if (ts.isClassStaticBlockDeclaration(member)) return false;
    if (ts.isConstructorDeclaration(member))
      return (
        (member.body === undefined || member.body.statements.length === 0) &&
        member.parameters.every(this.#plainParameter)
      );
    return (
      !ts.isPropertyDeclaration(member) ||
      member.initializer === undefined ||
      this.#literal(member.initializer)
    );
  }

  #plainParameter(parameter: ts.ParameterDeclaration): boolean {
    return (
      ts.isIdentifier(parameter.name) &&
      parameter.initializer === undefined &&
      parameter.dotDotDotToken === undefined
    );
  }

  #literal(value: ts.Expression): boolean {
    const node = TypeScriptRuntimeExpression.unwrap(value);
    return (
      ts.isStringLiteralLike(node) ||
      ts.isNumericLiteral(node) ||
      ts.isBigIntLiteral(node) ||
      node.kind === ts.SyntaxKind.TrueKeyword ||
      node.kind === ts.SyntaxKind.FalseKeyword ||
      node.kind === ts.SyntaxKind.NullKeyword
    );
  }

  #uses(source: ts.SourceFile): ReadonlyMap<DeclarationIdentity, readonly ts.Identifier[]> {
    const cached = this.#sourceUses.get(source);
    if (cached !== undefined) return cached;
    const references = new Map<DeclarationIdentity, ts.Identifier[]>();
    const pending: ts.Node[] = [source];
    while (pending.length > 0) {
      const node = pending.pop();
      if (node === undefined || ts.isTypeNode(node)) continue;
      if (
        ts.isIdentifier(node) &&
        (TypeScriptValueReferences.isValueUse(node) || ts.isExportSpecifier(node.parent))
      ) {
        const symbol = this.#references.symbol(node);
        if (symbol !== undefined) {
          const identity = this.#references.identity(symbol);
          const uses = references.get(identity) ?? [];
          if (uses.length <= TypeScriptAllocationUses.#maxUses) uses.push(node);
          references.set(identity, uses);
        }
      }
      node.forEachChild((child) => {
        pending.push(child);
      });
    }
    this.#sourceUses.set(source, references);
    return references;
  }
}
