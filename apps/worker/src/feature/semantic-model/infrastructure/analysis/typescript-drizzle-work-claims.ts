import ts from 'typescript';
import type {
  DrizzleInsert as Insert,
  DrizzleQueryCall,
  DrizzleTable,
  DrizzleTransaction,
  RowPath,
  TypeScriptDrizzleSyntax,
} from './typescript-drizzle-syntax';

interface Claim {
  readonly transaction: DrizzleTransaction;
  readonly method: ts.MethodDeclaration;
  readonly call: ts.CallExpression;
  readonly condition: ts.Expression;
  readonly table: ts.Identifier;
  readonly updates: ReadonlyMap<string, ts.Expression>;
  readonly projections: ReadonlyMap<string, ts.Expression>;
  readonly join: DrizzleQueryCall | undefined;
  readonly alias: string;
  readonly row: ts.Identifier;
  readonly outcome: ts.Expression;
}

export interface DrizzleHandoffSites {
  readonly tables: readonly ts.CallExpression[];
  readonly writes: readonly ts.CallExpression[];
  readonly claims: readonly ts.CallExpression[];
  readonly entries: readonly ts.CallExpression[];
  readonly consumers: readonly ts.MethodDeclaration[];
}

export interface VerifiedDrizzleClaim {
  readonly resource: string;
  readonly keys: readonly string[];
  readonly mediator: ts.CallExpression;
  readonly write: ts.CallExpression;
  readonly admission: ts.CallExpression;
  readonly claim: ts.CallExpression;
  readonly condition: ts.Expression;
  readonly entry: ts.CallExpression;
  readonly construction: ts.NewExpression;
  readonly lease: ts.CallExpression;
  readonly returned: readonly string[];
  /** Requires dispatch to use the saved checkpoint field explicitly. */
  readonly requiresReturnedField?: boolean;
  readonly admissionDispatch?: {
    readonly invocation: ts.CallExpression;
    readonly ingress: ts.CallExpression;
  };
  readonly dispatchConditions?: readonly ts.Expression[];
  readonly sourceEvidence?: readonly ts.Node[];
}

type Conditions = { readonly state: boolean; readonly due: boolean };

/** Proves a query-builder work claim through its SQLite transaction and concrete consumer wiring. */
export class TypeScriptDrizzleWorkClaims {
  readonly #syntax: TypeScriptDrizzleSyntax;

  public constructor(syntax: TypeScriptDrizzleSyntax) {
    this.#syntax = syntax;
  }

  public prove(input: DrizzleHandoffSites): VerifiedDrizzleClaim | undefined {
    const tables = input.tables.flatMap((call) => this.#syntax.present(this.#syntax.table(call)));
    const inserts = input.writes.flatMap((call) => this.#syntax.present(this.#syntax.insert(call)));
    const claims = input.claims.flatMap((call) => this.#syntax.present(this.#claim(call)));
    const results: VerifiedDrizzleClaim[] = [];
    for (const table of tables) {
      for (const insert of inserts) {
        if (!this.#syntax.names(insert.table, table.variable)) continue;
        for (const claim of claims) {
          if (!this.#syntax.names(claim.table, table.variable)) continue;
          for (const consumer of input.consumers) {
            const result = this.#correlate(table, insert, claim, consumer, input.entries);
            if (result !== undefined) results.push(result);
          }
        }
      }
    }
    return results.length === 1 ? results[0] : undefined;
  }

  #correlate(
    table: DrizzleTable,
    write: Insert,
    claim: Claim,
    consumer: ts.MethodDeclaration,
    entries: readonly ts.CallExpression[],
  ): VerifiedDrizzleClaim | undefined {
    const admission = this.#syntax.transaction(write.call);
    if (
      admission === undefined ||
      !ts.isIdentifier(write.receiver) ||
      write.receiver.text !== admission.parameter ||
      (!table.generated && !write.values.has(table.primary)) ||
      !this.#claimsRow(claim, table.primary) ||
      !this.#conditions(claim.condition, write, claim).some(({ state, due }) => state && due)
    )
      return undefined;
    const primaryColumn = table.columns.get(table.primary);
    if (primaryColumn === undefined) return undefined;
    const join = this.#correlateJoin(write, claim, table, admission);
    if (join === undefined) return undefined;
    const keys = [primaryColumn, ...join.map(({ key }) => key)];
    const paths = [
      [[claim.row.text, claim.alias, table.primary]],
      ...join.map(({ paths }) => paths),
    ];
    const returned = this.#returned(claim, paths);
    if (returned.length === 0) return undefined;
    const wiring = this.#wiring(consumer, claim.method, entries);
    if (wiring === undefined) return undefined;
    return {
      resource: table.name,
      keys: [...new Set(keys)].sort(),
      mediator: table.declaration,
      write: write.call,
      admission: admission.call,
      claim: claim.call,
      condition: claim.condition,
      ...wiring,
      returned,
    };
  }

  #claim(select: ts.CallExpression): Claim | undefined {
    const { receiver, calls } = this.#syntax.chain(select);
    if (
      !/^select\.from(?:\.innerJoin)?\.where(?:\.orderBy)?\.get$/u.test(
        calls.map(({ name }) => name).join('.'),
      )
    )
      return undefined;
    const table = calls[1]?.node.arguments[0];
    const projections = this.#syntax.properties(calls[0]?.node.arguments[0]);
    const condition = calls.find(({ name }) => name === 'where')?.node.arguments[0];
    const transaction = this.#syntax.transaction(select);
    const declaration = select.parent;
    if (
      table === undefined ||
      !ts.isIdentifier(table) ||
      projections === undefined ||
      condition === undefined ||
      transaction === undefined ||
      !ts.isIdentifier(receiver) ||
      receiver.text !== transaction.parameter ||
      !ts.isVariableDeclaration(declaration) ||
      !ts.isIdentifier(declaration.name) ||
      !this.#syntax.isConst(declaration)
    )
      return undefined;
    const statement = declaration.parent.parent;
    const returnCall = transaction.call.parent;
    if (
      !ts.isVariableStatement(statement) ||
      statement.parent !== transaction.body ||
      !ts.isReturnStatement(returnCall) ||
      !ts.isBlock(returnCall.parent) ||
      !ts.isMethodDeclaration(returnCall.parent.parent)
    )
      return undefined;
    const row = declaration.name;
    const remaining = transaction.body.statements.slice(
      transaction.body.statements.indexOf(statement) + 1,
    );
    const guard = remaining.findIndex((entry) => this.#syntax.guardsMissingRow(entry, row.text));
    const [projected] = [...projections].filter(([, value]) =>
      this.#syntax.sameIdentifier(value, table),
    );
    if (
      guard !== 0 ||
      projected === undefined ||
      [...projections.values()].filter((value) => this.#syntax.sameIdentifier(value, table))
        .length !== 1
    )
      return undefined;
    const outcomes = remaining
      .filter(ts.isReturnStatement)
      .flatMap(({ expression }) => this.#syntax.present(expression));
    const [outcome] = outcomes;
    if (outcome === undefined || outcomes.length !== 1) return undefined;
    const updates = remaining.slice(guard + 1).flatMap((entry) => {
      if (
        !ts.isExpressionStatement(entry) ||
        !ts.isCallExpression(entry.expression) ||
        entry.getEnd() > outcome.getStart()
      )
        return [];
      const chain = this.#syntax.chain(entry.expression);
      if (
        !ts.isIdentifier(chain.receiver) ||
        chain.receiver.text !== transaction.parameter ||
        chain.calls.map(({ name }) => name).join('.') !== 'update.set.where.run' ||
        !this.#syntax.sameIdentifier(chain.calls[0]?.node.arguments[0], table)
      )
        return [];
      const values = this.#syntax.properties(chain.calls[1]?.node.arguments[0]);
      return values === undefined ? [] : [{ call: entry.expression, values }];
    });
    const [update] = updates;
    if (updates.length !== 1 || update === undefined) return undefined;
    const updateIndex = remaining.findIndex((entry) => entry === update.call.parent);
    if (
      updateIndex < 1 ||
      !remaining.slice(1, updateIndex).every((entry) => this.#claimLocal(entry)) ||
      remaining.slice(updateIndex + 1).some((entry) => entry !== outcome.parent)
    )
      return undefined;
    return {
      call: update.call,
      updates: update.values,
      condition,
      table,
      transaction,
      method: returnCall.parent.parent,
      projections,
      row,
      outcome,
      alias: projected[0],
      join: calls.find(({ name }) => name === 'innerJoin'),
    };
  }

  #claimsRow(claim: Claim, primary: string): boolean {
    const predicate = this.#syntax.chain(claim.call).calls[2]?.node.arguments[0];
    if (
      predicate === undefined ||
      !ts.isCallExpression(predicate) ||
      !this.#syntax.imported(predicate.expression, 'drizzle-orm', 'eq')
    )
      return false;
    const [left, right] = predicate.arguments;
    return (
      this.#syntax.pathsMatch(left, [claim.table.text, primary]) &&
      this.#syntax.pathsMatch(right, [claim.row.text, claim.alias, primary])
    );
  }

  #conditions(value: ts.Expression, write: Insert, claim: Claim): readonly Conditions[] {
    const neutral = { state: false, due: false };
    if (
      ts.isConditionalExpression(value) &&
      ts.isIdentifier(value.whenTrue) &&
      value.whenTrue.text === 'undefined'
    ) {
      const { condition, whenFalse } = value;
      if (
        !ts.isBinaryExpression(condition) ||
        condition.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken ||
        !ts.isIdentifier(condition.left) ||
        !this.#syntax.sameIdentifier(condition.right, 'undefined') ||
        !ts.isCallExpression(whenFalse) ||
        !this.#syntax.imported(whenFalse.expression, 'drizzle-orm', 'eq')
      )
        return [];
      const [field, parameter] = whenFalse.arguments;
      const column = this.#syntax.field(field, claim.table.text);
      return column !== undefined &&
        write.values.has(column) &&
        this.#syntax.sameIdentifier(parameter, condition.left)
        ? [neutral]
        : [];
    }
    if (!ts.isCallExpression(value)) return [];
    if (this.#syntax.imported(value.expression, 'drizzle-orm', 'or'))
      return value.arguments.flatMap((term) => this.#conditions(term, write, claim));
    if (this.#syntax.imported(value.expression, 'drizzle-orm', 'and')) {
      let joined: readonly Conditions[] = [neutral];
      for (const term of value.arguments) {
        const available = this.#conditions(term, write, claim);
        const distinct = new Map<string, Conditions>();
        for (const left of joined)
          for (const right of available) {
            const result = { state: left.state || right.state, due: left.due || right.due };
            distinct.set(`${result.state}:${result.due}`, result);
          }
        joined = [...distinct.values()];
      }
      return joined;
    }
    const [field, matcher] = value.arguments;
    const column = this.#syntax.field(field, claim.table.text);
    if (column === undefined || matcher === undefined || !write.values.has(column)) return [];
    if (this.#syntax.imported(value.expression, 'drizzle-orm', 'eq')) {
      const inserted = this.#syntax.literal(write.values.get(column));
      const expected = this.#syntax.literal(matcher);
      if (inserted === undefined || inserted !== expected) return [];
      const updated = this.#syntax.literal(claim.updates.get(column));
      return [{ state: updated !== undefined && updated !== inserted, due: false }];
    }
    if (!this.#syntax.imported(value.expression, 'drizzle-orm', 'lte')) return [];
    const earlier = this.#syntax.literal(write.values.get(column));
    const later = this.#syntax.literal(matcher);
    return typeof earlier === 'number' && typeof later === 'number' && earlier > later
      ? []
      : [{ state: false, due: true }];
  }

  #correlateJoin(
    write: Insert,
    claim: Claim,
    table: DrizzleTable,
    admission: DrizzleTransaction,
  ): { key: string; paths: readonly RowPath[] }[] | undefined {
    if (claim.join === undefined) return [];
    const [foreign, condition] = claim.join.node.arguments;
    if (foreign === undefined || !ts.isIdentifier(foreign) || condition === undefined)
      return undefined;
    const foreignProjection = [...claim.projections].filter(([, entry]) =>
      this.#syntax.sameIdentifier(entry, foreign),
    );
    const [projected] = foreignProjection;
    if (foreignProjection.length !== 1 || projected === undefined) return undefined;
    const imported = this.#syntax.imports(foreign);
    const schema =
      imported === undefined ? undefined : this.#syntax.importFile(foreign, imported.module);
    const foreignTable = schema?.statements
      .filter(ts.isVariableStatement)
      .flatMap((statement) => [...statement.declarationList.declarations])
      .find(
        (declaration) =>
          ts.isIdentifier(declaration.name) && declaration.name.text === imported?.name,
      );
    if (foreignTable === undefined || !ts.isIdentifier(foreignTable.name)) return undefined;
    const foreignName = foreignTable.name;
    let enclosing: ts.Node = write.call;
    while (enclosing.parent !== admission.body) enclosing = enclosing.parent;
    const prior = admission.body.statements.flatMap((statement) => {
      if (
        statement.getEnd() > enclosing.getStart() ||
        !ts.isExpressionStatement(statement) ||
        !ts.isCallExpression(statement.expression)
      )
        return [];
      const candidate = this.#syntax.insert(statement.expression);
      return candidate !== undefined &&
        this.#syntax.names(candidate.table, foreignName) &&
        this.#syntax.sameIdentifier(candidate.receiver, admission.parameter)
        ? [candidate]
        : [];
    });
    const [associated] = prior;
    if (prior.length !== 1 || associated === undefined) return undefined;
    const terms =
      ts.isCallExpression(condition) &&
      this.#syntax.imported(condition.expression, 'drizzle-orm', 'and')
        ? condition.arguments
        : [condition];
    const joined: { key: string; paths: readonly RowPath[] }[] = [];
    for (const term of terms) {
      if (
        !ts.isCallExpression(term) ||
        !this.#syntax.imported(term.expression, 'drizzle-orm', 'eq')
      )
        return undefined;
      const [left, right] = term.arguments;
      const own =
        this.#syntax.field(left, claim.table.text) ?? this.#syntax.field(right, claim.table.text);
      const other =
        this.#syntax.field(left, foreign.text) ?? this.#syntax.field(right, foreign.text);
      if (own === undefined || other === undefined) return undefined;
      const key = table.columns.get(own);
      const a = write.values.get(own);
      const b = associated.values.get(other);
      if (key === undefined || a === undefined || b === undefined || !this.#syntax.sameValue(a, b))
        return undefined;
      joined.push({
        key,
        paths: [
          [claim.row.text, claim.alias, own],
          [claim.row.text, projected[0], other],
        ],
      });
    }
    return joined.length > 0 ? joined : undefined;
  }

  #returned(claim: Claim, keys: readonly (readonly RowPath[])[]): readonly string[] {
    const result = this.#syntax.properties(claim.outcome);
    if (result === undefined) return [];
    const returned: string[] = [];
    for (const [field, value] of result) {
      let paths = this.#returnPaths(value);
      if (
        ts.isCallExpression(value) &&
        ts.isPropertyAccessExpression(value.expression) &&
        value.expression.expression.kind === ts.SyntaxKind.ThisKeyword &&
        ts.isClassDeclaration(claim.method.parent)
      ) {
        const memberName = value.expression.name.text;
        const members = claim.method.parent.members.filter(
          (member): member is ts.MethodDeclaration =>
            ts.isMethodDeclaration(member) &&
            ts.isIdentifier(member.name) &&
            member.name.text === memberName &&
            member.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.PrivateKeyword) === true,
        );
        const [method] = members;
        const statement = method?.body?.statements[0];
        if (
          members.length === 1 &&
          method?.body?.statements.length === 1 &&
          statement !== undefined &&
          ts.isReturnStatement(statement) &&
          statement.expression !== undefined
        ) {
          const forwarding = new Map<string, RowPath>();
          for (const [index, parameter] of method.parameters.entries()) {
            const argument = this.#syntax.path(value.arguments[index]);
            if (ts.isIdentifier(parameter.name) && argument !== undefined)
              forwarding.set(parameter.name.text, argument);
          }
          paths = this.#returnPaths(statement.expression).flatMap(([parameter, ...rest]) => {
            const actual = parameter === undefined ? undefined : forwarding.get(parameter);
            return actual === undefined ? [] : [[...actual, ...rest]];
          });
        }
      }
      if (
        keys.every((equivalent) =>
          equivalent.some((key) =>
            paths.some(
              (path) => path.length <= key.length && path.every((part, i) => part === key[i]),
            ),
          ),
        )
      )
        returned.push(field);
    }
    return returned;
  }

  #returnPaths(expression: ts.Expression): readonly RowPath[] {
    const direct = this.#syntax.path(expression);
    if (direct !== undefined) return [direct];
    if (!ts.isObjectLiteralExpression(expression)) return [];
    const entries = new Map<string, ts.Expression>();
    const alternatives: ReadonlyMap<string, ts.Expression>[] = [];
    for (const property of expression.properties) {
      if (ts.isSpreadAssignment(property)) {
        const spread = ts.isParenthesizedExpression(property.expression)
          ? property.expression.expression
          : property.expression;
        const additions =
          ts.isBinaryExpression(spread) &&
          spread.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
            ? this.#syntax.properties(spread.right)
            : undefined;
        if (additions === undefined) return [];
        alternatives.push(additions);
      } else if (
        (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) &&
        ts.isIdentifier(property.name)
      ) {
        if (entries.has(property.name.text)) return [];
        entries.set(
          property.name.text,
          ts.isPropertyAssignment(property) ? property.initializer : property.name,
        );
      } else return [];
    }
    if (alternatives.some((option) => [...option.keys()].some((key) => entries.has(key))))
      return [];
    return [...entries.values()].flatMap((value) => this.#returnPaths(value));
  }

  #wiring(
    consumer: ts.MethodDeclaration,
    claim: ts.MethodDeclaration,
    calls: readonly ts.CallExpression[],
  ):
    | { entry: ts.CallExpression; construction: ts.NewExpression; lease: ts.CallExpression }
    | undefined {
    const consumerClass = consumer.parent;
    const storeClass = claim.parent;
    if (
      !ts.isClassDeclaration(consumerClass) ||
      consumerClass.name === undefined ||
      !ts.isClassDeclaration(storeClass) ||
      storeClass.name === undefined ||
      !ts.isIdentifier(consumer.name) ||
      !ts.isIdentifier(claim.name) ||
      consumer.body === undefined
    )
      return undefined;
    const consumerName = consumerClass.name;
    const storeName = storeClass.name;
    const constructor = consumerClass.members.find(ts.isConstructorDeclaration);
    const parameter = constructor?.parameters[0];
    if (
      constructor?.body?.statements.length !== 0 ||
      parameter === undefined ||
      !ts.isIdentifier(parameter.name) ||
      !parameter.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ReadonlyKeyword)
    )
      return undefined;
    const dependencyName = parameter.name.text;
    const claimMethod = claim.name.text;
    const leaseCalls = consumer.body.statements.flatMap((statement) =>
      ts.isVariableStatement(statement)
        ? [...statement.declarationList.declarations].flatMap(({ initializer }) => {
            if (initializer === undefined || !ts.isCallExpression(initializer)) return [];
            const path = this.#syntax.path(initializer.expression);
            return path?.length === 4 &&
              path[0] === 'this' &&
              path[1] === dependencyName &&
              path[3] === claimMethod &&
              path[2] !== undefined
              ? [{ lease: initializer, field: path[2] }]
              : [];
          })
        : [],
    );
    const [selected] = leaseCalls;
    if (leaseCalls.length !== 1 || selected === undefined) return undefined;
    const candidates = calls.flatMap((entry) => {
      if (
        !ts.isPropertyAccessExpression(entry.expression) ||
        entry.expression.name.text !== consumer.name.getText() ||
        !ts.isIdentifier(entry.expression.expression)
      )
        return [];
      const local = entry.expression.expression.text;
      const declared = this.#syntax.precedingConst(entry, local);
      if (
        declared === undefined ||
        !ts.isNewExpression(declared) ||
        !ts.isIdentifier(declared.expression) ||
        !this.#syntax.names(declared.expression, consumerName)
      )
        return [];
      const dependencies = this.#syntax.properties(declared.arguments?.[0]);
      const construction = dependencies?.get(selected.field);
      return construction !== undefined &&
        ts.isNewExpression(construction) &&
        ts.isIdentifier(construction.expression) &&
        this.#syntax.names(construction.expression, storeName)
        ? [{ entry, construction, lease: selected.lease }]
        : [];
    });
    return candidates.length === 1 ? candidates[0] : undefined;
  }

  #claimLocal(statement: ts.Statement): boolean {
    if (
      !ts.isVariableStatement(statement) ||
      (statement.declarationList.flags & ts.NodeFlags.Const) === 0
    )
      return false;
    return statement.declarationList.declarations.every(
      ({ name, initializer }) =>
        ts.isIdentifier(name) &&
        initializer !== undefined &&
        (this.#syntax.literal(initializer) !== undefined ||
          (ts.isCallExpression(initializer) &&
            initializer.arguments.length === 0 &&
            this.#syntax.imported(initializer.expression, 'node:crypto', 'randomUUID'))),
    );
  }
}
