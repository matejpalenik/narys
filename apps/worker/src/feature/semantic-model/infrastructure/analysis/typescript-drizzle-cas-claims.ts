import ts from 'typescript';
import type {
  DrizzleInsert,
  DrizzleTable,
  DrizzleTransaction,
  TypeScriptDrizzleSyntax,
} from './typescript-drizzle-syntax';
import { TypeScriptDrizzleWiring } from './typescript-drizzle-wiring';
import type { DrizzleHandoffSites, VerifiedDrizzleClaim } from './typescript-drizzle-work-claims';

type State = string | number;

interface OptionalScope {
  readonly parameter: ts.Identifier;
  readonly column: string;
}

interface Availability {
  readonly state: string;
  readonly waiting: readonly State[];
  readonly claimed: State;
  readonly due: string;
  readonly expiry: string;
  readonly clock: ts.Identifier;
}

interface Selection {
  readonly statement: ts.VariableStatement;
  readonly row: ts.Identifier;
  readonly transaction: DrizzleTransaction;
  readonly method: ts.MethodDeclaration;
  readonly table: ts.Identifier;
  readonly predicate: ts.Expression;
  readonly availability: Availability;
  readonly scope?: OptionalScope;
}

interface LeaseUpdate {
  readonly call: ts.CallExpression;
  readonly check: ts.Expression;
  readonly accepted: ts.Expression;
  readonly token: ts.Identifier;
  readonly values: ReadonlyMap<string, ts.Expression>;
  readonly outcome: ReadonlyMap<string, ts.Expression>;
}

/** Proves a single-table claim that rechecks eligibility and requires one successful update. */
export class TypeScriptDrizzleCasClaims {
  readonly #wiring: TypeScriptDrizzleWiring;
  readonly #syntax: TypeScriptDrizzleSyntax;

  public constructor(syntax: TypeScriptDrizzleSyntax) {
    this.#syntax = syntax;

    this.#wiring = new TypeScriptDrizzleWiring(syntax);
  }

  public prove(input: DrizzleHandoffSites): VerifiedDrizzleClaim | undefined {
    const tables = input.tables.flatMap((call) => this.#syntax.present(this.#syntax.table(call)));
    const writes = input.writes.flatMap((call) => this.#syntax.present(this.#syntax.insert(call)));
    const verified: VerifiedDrizzleClaim[] = [];
    for (const table of tables) {
      for (const write of writes) {
        const admission = this.#syntax.transaction(write.call);
        if (
          admission === undefined ||
          this.#storeTransaction(admission) === undefined ||
          !this.#syntax.sameIdentifier(write.receiver, admission.parameter) ||
          !this.#syntax.names(write.table, table.variable) ||
          (!table.generated && !write.values.has(table.primary))
        )
          continue;
        for (const selection of input.claims) {
          const proof = this.#claim(selection, table, write, admission, input);
          if (proof !== undefined) verified.push(proof);
        }
      }
    }
    return verified.length === 1 ? verified[0] : undefined;
  }

  #claim(
    call: ts.CallExpression,
    table: DrizzleTable,
    write: DrizzleInsert,
    admission: DrizzleTransaction,
    input: DrizzleHandoffSites,
  ): VerifiedDrizzleClaim | undefined {
    const selected = this.#selection(call, table, write);
    if (selected === undefined) return undefined;
    const updated = this.#update(selected, table, write);
    if (updated === undefined) return undefined;
    const { availability, scope } = selected;
    const due = write.values.get(availability.due);
    if (due === undefined) return undefined;
    // Values supplied with the queued work remain tied to the selected row. The due
    // clock, state and claim metadata serve scheduling and are checked separately.
    const pins = new Set([table.primary]);
    if (scope !== undefined) pins.add(scope.column);
    for (const [field, value] of write.values) {
      if (
        field !== availability.state &&
        this.#syntax.path(value) &&
        !this.#syntax.sameValue(value, due)
      )
        pins.add(field);
    }
    const fields = [...pins].flatMap((column) => {
      const key = table.columns.get(column);
      const outputs = [...updated.outcome].filter(([, value]) =>
        this.#syntax.pathsMatch(value, [selected.row.text, column]),
      );
      const [output] = outputs;
      return key === undefined ||
        outputs.length !== 1 ||
        output === undefined ||
        updated.values.has(column)
        ? []
        : [{ key, returned: output[0] }];
    });
    if (
      fields.length !== pins.size ||
      ![...updated.outcome.values()].some((value) =>
        this.#syntax.sameLocalValue(value, updated.token),
      )
    )
      return undefined;
    const matches = input.entries
      .flatMap((entry) => this.#wiring.calls(entry, selected.method))
      .filter(({ method }) => input.consumers.includes(method));
    const [bound] = matches;
    if (matches.length !== 1 || bound === undefined) return undefined;
    return {
      resource: table.name,
      keys: fields.map(({ key }) => key).sort(),
      mediator: table.declaration,
      write: write.call,
      admission: admission.call,
      claim: updated.call,
      condition: updated.check,
      entry: bound.entry,
      construction: bound.construction,
      lease: bound.invocation,
      returned: fields.map(({ returned }) => returned),
      dispatchConditions: [updated.accepted],
      sourceEvidence: [call, selected.predicate, updated.check],
    };
  }

  #selection(
    call: ts.CallExpression,
    table: DrizzleTable,
    write: DrizzleInsert,
  ): Selection | undefined {
    const { receiver, calls } = this.#syntax.chain(call);
    const [select, from, where, orderBy, limit, get] = calls;
    const predicate = where?.node.arguments[0];
    const reference = from?.node.arguments[0];
    const statement = this.#statement(call.parent);
    const row = this.#local(statement)?.name;
    const transaction = this.#syntax.transaction(call, { allowDeferred: true });
    const method = transaction === undefined ? undefined : this.#storeTransaction(transaction);
    if (
      calls.map(({ name }) => name).join('.') !== 'select.from.where.orderBy.limit.get' ||
      select?.node.arguments.length !== 0 ||
      from?.node.arguments.length !== 1 ||
      where?.node.arguments.length !== 1 ||
      limit?.node.arguments.length !== 1 ||
      get?.node.arguments.length !== 0 ||
      this.#syntax.literal(limit?.node.arguments[0]) !== 1 ||
      statement === undefined ||
      transaction === undefined ||
      method === undefined ||
      row === undefined ||
      !ts.isIdentifier(row) ||
      statement.parent !== transaction.body ||
      !this.#syntax.sameIdentifier(receiver, transaction.parameter) ||
      predicate === undefined ||
      reference === undefined ||
      !ts.isIdentifier(reference) ||
      !this.#syntax.names(reference, table.variable) ||
      orderBy === undefined ||
      !orderBy.node.arguments.every((argument) => this.#ordersColumn(argument, reference, table))
    )
      return undefined;
    const scoped = this.#selectionScope(predicate, reference);
    if (scoped === undefined || (scoped.scope && !write.values.has(scoped.scope.column)))
      return undefined;
    const readiness = ts.isIdentifier(scoped.readiness)
      ? this.#syntax.precedingConst(scoped.readiness, scoped.readiness.text)
      : scoped.readiness;
    // Checkpoint claim transactions may calculate the predicate before selecting the row.
    // The remaining statements must contain the guard and update, so the selected row stays intact.
    const statements = transaction.body.statements.slice(
      0,
      transaction.body.statements.indexOf(statement),
    );
    if (statements.some((prefix) => this.#local(prefix)?.initializer !== readiness))
      return undefined;
    const availability = this.#availability(readiness, reference.text, write);
    if (availability === undefined) return undefined;
    const supplied = method.parameters.map(({ name }) => name).filter(ts.isIdentifier);
    if (
      ![availability.clock, ...(scoped.scope ? [scoped.scope.parameter] : [])].every((parameter) =>
        supplied.some((name) => this.#syntax.sameLocalValue(name, parameter)),
      )
    )
      return undefined;
    return {
      statement,
      row,
      transaction,
      method,
      table: reference,
      predicate,
      availability,
      ...(scoped.scope === undefined ? {} : { scope: scoped.scope }),
    };
  }

  #ordersColumn(argument: ts.Expression, reference: ts.Identifier, table: DrizzleTable): boolean {
    const modifiers = [
      ...this.#syntax.operands(argument, 'asc'),
      ...this.#syntax.operands(argument, 'desc'),
    ];
    const expression = modifiers.length === 0 ? argument : modifiers[0];
    const column = this.#syntax.field(expression, reference.text);
    return modifiers.length <= 1 && column !== undefined && table.columns.has(column);
  }

  #storeTransaction(transaction: DrizzleTransaction): ts.MethodDeclaration | undefined {
    const method = this.#syntax.returnedMethod(transaction.call);
    if (method === undefined || !ts.isClassDeclaration(method.parent)) return undefined;
    const [constructor, duplicate] = method.parent.members.filter(ts.isConstructorDeclaration);
    const database = constructor?.parameters[0];
    return constructor !== undefined &&
      duplicate === undefined &&
      constructor.body?.statements.length === 0 &&
      database !== undefined &&
      ts.isIdentifier(database.name) &&
      ts.isParameterPropertyDeclaration(database, constructor) &&
      database.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ReadonlyKeyword) &&
      this.#syntax.pathsMatch(transaction.call.expression, [
        'this',
        database.name.text,
        'transaction',
      ])
      ? method
      : undefined;
  }

  #selectionScope(
    predicate: ts.Expression,
    table: ts.Identifier,
  ): { readiness: ts.Expression; scope?: OptionalScope } | undefined {
    if (!ts.isConditionalExpression(predicate)) return { readiness: predicate };
    const terms = this.#syntax.operands(predicate.whenFalse, 'and');
    const [filter, eligible] = terms;
    const scope = this.#scopeFilter(predicate.condition, filter, table);
    return terms.length === 2 &&
      eligible !== undefined &&
      scope !== undefined &&
      this.#syntax.sameLocalValue(predicate.whenTrue, eligible)
      ? { readiness: predicate.whenTrue, scope }
      : undefined;
  }

  #scopeFilter(
    test: ts.Expression,
    filter: ts.Expression | undefined,
    table: ts.Identifier,
  ): OptionalScope | undefined {
    const [field, parameter] = this.#syntax.operands(filter, 'eq', 2);
    const column = this.#syntax.field(field, table.text);
    if (
      !ts.isBinaryExpression(test) ||
      test.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken ||
      !this.#syntax.sameIdentifier(test.right, 'undefined') ||
      column === undefined ||
      parameter === undefined ||
      !ts.isIdentifier(parameter) ||
      !this.#syntax.sameLocalValue(test.left, parameter)
    )
      return undefined;
    return { column, parameter };
  }

  #availability(
    condition: ts.Expression | undefined,
    table: string,
    write: DrizzleInsert,
  ): Availability | undefined {
    const arms = this.#syntax.operands(condition, 'or');
    if (arms.length !== 2) return undefined;
    const predicates = arms.flatMap((arm) => {
      const terms = this.#syntax.operands(arm, 'and');
      if (terms.length !== 2) return [];
      const time = terms.find((term) => this.#syntax.operands(term, 'lte').length === 2);
      const states = terms.find((term) => term !== time);
      const [deadline, clock] = this.#syntax.operands(time, 'lte');
      const date = this.#syntax.field(deadline, table);
      if (
        states === undefined ||
        date === undefined ||
        clock === undefined ||
        !ts.isIdentifier(clock)
      )
        return [];
      const options = this.#syntax.split(states, 'or').map((option) => {
        const [column, value] = this.#syntax.operands(option, 'eq', 2);
        return { column: this.#syntax.field(column, table), value: this.#syntax.literal(value) };
      });
      const state = options[0]?.column;
      if (
        state === undefined ||
        options.some(({ column, value }) => column !== state || value === undefined)
      )
        return [];
      const accepted = options.flatMap(({ value }) => this.#syntax.present(value)).sort();
      return [{ state, accepted, date, clock }];
    });
    const ready = predicates.find(({ state, accepted, date }) => {
      const stored = this.#syntax.literal(write.values.get(state));
      return stored !== undefined && accepted.includes(stored) && write.values.has(date);
    });
    const active = predicates.find((predicate) => predicate !== ready);
    const [claimed] = active?.accepted ?? [];
    return ready !== undefined &&
      active?.state === ready.state &&
      active.accepted.length === 1 &&
      claimed !== undefined &&
      !ready.accepted.includes(claimed) &&
      ready.date !== active.date &&
      this.#syntax.sameLocalValue(ready.clock, active.clock)
      ? {
          state: ready.state,
          waiting: ready.accepted,
          claimed,
          due: ready.date,
          expiry: active.date,
          clock: ready.clock,
        }
      : undefined;
  }

  #update(selected: Selection, table: DrizzleTable, write: DrizzleInsert): LeaseUpdate | undefined {
    const { transaction, statement, row } = selected;
    const body = transaction.body.statements.slice(
      transaction.body.statements.indexOf(statement) + 1,
    );
    const [guard, fence, mutation, success, result] = body;
    if (
      body.length !== 5 ||
      !this.#syntax.guardsMissingRow(guard, row.text, { allowAlternatives: false })
    )
      return undefined;
    const token = this.#local(fence);
    const tokenName = token?.name;
    const saved = this.#local(mutation);
    const call = saved?.initializer;
    const fresh = token?.initializer;
    if (
      tokenName === undefined ||
      !ts.isIdentifier(tokenName) ||
      fresh === undefined ||
      !ts.isCallExpression(fresh) ||
      fresh.arguments.length !== 0 ||
      !this.#syntax.imported(fresh.expression, 'node:crypto', 'randomUUID') ||
      saved === undefined ||
      !ts.isIdentifier(saved.name) ||
      call === undefined ||
      !ts.isCallExpression(call) ||
      result === undefined ||
      !ts.isReturnStatement(result)
    )
      return undefined;
    const { receiver, calls } = this.#syntax.chain(call);
    const accepted = this.#guardChanges(success, saved.name);
    const check = calls[2]?.node.arguments[0];
    const values = this.#syntax.properties(calls[1]?.node.arguments[0]);
    const outcome = this.#syntax.properties(result.expression);
    if (
      !this.#syntax.sameIdentifier(receiver, transaction.parameter) ||
      calls.map(({ name }) => name).join('.') !== 'update.set.where.run' ||
      calls.some(({ node }, index) => node.arguments.length !== (index === 3 ? 0 : 1)) ||
      !this.#syntax.sameIdentifier(calls[0]?.node.arguments[0], selected.table) ||
      accepted === undefined ||
      check === undefined ||
      values === undefined ||
      outcome === undefined ||
      !this.#rechecksEligibility(check, selected, table, write) ||
      !this.#writesLease(values, selected, table, tokenName) ||
      ![...outcome.values()].every((value) =>
        this.#returnsLeaseValue(value, selected, table, tokenName, values),
      )
    )
      return undefined;
    return { call, check, accepted, token: tokenName, values, outcome };
  }

  #returnsLeaseValue(
    value: ts.Expression,
    selected: Selection,
    table: DrizzleTable,
    token: ts.Identifier,
    updates: ReadonlyMap<string, ts.Expression>,
  ): boolean {
    if (this.#syntax.sameLocalValue(value, token)) return true;
    const field = this.#syntax.field(value, selected.row.text);
    if (field !== undefined) return table.columns.has(field);
    if (
      !ts.isBinaryExpression(value) ||
      value.operatorToken.kind !== ts.SyntaxKind.PlusToken ||
      this.#syntax.literal(value.right) !== 1
    )
      return false;
    const counter = this.#syntax.field(value.left, selected.row.text);
    const update = counter === undefined ? undefined : updates.get(counter);
    return (
      counter !== undefined &&
      update !== undefined &&
      this.#increments(update, selected.table, counter)
    );
  }

  #rechecksEligibility(
    check: ts.Expression,
    selected: Selection,
    table: DrizzleTable,
    write: DrizzleInsert,
  ): boolean {
    const clauses = this.#syntax.operands(check, 'and');
    const [id, ...rest] = clauses;
    const [primary, row] = this.#syntax.operands(id, 'eq', 2);
    if (
      !this.#syntax.pathsMatch(primary, [selected.table.text, table.primary]) ||
      !this.#syntax.pathsMatch(row, [selected.row.text, table.primary])
    )
      return false;
    const scope = selected.scope;
    if (rest.length !== (scope === undefined ? 1 : 2)) return false;
    const [optional, readiness] = scope === undefined ? [undefined, rest[0]] : rest;
    if (scope !== undefined) {
      const spread =
        optional !== undefined && ts.isSpreadElement(optional) ? optional.expression : undefined;
      const condition =
        spread !== undefined && ts.isParenthesizedExpression(spread) ? spread.expression : spread;
      if (
        condition === undefined ||
        !ts.isConditionalExpression(condition) ||
        !ts.isArrayLiteralExpression(condition.whenTrue) ||
        condition.whenTrue.elements.length !== 0 ||
        !ts.isArrayLiteralExpression(condition.whenFalse) ||
        condition.whenFalse.elements.length !== 1
      )
        return false;
      const observed = this.#scopeFilter(
        condition.condition,
        condition.whenFalse.elements[0],
        selected.table,
      );
      if (
        observed?.column !== scope.column ||
        !this.#syntax.sameLocalValue(observed.parameter, scope.parameter)
      )
        return false;
    }
    const old = selected.availability;
    const current = this.#availability(readiness, selected.table.text, write);
    return (
      current !== undefined &&
      current.state === old.state &&
      current.claimed === old.claimed &&
      current.due === old.due &&
      current.expiry === old.expiry &&
      current.waiting.length === old.waiting.length &&
      current.waiting.every((state, index) => state === old.waiting[index]) &&
      this.#syntax.sameLocalValue(current.clock, old.clock)
    );
  }

  #writesLease(
    values: ReadonlyMap<string, ts.Expression>,
    selected: Selection,
    table: DrizzleTable,
    token: ts.Identifier,
  ): boolean {
    const { state, claimed, clock, expiry, due } = selected.availability;
    const until = values.get(expiry);
    if (
      this.#syntax.literal(values.get(state)) !== claimed ||
      until === undefined ||
      !ts.isBinaryExpression(until) ||
      until.operatorToken.kind !== ts.SyntaxKind.PlusToken ||
      !this.#syntax.sameLocalValue(until.left, clock) ||
      values.has(due)
    )
      return false;
    const duration = this.#syntax.constantNumber(until.right);
    if (duration === undefined || !Number.isSafeInteger(duration) || duration <= 0) return false;
    const fresh = [...values].filter(([, value]) => this.#syntax.sameLocalValue(value, token));
    const [field] = fresh;
    return (
      fresh.length === 1 &&
      field !== undefined &&
      table.nullable.has(field[0]) &&
      [...values].every(
        ([column, value]) =>
          column === state ||
          column === expiry ||
          column === field[0] ||
          this.#increments(value, selected.table, column),
      )
    );
  }

  #increments(value: ts.Expression, table: ts.Identifier, column: string): boolean {
    if (
      !ts.isTaggedTemplateExpression(value) ||
      !this.#syntax.imported(value.tag, 'drizzle-orm', 'sql') ||
      !ts.isTemplateExpression(value.template) ||
      value.template.head.text.trim() !== ''
    )
      return false;
    const [span] = value.template.templateSpans;
    return (
      value.template.templateSpans.length === 1 &&
      span !== undefined &&
      this.#syntax.pathsMatch(span.expression, [table.text, column]) &&
      span.literal.text.trim() === '+ 1'
    );
  }

  #guardChanges(
    statement: ts.Statement | undefined,
    row: ts.Identifier,
  ): ts.Expression | undefined {
    if (
      statement === undefined ||
      !ts.isIfStatement(statement) ||
      statement.elseStatement !== undefined
    )
      return undefined;
    const { expression, thenStatement } = statement;
    return ts.isBinaryExpression(expression) &&
      expression.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken &&
      this.#syntax.pathsMatch(expression.left, [row.text, 'changes']) &&
      this.#syntax.literal(expression.right) === 1 &&
      ts.isReturnStatement(thenStatement) &&
      (thenStatement.expression === undefined ||
        this.#syntax.sameIdentifier(thenStatement.expression, 'undefined'))
      ? expression
      : undefined;
  }

  #statement(node: ts.Node): ts.VariableStatement | undefined {
    return ts.isVariableDeclaration(node) &&
      ts.isVariableDeclarationList(node.parent) &&
      ts.isVariableStatement(node.parent.parent)
      ? node.parent.parent
      : undefined;
  }

  #local(statement: ts.Statement | undefined): ts.VariableDeclaration | undefined {
    if (statement === undefined || !ts.isVariableStatement(statement)) return undefined;
    const [declaration] = statement.declarationList.declarations;
    return statement.declarationList.declarations.length === 1 &&
      declaration !== undefined &&
      this.#syntax.isConst(declaration)
      ? declaration
      : undefined;
  }
}
