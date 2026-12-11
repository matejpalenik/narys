import ts from 'typescript';
import type {
  TypeScriptDrizzleSyntax,
  DrizzleTable,
  DrizzleTransaction,
} from './typescript-drizzle-syntax';
import { TypeScriptDrizzleWiring } from './typescript-drizzle-wiring';
import type { DrizzleHandoffSites, VerifiedDrizzleClaim } from './typescript-drizzle-work-claims';

type Scalar = string | number;
type Paths = ReadonlyMap<string, string>;
const FORMAT_INPUT = '@claim-format';

interface ReadyWrite {
  readonly method: ts.MethodDeclaration;
  readonly call: ts.CallExpression;
  readonly transaction: DrizzleTransaction;
  readonly pinned: ReadonlySet<string>;
  readonly ready: ReadonlyMap<string, Scalar>;
  readonly changed: ReadonlySet<string>;
}

interface ReadySelection {
  readonly call: ts.CallExpression;
  readonly row: ts.VariableDeclaration;
  readonly declaration: ts.VariableStatement;
  readonly condition: ts.Expression;
  readonly input: ts.Identifier;
  readonly scope: ts.Identifier;
  readonly work: ts.Identifier;
  readonly scopeTable: DrizzleTable;
  readonly workTable: DrizzleTable;
  readonly aliases: Paths;
  readonly join: ReadonlyMap<string, string>;
  readonly keys: ReadonlySet<string>;
  readonly constants: ReadonlyMap<string, Scalar>;
  readonly incomplete: ReadonlySet<string>;
  readonly due: { readonly column: string; readonly asOf: ts.Expression };
  readonly format: { readonly column: string; readonly match: ts.Expression };
  readonly expiry: string;
}

interface CheckedRead {
  readonly invocation: ts.CallExpression;
  readonly statement: ts.VariableStatement;
  readonly query: ts.CallExpression;
  readonly name: ts.Identifier;
  readonly returned: Paths;
}

interface CheckedInput extends CheckedRead {
  readonly aliases: Paths;
}

interface CheckedLease {
  readonly method: ts.MethodDeclaration;
  readonly read: CheckedInput;
  readonly returned: string;
  readonly outcome: ReadonlyMap<string, ts.Expression>;
  readonly expression: ts.Expression;
  readonly token: ts.Identifier;
  readonly tokenField: string;
  readonly writes: readonly ts.CallExpression[];
}

interface CheckpointWrite {
  readonly method: ts.MethodDeclaration;
  readonly field: string;
  readonly argument: number;
  readonly fence: ts.Expression;
  readonly guards: readonly ts.Expression[];
}

type DueLease = Pick<ReadySelection, 'due' | 'format' | 'expiry'>;

/** Proves that an eligible dependent lease preserves the pinned work identity. */
export class TypeScriptDrizzleDependentClaims {
  readonly #wiring: TypeScriptDrizzleWiring;
  readonly #syntax: TypeScriptDrizzleSyntax;

  public constructor(syntax: TypeScriptDrizzleSyntax) {
    this.#syntax = syntax;

    this.#wiring = new TypeScriptDrizzleWiring(syntax);
  }

  public prove(input: DrizzleHandoffSites): VerifiedDrizzleClaim | undefined {
    const confirmed: VerifiedDrizzleClaim[] = [];
    for (const candidate of input.tables) {
      const table = this.#syntax.table(candidate);
      if (table === undefined) continue;
      for (const update of input.writes) {
        const write = this.#readyWrite(update, table);
        if (write === undefined) continue;
        for (const select of input.claims) {
          const claim = this.#claim(select, table, write, input);
          if (claim !== undefined) confirmed.push(claim);
        }
      }
    }
    confirmed.push(...this.#checkpoints(input));
    return confirmed.length === 1 ? confirmed[0] : undefined;
  }

  #checkpoints(input: DrizzleHandoffSites): readonly VerifiedDrizzleClaim[] {
    const mediators = input.tables.flatMap((call) =>
      this.#syntax.present(this.#syntax.table(call)),
    );
    const confirmed: VerifiedDrizzleClaim[] = [];
    for (const call of input.claims) {
      const { calls } = this.#syntax.chain(call);
      const base = calls[1]?.name === 'from' ? calls[1].node.arguments[0] : undefined;
      const table =
        base !== undefined && ts.isIdentifier(base) ? this.#syntax.tableNamed(base) : undefined;
      if (table === undefined) continue;
      const selection = this.#selection(call, table);
      if (
        selection === undefined ||
        !mediators.some(({ declaration }) => declaration === selection.workTable.declaration)
      )
        continue;
      const claimed = this.#checkedLease(selection, table);
      if (claimed === undefined) continue;
      const consumers = input.entries
        .flatMap((entry) => this.#wiring.calls(entry, claimed.method))
        .filter(({ method }) => input.consumers.includes(method));
      const [consumer] = consumers;
      const binding = consumer?.invocation.parent;
      const body = consumer?.method.body;
      if (
        consumers.length !== 1 ||
        consumer === undefined ||
        body === undefined ||
        binding === undefined ||
        !ts.isVariableDeclaration(binding) ||
        !this.#syntax.isConst(binding) ||
        !ts.isIdentifier(binding.name)
      )
        continue;
      const leased = binding.name;
      const keys = [...selection.keys].map((column) => table.columns.get(column));
      if (keys.some((key) => key === undefined)) continue;
      for (const update of input.writes) {
        const saved = this.#checkpointWrite(update, selection, claimed, table);
        if (saved === undefined) continue;
        const restored = this.#restoredCheckpoint(saved, selection, claimed);
        if (restored === undefined) continue;
        const saves = this.#wiring
          .calls(consumer.entry, saved.method)
          .filter(({ construction, invocation }) => {
            const argument = invocation.arguments[saved.argument];
            return (
              construction === consumer.construction &&
              invocation.getStart() > consumer.invocation.getEnd() &&
              argument !== undefined &&
              this.#syntax.sameLocalValue(argument, leased) &&
              !this.#syntax.changesLease(body, leased, consumer.invocation, invocation)
            );
          });
        if (saves.length === 0) continue;
        confirmed.push({
          resource: selection.workTable.name,
          keys: keys.filter((key) => key !== undefined).sort(),
          mediator: selection.workTable.declaration,
          write: update,
          admission: update,
          claim: selection.call,
          condition: selection.condition,
          entry: consumer.entry,
          construction: consumer.construction,
          lease: consumer.invocation,
          returned: [restored.name],
          requiresReturnedField: true,
          dispatchConditions: saved.guards,
          sourceEvidence: [
            saved.fence,
            claimed.read.invocation,
            claimed.read.query,
            ...claimed.writes,
            restored.expression,
            ...saves.map(({ invocation }) => invocation),
          ],
        });
      }
    }
    return confirmed;
  }

  #checkpointWrite(
    call: ts.CallExpression,
    selection: ReadySelection,
    claimed: CheckedLease,
    table: DrizzleTable,
  ): CheckpointWrite | undefined {
    const { receiver, calls } = this.#syntax.chain(call);
    const [update, setting, where] = calls;
    const work = update?.node.arguments[0];
    const values = this.#syntax.properties(setting?.node.arguments[0]);
    const predicate = where?.node.arguments[0];
    const changes = call.parent;
    if (
      calls.map(({ name }) => name).join('.') !== 'update.set.where.run' ||
      calls.some(({ node }, index) => node.arguments.length !== (index === 3 ? 0 : 1)) ||
      work === undefined ||
      !ts.isIdentifier(work) ||
      !this.#syntax.names(work, selection.workTable.variable) ||
      values === undefined ||
      values.size !== 4 ||
      values.get(claimed.tokenField)?.kind !== ts.SyntaxKind.NullKeyword ||
      values.get(selection.expiry)?.kind !== ts.SyntaxKind.NullKeyword ||
      predicate === undefined ||
      !ts.isPropertyAccessExpression(changes) ||
      changes.name.text !== 'changes'
    )
      return undefined;
    const compare = changes.parent;
    if (
      !ts.isBinaryExpression(compare) ||
      compare.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken ||
      compare.left !== changes ||
      this.#syntax.literal(compare.right) !== 1
    )
      return undefined;
    let enclosing = compare.parent;
    while (ts.isParenthesizedExpression(enclosing)) enclosing = enclosing.parent;
    if (!ts.isReturnStatement(enclosing) || !ts.isBlock(enclosing.parent)) return undefined;
    const body = enclosing.parent;
    const method = body.parent;
    const owner = claimed.method.parent;
    const transaction = this.#syntax.transaction(selection.call);
    if (
      !ts.isMethodDeclaration(method) ||
      method.parent !== owner ||
      !ts.isClassDeclaration(owner) ||
      transaction === undefined ||
      !ts.isPropertyAccessExpression(transaction.call.expression) ||
      !this.#database(owner, receiver) ||
      !this.#database(owner, transaction.call.expression.expression) ||
      body.statements.at(-1) !== enclosing
    )
      return undefined;
    const guard = this.#privateReturn(predicate, owner);
    const lease = guard?.call.arguments[0];
    const parameters = guard?.method.parameters;
    if (
      guard === undefined ||
      guard.call.arguments.length !== 1 ||
      lease === undefined ||
      !ts.isIdentifier(lease) ||
      parameters?.length !== 1
    )
      return undefined;
    const argument = this.#parameter(method, lease);
    const due = values.get(selection.due.column);
    const others = [...values].filter(
      ([field]) =>
        field !== claimed.tokenField &&
        field !== selection.expiry &&
        field !== selection.due.column,
    );
    const [entry] = others;
    if (
      argument === undefined ||
      due === undefined ||
      !ts.isIdentifier(due) ||
      others.length !== 1 ||
      entry === undefined ||
      !selection.workTable.columns.has(entry[0]) ||
      !ts.isIdentifier(entry[1]) ||
      this.#parameter(method, due) === undefined ||
      this.#parameter(method, entry[1]) === undefined ||
      this.#syntax.sameLocalValue(due, entry[1]) ||
      this.#syntax.sameLocalValue(lease, due) ||
      this.#syntax.sameLocalValue(lease, entry[1]) ||
      !this.#checkpointFence(guard.value, parameters[0]?.name, work, selection, claimed, table)
    )
      return undefined;
    const guards: ts.Expression[] = [];
    for (const statement of body.statements.slice(0, -1)) {
      if (!ts.isIfStatement(statement) || statement.elseStatement !== undefined) return undefined;
      const branch = ts.isBlock(statement.thenStatement)
        ? statement.thenStatement.statements
        : [statement.thenStatement];
      if (branch.length !== 1 || branch[0] === undefined || !ts.isReturnStatement(branch[0]))
        return undefined;
      if (!this.#checkpointCondition(statement.expression, lease, entry[1])) return undefined;
      guards.push(statement.expression);
    }
    return { method, field: entry[0], argument, fence: guard.value, guards };
  }

  #checkpointFence(
    condition: ts.Expression,
    parameter: ts.BindingName | undefined,
    work: ts.Identifier,
    selection: ReadySelection,
    claimed: CheckedLease,
    table: DrizzleTable,
  ): boolean {
    const aliases = this.#bindings(parameter, 'lease');
    const tokenKeys = [...claimed.outcome].filter(([, value]) =>
      this.#syntax.sameLocalValue(value, claimed.token),
    );
    const [token] = tokenKeys;
    if (aliases === undefined || tokenKeys.length !== 1 || token === undefined) return false;
    const restored = (value: ts.Expression | undefined) => {
      const path = this.#origin(value, aliases)?.split('.');
      return path?.[0] === 'lease' && path[1] === claimed.returned
        ? this.#resolvePath(path.slice(2), claimed.read.returned)
        : undefined;
    };
    const found = new Set<string>();
    const expected = new Set([
      selection.workTable.primary,
      selection.format.column,
      claimed.tokenField,
      selection.expiry,
      ...selection.incomplete,
    ]);
    for (const term of this.#syntax.split(condition, 'and')) {
      const [left, right] = this.#syntax.operands(term, 'eq', 2);
      const equal = this.#syntax.field(left, work.text);
      const [expiry, clock] = this.#syntax.operands(term, 'gt', 2);
      const empty = this.#syntax.field(this.#syntax.operands(term, 'isNull', 1)[0], work.text);
      if (
        equal === selection.workTable.primary &&
        restored(right) === `${selection.input.text}.${table.primary}`
      )
        found.add(equal);
      else if (equal === selection.format.column && restored(right) === FORMAT_INPUT)
        found.add(equal);
      else if (equal === claimed.tokenField && this.#origin(right, aliases) === `lease.${token[0]}`)
        found.add(equal);
      else if (this.#syntax.pathsMatch(expiry, [work.text, selection.expiry]) && this.#clock(clock))
        found.add(selection.expiry);
      else if (empty !== undefined && selection.incomplete.has(empty)) found.add(empty);
      else return false;
    }
    return [...expected].every((field) => found.has(field));
  }

  #restoredCheckpoint(
    saved: CheckpointWrite,
    selection: ReadySelection,
    claimed: CheckedLease,
  ): { readonly name: string; readonly expression: ts.Expression } | undefined {
    const matches = [...claimed.outcome].flatMap(([name, expression]) => {
      const candidate = ts.isConditionalExpression(expression) ? expression.whenFalse : expression;
      const value = ts.isParenthesizedExpression(candidate) ? candidate.expression : candidate;
      const result =
        ts.isBinaryExpression(value) &&
        value.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken &&
        value.right.kind === ts.SyntaxKind.NullKeyword
          ? value.left
          : value;
      if (!ts.isPropertyAccessExpression(result) || result.name.text !== saved.field) return [];
      if (this.#origin(result.expression, claimed.read.aliases) !== selection.work.text) return [];
      if (
        ts.isConditionalExpression(expression) &&
        !this.#matchesCheckpointBranch(expression.condition, saved, selection, claimed)
      )
        return [];
      return [{ name, expression }];
    });
    return matches.length === 1 ? matches[0] : undefined;
  }

  #matchesCheckpointBranch(
    condition: ts.Expression,
    saved: CheckpointWrite,
    selection: ReadySelection,
    claimed: CheckedLease,
  ): boolean {
    if (!ts.isIdentifier(condition) || !ts.isObjectLiteralExpression(claimed.expression))
      return false;
    const mode = this.#syntax.precedingConst(condition, condition.text);
    if (
      mode === undefined ||
      !ts.isPropertyAccessExpression(mode) ||
      mode.name.text === saved.field ||
      !selection.workTable.columns.has(mode.name.text) ||
      this.#origin(mode.expression, claimed.read.aliases) !== selection.work.text
    )
      return false;
    const fields = claimed.expression.properties.flatMap((property) => {
      if (!ts.isSpreadAssignment(property)) return [];
      const expression = ts.isParenthesizedExpression(property.expression)
        ? property.expression.expression
        : property.expression;
      return ts.isBinaryExpression(expression) &&
        expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
        this.#syntax.sameLocalValue(expression.left, condition)
        ? [...(this.#syntax.properties(expression.right)?.keys() ?? [])]
        : [];
    });
    const [flag] = fields;
    return (
      fields.length === 1 &&
      saved.guards.some(
        (guard) =>
          ts.isPropertyAccessExpression(guard) &&
          guard.name.text === flag &&
          ts.isIdentifier(guard.expression) &&
          this.#parameter(saved.method, guard.expression) === saved.argument,
      )
    );
  }

  #checkpointCondition(
    condition: ts.Expression,
    lease: ts.Identifier,
    payload: ts.Identifier,
  ): boolean {
    if (ts.isPropertyAccessExpression(condition))
      return this.#syntax.sameLocalValue(condition.expression, lease);
    if (ts.isBinaryExpression(condition)) {
      const { left, operatorToken, right } = condition;
      if (operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
        return (
          this.#checkpointCondition(left, lease, payload) &&
          this.#checkpointCondition(right, lease, payload)
        );
      return (
        operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
        right.kind === ts.SyntaxKind.NullKeyword &&
        ts.isPropertyAccessExpression(left) &&
        this.#syntax.sameLocalValue(left.expression, lease)
      );
    }
    if (
      !ts.isCallExpression(condition) ||
      condition.arguments.length !== 1 ||
      !ts.isPropertyAccessExpression(condition.expression) ||
      condition.expression.name.text !== 'some' ||
      !this.#syntax.sameLocalValue(condition.expression.expression, payload)
    )
      return false;
    const [test] = condition.arguments;
    return (
      test !== undefined &&
      ts.isArrowFunction(test) &&
      test.parameters.length === 1 &&
      ts.isBinaryExpression(test.body) &&
      test.body.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken &&
      this.#syntax.sameIdentifier(test.body.right, 'undefined') &&
      this.#origin(
        test.body.left,
        this.#bindings(test.parameters[0]?.name, 'element') ?? new Map(),
      ) !== undefined
    );
  }

  #parameter(method: ts.MethodDeclaration, identifier: ts.Identifier): number | undefined {
    for (const [index, parameter] of method.parameters.entries()) {
      const { name, dotDotDotToken } = parameter;
      if (
        dotDotDotToken === undefined &&
        ts.isIdentifier(name) &&
        this.#syntax.sameLocalValue(name, identifier)
      )
        return index;
      if (dotDotDotToken !== undefined && ts.isArrayBindingPattern(name)) {
        const member = name.elements.findIndex(
          (element) =>
            ts.isBindingElement(element) &&
            element.dotDotDotToken === undefined &&
            element.initializer === undefined &&
            ts.isIdentifier(element.name) &&
            this.#syntax.sameLocalValue(element.name, identifier),
        );
        if (member >= 0) return index + member;
      }
    }
    return undefined;
  }

  #database(owner: ts.ClassDeclaration, receiver: ts.Expression | undefined): boolean {
    const [constructor, duplicate] = owner.members.filter(ts.isConstructorDeclaration);
    const database = constructor?.parameters[0];
    return (
      constructor !== undefined &&
      duplicate === undefined &&
      constructor.body?.statements.length === 0 &&
      database !== undefined &&
      ts.isIdentifier(database.name) &&
      ts.isParameterPropertyDeclaration(database, constructor) &&
      Boolean(database.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ReadonlyKeyword)) &&
      this.#syntax.pathsMatch(receiver, ['this', database.name.text])
    );
  }

  #readyWrite(call: ts.CallExpression, table: DrizzleTable): ReadyWrite | undefined {
    const transaction = this.#syntax.transaction(call);
    const method =
      transaction === undefined ? undefined : this.#syntax.returnedMethod(transaction.call);
    const { receiver, calls } = this.#syntax.chain(call);
    const [update, setting, where] = calls;
    const input = update?.node.arguments[0];
    const set = this.#syntax.properties(setting?.node.arguments[0]);
    const condition = where?.node.arguments[0];
    const saved = call.parent;
    const statement = this.#statement(saved);
    if (
      transaction === undefined ||
      method === undefined ||
      !ts.isClassDeclaration(method.parent) ||
      !ts.isVariableDeclaration(saved) ||
      !ts.isIdentifier(saved.name) ||
      !this.#syntax.isConst(saved) ||
      statement !== transaction.body.statements[0] ||
      !this.#successGuard(transaction.body.statements[1], saved.name.text) ||
      !this.#syntax.sameIdentifier(receiver, transaction.parameter) ||
      calls.map(({ name }) => name).join('.') !== 'update.set.where.run' ||
      input === undefined ||
      !ts.isIdentifier(input) ||
      !this.#syntax.names(input, table.variable) ||
      set === undefined ||
      condition === undefined
    )
      return undefined;
    const lease = method.parameters[0]?.name;
    if (lease === undefined || !ts.isIdentifier(lease)) return undefined;
    const ready = new Map<string, Scalar>();
    const previous = new Map<string, Scalar>();
    const pinned = new Set<string>();
    const released = new Set<string>();
    const expired = new Set<string>();
    for (const [field, value] of set) {
      const literal = this.#syntax.literal(value);
      if (literal !== undefined) ready.set(field, literal);
    }
    for (const term of this.#syntax.split(condition, 'and')) {
      const guard = this.#privateReturn(term, method.parent);
      const checks = guard === undefined ? [term] : this.#syntax.split(guard.value, 'and');
      if (guard !== undefined && !this.#syntax.sameIdentifier(guard.call.arguments[0], lease))
        return undefined;
      const aliases =
        guard === undefined
          ? new Map([[lease.text, lease.text]])
          : this.#bindings(guard.method.parameters[0]?.name, lease.text);
      if (aliases === undefined) return undefined;
      for (const clause of checks) {
        const [left, right] = this.#syntax.operands(clause, 'eq');
        const field = this.#syntax.field(left, input.text);
        if (field !== undefined && right !== undefined) {
          const constant = this.#syntax.literal(right);
          if (constant !== undefined) {
            if (previous.has(field) && previous.get(field) !== constant) return undefined;
            previous.set(field, constant);
          } else if (this.#origin(right, aliases) !== undefined) {
            if (set.get(field)?.kind === ts.SyntaxKind.NullKeyword) released.add(field);
            else if (!set.has(field)) pinned.add(field);
            else return undefined;
          } else return undefined;
        } else {
          const [until, clock] = this.#syntax.operands(clause, 'gt');
          const expiry = this.#syntax.field(until, input.text);
          if (
            expiry === undefined ||
            set.get(expiry)?.kind !== ts.SyntaxKind.NullKeyword ||
            !this.#clock(clock)
          )
            return undefined;
          expired.add(expiry);
        }
      }
    }
    const changed = new Set(
      [...previous].flatMap(([field, value]) =>
        ready.has(field) && ready.get(field) !== value ? [field] : [],
      ),
    );
    if (
      !pinned.has(table.primary) ||
      released.size !== 1 ||
      expired.size !== 1 ||
      [...released].some((field) => expired.has(field)) ||
      changed.size === 0
    )
      return undefined;
    for (const [field, value] of previous) if (!set.has(field)) ready.set(field, value);
    return { method, call, transaction, pinned, ready, changed };
  }

  #selection(
    call: ts.CallExpression,
    table: DrizzleTable,
    write?: ReadyWrite,
  ): ReadySelection | undefined {
    const { receiver, calls } = this.#syntax.chain(call);
    if (
      !/^select\.from\.innerJoin\.leftJoin\.where(?:\.orderBy)?\.get$/u.test(
        calls.map(({ name }) => name).join('.'),
      )
    )
      return undefined;
    const row = call.parent;
    const declaration = this.#statement(row);
    const transaction = this.#syntax.transaction(call);
    const input = calls[1]?.node.arguments[0];
    const [scope, equality] = calls[2]?.node.arguments ?? [];
    const [work, key] = calls[3]?.node.arguments ?? [];
    const condition = calls[4]?.node.arguments[0];
    if (
      !ts.isVariableDeclaration(row) ||
      !ts.isIdentifier(row.name) ||
      !this.#syntax.isConst(row) ||
      declaration === undefined ||
      transaction === undefined ||
      declaration.parent !== transaction.body ||
      !this.#syntax.sameIdentifier(receiver, transaction.parameter) ||
      input === undefined ||
      !ts.isIdentifier(input) ||
      !this.#syntax.names(input, table.variable) ||
      scope === undefined ||
      !ts.isIdentifier(scope) ||
      work === undefined ||
      !ts.isIdentifier(work) ||
      equality === undefined ||
      key === undefined ||
      condition === undefined
    )
      return undefined;
    const scopeTable = this.#syntax.tableNamed(scope);
    const workTable = this.#syntax.tableNamed(work);
    if (
      scopeTable === undefined ||
      workTable === undefined ||
      workTable.declaration === table.declaration ||
      scopeTable.declaration === table.declaration
    )
      return undefined;
    const relationship = workTable.references.get(workTable.primary);
    if (!this.#syntax.pathsMatch(relationship, [table.variable.text, table.primary]))
      return undefined;
    const join = this.#join(equality, input, scope);
    const workJoin = this.#join(key, input, work);
    if (
      join === undefined ||
      ![...join.values()].includes(scopeTable.primary) ||
      workJoin?.size !== 1 ||
      workJoin.get(table.primary) !== workTable.primary ||
      (write !== undefined && [...join.keys()].some((field) => !write.pinned.has(field)))
    )
      return undefined;
    const names = this.#syntax.properties(calls[0]?.node.arguments[0]);
    const aliases = this.#projected(names, row.name.text, [input, scope, work]);
    if (aliases === undefined) return undefined;
    const guard = this.#eligibility(condition, input, scope, work, scopeTable, workTable, write);
    if (guard === undefined) return undefined;
    return {
      call,
      condition,
      declaration,
      input,
      scope,
      work,
      scopeTable,
      workTable,
      row,
      join,
      aliases,
      keys: new Set([table.primary, ...join.keys()]),
      ...guard,
    };
  }

  #join(
    condition: ts.Expression,
    first: ts.Identifier,
    second: ts.Identifier,
  ): ReadonlyMap<string, string> | undefined {
    const result = new Map<string, string>();
    for (const term of this.#syntax.split(condition, 'and')) {
      const [left, right] = this.#syntax.operands(term, 'eq');
      const a = this.#syntax.field(left, first.text) ?? this.#syntax.field(right, first.text);
      const b = this.#syntax.field(left, second.text) ?? this.#syntax.field(right, second.text);
      if (a === undefined || b === undefined || result.has(a)) return undefined;
      result.set(a, b);
    }
    return result.size === 0 ? undefined : result;
  }

  #projected(
    projection: ReadonlyMap<string, ts.Expression> | undefined,
    row: string,
    tables: readonly ts.Identifier[],
  ): Paths | undefined {
    const result = new Map<string, string>();
    for (const id of tables) {
      const names = [...(projection ?? [])].filter(([, value]) =>
        this.#syntax.sameIdentifier(value, id),
      );
      const [field] = names;
      if (names.length !== 1 || field === undefined) return undefined;
      result.set(`${row}.${field[0]}`, id.text);
    }
    return result;
  }

  #eligibility(
    where: ts.Expression,
    input: ts.Identifier,
    scope: ts.Identifier,
    work: ts.Identifier,
    scopeTable: DrizzleTable,
    workTable: DrizzleTable,
    write?: ReadyWrite,
  ): Pick<ReadySelection, 'due' | 'format' | 'expiry' | 'constants' | 'incomplete'> | undefined {
    const constants = new Map<string, Scalar>();
    const incomplete = new Set<string>();
    let lease: DueLease | undefined;
    for (const term of this.#syntax.split(where, 'and')) {
      const [left, right] = this.#syntax.operands(term, 'eq');
      const field = this.#syntax.field(left, input.text);
      if (field !== undefined && right !== undefined) {
        const value = this.#syntax.literal(right);
        if (
          value === undefined ||
          (constants.has(field) && constants.get(field) !== value) ||
          (write !== undefined && value !== write.ready.get(field))
        )
          return undefined;
        constants.set(field, value);
        continue;
      }
      const [nullable] = this.#syntax.operands(term, 'isNull');
      const scopeField = this.#syntax.field(nullable, scope.text);
      if (scopeField !== undefined && scopeTable.nullable.has(scopeField)) continue;
      const workField = this.#syntax.field(nullable, work.text);
      if (workField !== undefined && workTable.nullable.has(workField)) {
        incomplete.add(workField);
        continue;
      }
      if (this.#optionalScope(term, scope, scopeTable.primary)) continue;
      if (lease !== undefined) return undefined;
      lease = this.#dueLease(term, work, workTable);
      if (lease === undefined) return undefined;
    }
    const hasReadiness =
      write === undefined
        ? constants.size > 0
        : [...constants.keys()].some((field) => write.changed.has(field));
    return hasReadiness && incomplete.size > 0 && lease !== undefined
      ? { ...lease, constants, incomplete }
      : undefined;
  }

  #optionalScope(term: ts.Expression, scope: ts.Identifier, primary: string): boolean {
    if (
      !ts.isConditionalExpression(term) ||
      !this.#syntax.sameIdentifier(term.whenTrue, 'undefined') ||
      !ts.isBinaryExpression(term.condition) ||
      term.condition.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken ||
      !ts.isIdentifier(term.condition.left) ||
      !this.#syntax.sameIdentifier(term.condition.right, 'undefined')
    )
      return false;
    const [column, parameter] = this.#syntax.operands(term.whenFalse, 'eq');
    return (
      this.#syntax.pathsMatch(column, [scope.text, primary]) &&
      this.#syntax.sameIdentifier(parameter, term.condition.left)
    );
  }

  #dueLease(term: ts.Expression, work: ts.Identifier, table: DrizzleTable): DueLease | undefined {
    const alternatives = this.#syntax.split(term, 'or');
    const [first, second] = alternatives;
    if (alternatives.length !== 2 || first === undefined || second === undefined) return undefined;
    const absent = (value: ts.Expression) =>
      this.#syntax.pathsMatch(this.#syntax.operands(value, 'isNull')[0], [
        work.text,
        table.primary,
      ]);
    const existing = absent(first) ? second : absent(second) ? first : undefined;
    if (existing === undefined) return undefined;
    const checks = this.#syntax.split(existing, 'and');
    if (checks.length !== 3) return undefined;
    const [formatTerm] = checks.filter((entry) => this.#syntax.operands(entry, 'eq').length === 2);
    const [dueTerm] = checks.filter((entry) => this.#syntax.operands(entry, 'lte').length === 2);
    const [expiryTerm] = checks.filter((entry) => this.#syntax.operands(entry, 'or').length === 2);
    if (formatTerm === undefined || dueTerm === undefined || expiryTerm === undefined)
      return undefined;
    const [format, match] = this.#syntax.operands(formatTerm, 'eq');
    const [due, asOf] = this.#syntax.operands(dueTerm, 'lte');
    const [nullExpiry, expired] = this.#syntax.operands(expiryTerm, 'or');
    const expiry = this.#syntax.field(this.#syntax.operands(nullExpiry, 'isNull')[0], work.text);
    const [validUntil, now] = this.#syntax.operands(expired, 'lte');
    const formatColumn = this.#syntax.field(format, work.text);
    const dueColumn = this.#syntax.field(due, work.text);
    return expiry !== undefined &&
      formatColumn !== undefined &&
      match !== undefined &&
      dueColumn !== undefined &&
      asOf !== undefined &&
      now !== undefined &&
      this.#syntax.sameValue(asOf, now) &&
      this.#syntax.pathsMatch(validUntil, [work.text, expiry])
      ? { format: { column: formatColumn, match }, due: { column: dueColumn, asOf }, expiry }
      : undefined;
  }

  #claim(
    call: ts.CallExpression,
    table: DrizzleTable,
    write: ReadyWrite,
    input: DrizzleHandoffSites,
  ): VerifiedDrizzleClaim | undefined {
    const selection = this.#selection(call, table, write);
    const claimed =
      selection === undefined ? undefined : this.#checkedLease(selection, table, write);
    if (selection === undefined || claimed === undefined) return undefined;
    const producer = input.entries.flatMap((entry) => this.#wiring.calls(entry, write.method));
    const consumer = input.entries
      .flatMap((entry) => this.#wiring.calls(entry, claimed.method))
      .filter(({ method }) => input.consumers.includes(method));
    const [consume] = consumer;
    const [produce] = producer;
    if (
      consumer.length !== 1 ||
      consume === undefined ||
      producer.length !== 1 ||
      produce === undefined ||
      !this.#sameDatabase(produce.construction, consume.construction)
    )
      return undefined;
    const keys = [...selection.keys].map((column) => table.columns.get(column));
    if (keys.some((key) => key === undefined)) return undefined;
    return {
      resource: table.name,
      keys: keys.filter((key) => key !== undefined).sort(),
      mediator: table.declaration,
      write: write.call,
      admission: write.transaction.call,
      admissionDispatch: { invocation: produce.invocation, ingress: produce.entry },
      claim: selection.call,
      condition: selection.condition,
      entry: consume.entry,
      construction: consume.construction,
      lease: consume.invocation,
      returned: [claimed.returned],
      dispatchConditions: this.#wiring.guardsBetween(produce.entry, consume.entry),
      sourceEvidence: [
        produce.construction,
        claimed.read.invocation,
        claimed.read.query,
        ...claimed.writes,
      ],
    };
  }

  #checkedLease(
    selection: ReadySelection,
    table: DrizzleTable,
    write?: ReadyWrite,
  ): CheckedLease | undefined {
    const transaction = this.#syntax.transaction(selection.call);
    const method =
      transaction === undefined ? undefined : this.#syntax.returnedMethod(transaction.call);
    if (transaction === undefined || method === undefined || !ts.isClassDeclaration(method.parent))
      return undefined;
    const format = selection.format.match;
    if (
      write === undefined &&
      (!ts.isIdentifier(format) ||
        !method.parameters.some(
          ({ name }) => ts.isIdentifier(name) && this.#syntax.sameLocalValue(name, format),
        ))
    )
      return undefined;
    const { statements } = transaction.body;
    const selected = selection.row.name;
    const start = statements.indexOf(selection.declaration);
    if (
      !ts.isIdentifier(selected) ||
      start < 0 ||
      !this.#syntax.guardsMissingRow(statements[start + 1], selected.text)
    )
      return undefined;
    const read = this.#checkedInput(
      statements.slice(start + 2),
      transaction,
      selection,
      table,
      write,
    );
    if (read === undefined) return undefined;
    const guard = statements[statements.indexOf(read.statement) + 1];
    if (guard === undefined || !this.#syntax.guardsMissingRow(guard, read.name.text))
      return undefined;
    const lease = this.#leaseWrite(
      statements.slice(statements.indexOf(guard) + 1),
      transaction,
      selection,
      table,
      read.aliases,
    );
    if (lease === undefined) return undefined;
    const outcome = this.#syntax.properties(lease.outcome, true);
    if (outcome === undefined) return undefined;
    const forwards = [...outcome].filter(([, value]) =>
      this.#syntax.sameIdentifier(value, read.name.text),
    );
    const [forward] = forwards;
    return forwards.length === 1 &&
      forward !== undefined &&
      [...outcome.values()].some((value) => this.#syntax.sameIdentifier(value, lease.token))
      ? { ...lease, method, read, returned: forward[0], outcome, expression: lease.outcome }
      : undefined;
  }

  #checkedInput(
    statements: readonly ts.Statement[],
    transaction: DrizzleTransaction,
    selection: ReadySelection,
    table: DrizzleTable,
    write?: ReadyWrite,
  ): CheckedInput | undefined {
    const aliases = new Map(selection.aliases);
    const format = selection.format.match;
    if (write === undefined && ts.isIdentifier(format)) aliases.set(format.text, FORMAT_INPUT);
    for (const statement of statements) {
      const locals = this.#constVariables([statement]);
      const [local] = locals;
      if (locals.length !== 1 || local === undefined || !ts.isVariableStatement(statement))
        return undefined;
      const read = this.#lookup(local, statement, aliases, transaction, selection, table, write);
      if (read !== undefined) return { ...read, aliases };
      const source = this.#syntax.path(local.initializer);
      const bound = source === undefined ? undefined : this.#bindings(local.name, source.join('.'));
      if (bound === undefined) return undefined;
      const verified = new Map<string, string>();
      for (const [alias, path] of bound) {
        const resolved = this.#resolvePath(path.split('.'), aliases);
        if (resolved === undefined || aliases.has(alias)) return undefined;
        verified.set(alias, resolved);
      }
      for (const [alias, path] of verified) aliases.set(alias, path);
    }
    return undefined;
  }

  #lookup(
    local: ts.VariableDeclaration,
    statement: ts.VariableStatement,
    aliases: Paths,
    transaction: DrizzleTransaction,
    selection: ReadySelection,
    table: DrizzleTable,
    write?: ReadyWrite,
  ): CheckedRead | undefined {
    const { name, initializer } = local;
    if (
      !ts.isIdentifier(name) ||
      initializer === undefined ||
      !ts.isCallExpression(initializer) ||
      !ts.isPropertyAccessExpression(initializer.expression)
    )
      return undefined;
    const { expression: receiver, name: reference } = initializer.expression;
    if (
      !ts.isNewExpression(receiver) ||
      !ts.isIdentifier(receiver.expression) ||
      !this.#syntax.sameIdentifier(receiver.arguments?.[0], transaction.parameter)
    )
      return undefined;
    const owner = this.#syntax.classNamed(receiver.expression);
    if (owner === undefined || (write !== undefined && owner !== write.method.parent))
      return undefined;
    const methods = owner.members
      .filter(ts.isMethodDeclaration)
      .filter((entry) => this.#syntax.sameIdentifier(entry.name, reference.text));
    const [method] = methods;
    if (methods.length !== 1 || method === undefined) return undefined;
    const parameters = this.#argumentsOf(method, initializer.arguments, aliases);
    const read = this.#lookupQuery(method, parameters, selection, table, write);
    return read === undefined ? undefined : { ...read, invocation: initializer, statement, name };
  }

  #lookupQuery(
    method: ts.MethodDeclaration,
    supplied: Paths,
    selection: ReadySelection,
    table: DrizzleTable,
    write?: ReadyWrite,
  ): Pick<CheckedRead, 'query' | 'returned'> | undefined {
    if (!ts.isClassDeclaration(method.parent) || method.body?.statements.length !== 3)
      return undefined;
    const [read, guard, finish] = method.body.statements;
    if (
      read === undefined ||
      finish === undefined ||
      !ts.isReturnStatement(finish) ||
      finish.expression === undefined
    )
      return undefined;
    const locals = this.#constVariables([read]);
    const [row] = locals;
    const query = row?.initializer;
    if (
      locals.length !== 1 ||
      row === undefined ||
      !ts.isIdentifier(row.name) ||
      query === undefined ||
      !ts.isCallExpression(query) ||
      !this.#syntax.guardsMissingRow(guard, row.name.text)
    )
      return undefined;
    const { receiver, calls } = this.#syntax.chain(query);
    const [select, from, join, where] = calls;
    const input = from?.node.arguments[0];
    const [scope, equality] = join?.node.arguments ?? [];
    const condition = where?.node.arguments[0];
    if (
      !this.#database(method.parent, receiver) ||
      calls.map(({ name }) => name).join('.') !== 'select.from.innerJoin.where.get' ||
      input === undefined ||
      !ts.isIdentifier(input) ||
      !this.#syntax.names(input, table.variable) ||
      scope === undefined ||
      !ts.isIdentifier(scope) ||
      !this.#syntax.names(scope, selection.scopeTable.variable) ||
      equality === undefined ||
      condition === undefined
    )
      return undefined;
    const when = this.#join(equality, input, scope);
    if (
      when?.size !== selection.join.size ||
      [...selection.join].some(([field, value]) => when.get(field) !== value)
    )
      return undefined;
    const projected = this.#projected(
      this.#syntax.properties(select?.node.arguments[0]),
      row.name.text,
      [input, scope],
    );
    if (projected === undefined) return undefined;
    const resultAliases = new Map([...supplied].filter(([, value]) => value === FORMAT_INPUT));
    for (const [alias, root] of projected)
      resultAliases.set(alias, root === input.text ? selection.input.text : selection.scope.text);
    const equivalents = new Map(
      [...selection.join].map(([own, other]) => [
        `${selection.scope.text}.${other}`,
        `${selection.input.text}.${own}`,
      ]),
    );
    const exact = (value: string) => equivalents.get(value) ?? value;
    const pinned = new Set<string>();
    const ready = new Set<string>();
    for (const term of this.#syntax.split(condition, 'and')) {
      const [column, value] = this.#syntax.operands(term, 'eq');
      const field = this.#syntax.field(column, input.text);
      const scoped = this.#syntax.field(column, scope.text);
      if (value === undefined || (field === undefined && scoped === undefined)) return undefined;
      const constant = this.#syntax.literal(value);
      if (constant !== undefined && field !== undefined) {
        if ((write?.ready ?? selection.constants).get(field) !== constant) return undefined;
        ready.add(field);
      } else {
        const expected =
          field !== undefined
            ? `${selection.input.text}.${field}`
            : `${selection.scope.text}.${scoped}`;
        const passed = this.#origin(value, supplied);
        if (passed === undefined || exact(expected) !== exact(passed)) return undefined;
        if (field !== undefined) pinned.add(field);
      }
    }
    if (
      [...selection.keys].some((field) => !pinned.has(field)) ||
      (write === undefined
        ? [...selection.constants.keys()].some((field) => !ready.has(field))
        : [...write.changed].every((field) => !ready.has(field)))
    )
      return undefined;
    const returned = this.#returnedPaths(
      finish.expression,
      resultAliases,
      method.parent,
      new Set(),
    );
    const values = new Set(returned.values());
    return [...selection.keys].every(
      (field) =>
        values.has(`${selection.input.text}.${field}`) ||
        [...equivalents].some(
          ([alias, key]) => key === `${selection.input.text}.${field}` && values.has(alias),
        ),
    )
      ? { query, returned }
      : undefined;
  }

  #argumentsOf(method: ts.MethodDeclaration, args: readonly ts.Expression[], outer: Paths): Paths {
    const result = new Map<string, string>();
    for (const [index, parameter] of method.parameters.entries()) {
      const value = args[index];
      if (value === undefined) continue;
      const source = this.#origin(value, outer);
      if (source !== undefined) {
        for (const [name, path] of this.#bindings(parameter.name, source) ?? [])
          result.set(name, path);
      } else if (ts.isIdentifier(parameter.name)) {
        const visit = (expression: ts.Expression, prefix: string): void => {
          const direct = this.#origin(expression, outer);
          if (direct !== undefined) result.set(prefix, direct);
          else
            for (const [field, member] of this.#syntax.properties(expression) ?? [])
              visit(member, `${prefix}.${field}`);
        };
        visit(value, parameter.name.text);
      }
    }
    return result;
  }

  #returnedPaths(
    expression: ts.Expression,
    paths: Paths,
    owner: ts.ClassDeclaration,
    visited: ReadonlySet<ts.MethodDeclaration>,
  ): Paths {
    const direct = this.#origin(expression, paths);
    if (direct !== undefined) return new Map([['', direct]]);
    const forward = this.#privateReturn(expression, owner);
    if (forward !== undefined && !visited.has(forward.method))
      return this.#returnedPaths(
        forward.value,
        this.#argumentsOf(forward.method, forward.call.arguments, paths),
        owner,
        new Set([...visited, forward.method]),
      );
    return new Map(
      [...(this.#syntax.properties(expression, true) ?? [])].flatMap(([name, value]) =>
        [...this.#returnedPaths(value, paths, owner, visited)].map(
          ([key, source]) => [key.length === 0 ? name : `${name}.${key}`, source] as const,
        ),
      ),
    );
  }

  #leaseWrite(
    statements: readonly ts.Statement[],
    transaction: DrizzleTransaction,
    selection: ReadySelection,
    table: DrizzleTable,
    aliases: Paths,
  ):
    | {
        outcome: ts.Expression;
        token: ts.Identifier;
        tokenField: string;
        writes: ts.CallExpression[];
      }
    | undefined {
    const choices = statements
      .filter(ts.isIfStatement)
      .filter((statement) => this.#origin(statement.expression, aliases) === selection.work.text);
    const [choice] = choices;
    if (choices.length !== 1 || choice === undefined || choice.elseStatement === undefined)
      return undefined;
    const update = this.#mutate(
      choice.thenStatement,
      transaction,
      selection.work,
      'update.set.where.run',
    );
    const create = this.#mutate(
      choice.elseStatement,
      transaction,
      selection.work,
      'insert.values.run',
    );
    if (update === undefined || create === undefined) return undefined;
    const expected = `${selection.input.text}.${table.primary}`;
    const [updateKey, updated] = this.#syntax.operands(update.where, 'eq');
    const due = create.values.get(selection.due.column);
    const format = create.values.get(selection.format.column);
    if (
      !this.#syntax.pathsMatch(updateKey, [selection.work.text, selection.workTable.primary]) ||
      this.#origin(updated, aliases) !== expected ||
      this.#origin(create.values.get(selection.workTable.primary), aliases) !== expected ||
      due === undefined ||
      !this.#syntax.sameValue(due, selection.due.asOf) ||
      format === undefined ||
      !this.#syntax.sameValue(format, selection.format.match)
    )
      return undefined;
    const prior = statements.slice(0, statements.indexOf(choice));
    const declarations = this.#constVariables(prior);
    if (prior.length !== 2 || declarations.length !== 2) return undefined;
    const expiry = this.#localDeclaration(declarations, create.values.get(selection.expiry));
    const expiryValue = expiry?.initializer;
    if (
      expiry === undefined ||
      !ts.isIdentifier(expiry.name) ||
      expiryValue === undefined ||
      !ts.isBinaryExpression(expiryValue) ||
      expiryValue.operatorToken.kind !== ts.SyntaxKind.PlusToken ||
      !this.#clock(expiryValue.left) ||
      !ts.isNumericLiteral(expiryValue.right) ||
      Number(expiryValue.right.text) <= 0 ||
      !this.#syntax.sameIdentifier(update.values.get(selection.expiry), expiry.name)
    )
      return undefined;
    const tokens = [...update.values].flatMap(([field, value]) => {
      if (
        field === selection.expiry ||
        !ts.isIdentifier(value) ||
        !this.#syntax.sameIdentifier(create.values.get(field), value)
      )
        return [];
      const initialization = this.#localDeclaration(declarations, value)?.initializer;
      return initialization !== undefined &&
        ts.isCallExpression(initialization) &&
        initialization.arguments.length === 0 &&
        this.#syntax.imported(initialization.expression, 'node:crypto', 'randomUUID')
        ? [{ field, value }]
        : [];
    });
    const [token] = tokens;
    if (tokens.length !== 1 || token === undefined || update.values.size !== 2) return undefined;
    const remainder = statements.slice(statements.indexOf(choice) + 1);
    const final = remainder.at(-1);
    if (
      !remainder.slice(0, -1).every(ts.isVariableStatement) ||
      final === undefined ||
      !ts.isReturnStatement(final) ||
      final.expression === undefined
    )
      return undefined;
    return {
      outcome: final.expression,
      token: token.value,
      tokenField: token.field,
      writes: [update.call, create.call],
    };
  }

  #mutate(
    statement: ts.Statement,
    transaction: DrizzleTransaction,
    table: ts.Identifier,
    expected: string,
  ):
    | {
        call: ts.CallExpression;
        values: ReadonlyMap<string, ts.Expression>;
        where: ts.Expression | undefined;
      }
    | undefined {
    const only =
      ts.isBlock(statement) && statement.statements.length === 1
        ? statement.statements[0]
        : statement;
    if (
      only === undefined ||
      !ts.isExpressionStatement(only) ||
      !ts.isCallExpression(only.expression)
    )
      return undefined;
    const call = only.expression;
    const { receiver, calls } = this.#syntax.chain(call);
    const values = this.#syntax.properties(calls[1]?.node.arguments[0]);
    return this.#syntax.sameIdentifier(receiver, transaction.parameter) &&
      calls.map(({ name }) => name).join('.') === expected &&
      this.#syntax.sameIdentifier(calls[0]?.node.arguments[0], table) &&
      values !== undefined
      ? { call, values, where: calls.find(({ name }) => name === 'where')?.node.arguments[0] }
      : undefined;
  }

  #localDeclaration(
    locals: readonly ts.VariableDeclaration[],
    value: ts.Expression | undefined,
  ): ts.VariableDeclaration | undefined {
    const matches =
      value !== undefined && ts.isIdentifier(value)
        ? locals.filter(({ name }) => this.#syntax.sameIdentifier(name, value))
        : [];
    return matches.length === 1 ? matches[0] : undefined;
  }

  #successGuard(statement: ts.Statement | undefined, local: string): boolean {
    if (
      statement === undefined ||
      !ts.isIfStatement(statement) ||
      statement.elseStatement !== undefined
    )
      return false;
    const { expression, thenStatement } = statement;
    return (
      ts.isBinaryExpression(expression) &&
      expression.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken &&
      this.#syntax.pathsMatch(expression.left, [local, 'changes']) &&
      this.#syntax.literal(expression.right) === 1 &&
      ts.isReturnStatement(thenStatement) &&
      thenStatement.expression?.kind === ts.SyntaxKind.FalseKeyword
    );
  }

  #statement(node: ts.Node): ts.VariableStatement | undefined {
    return ts.isVariableDeclaration(node) &&
      ts.isVariableDeclarationList(node.parent) &&
      ts.isVariableStatement(node.parent.parent)
      ? node.parent.parent
      : undefined;
  }

  #constVariables(statements: readonly ts.Statement[]): readonly ts.VariableDeclaration[] {
    return statements
      .filter(ts.isVariableStatement)
      .flatMap(({ declarationList }) =>
        (declarationList.flags & ts.NodeFlags.Const) === 0 ? [] : [...declarationList.declarations],
      );
  }

  #privateReturn(
    expression: ts.Expression,
    owner: ts.ClassDeclaration,
  ): { method: ts.MethodDeclaration; value: ts.Expression; call: ts.CallExpression } | undefined {
    if (
      !ts.isCallExpression(expression) ||
      !ts.isPropertyAccessExpression(expression.expression) ||
      expression.expression.expression.kind !== ts.SyntaxKind.ThisKeyword ||
      expression.questionDotToken !== undefined
    )
      return undefined;
    const name = expression.expression.name.text;
    const methods = owner.members
      .filter(ts.isMethodDeclaration)
      .filter(
        (node) =>
          this.#syntax.sameIdentifier(node.name, name) &&
          node.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.PrivateKeyword),
      );
    const [method] = methods;
    const statement = method?.body?.statements[0];
    return methods.length === 1 &&
      method?.body?.statements.length === 1 &&
      statement !== undefined &&
      ts.isReturnStatement(statement) &&
      statement.expression !== undefined
      ? { method, value: statement.expression, call: expression }
      : undefined;
  }

  #bindings(name: ts.BindingName | undefined, origin: string): Paths | undefined {
    if (name === undefined) return undefined;
    if (ts.isIdentifier(name)) return new Map([[name.text, origin]]);
    if (!ts.isObjectBindingPattern(name)) return undefined;
    const result = new Map<string, string>();
    for (const entry of name.elements) {
      const field = entry.propertyName ?? entry.name;
      if (
        entry.dotDotDotToken !== undefined ||
        entry.initializer !== undefined ||
        !ts.isIdentifier(field)
      )
        return undefined;
      const nested = this.#bindings(entry.name, `${origin}.${field.text}`);
      if (nested === undefined) return undefined;
      for (const [alias, original] of nested) {
        if (result.has(alias)) return undefined;
        result.set(alias, original);
      }
    }
    return result;
  }

  #origin(expression: ts.Expression | undefined, aliases: Paths): string | undefined {
    const path = this.#syntax.path(expression);
    return path === undefined ? undefined : this.#resolvePath(path, aliases);
  }

  #resolvePath(path: readonly string[], aliases: Paths): string | undefined {
    for (let length = path.length; length > 0; length--) {
      const base = aliases.get(path.slice(0, length).join('.'));
      if (base !== undefined) return [base, ...path.slice(length)].join('.');
    }
    return undefined;
  }

  #clock(value: ts.Expression | undefined): boolean {
    return (
      value !== undefined &&
      ts.isCallExpression(value) &&
      value.arguments.length === 0 &&
      this.#syntax.pathsMatch(value.expression, ['Date', 'now'])
    );
  }

  #sameDatabase(first: ts.NewExpression, second: ts.NewExpression): boolean {
    const a = first.arguments?.[0];
    const b = second.arguments?.[0];
    return a !== undefined && b !== undefined && this.#syntax.sameLocalValue(a, b);
  }
}
