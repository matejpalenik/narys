interface TableDefinition {
  readonly table: string;
  readonly columns: ReadonlyMap<string, string>;
  readonly primary: readonly string[];
  readonly types: ReadonlyMap<string, string>;
  readonly required: readonly string[];
  readonly checks: readonly (readonly string[])[];
}

interface InsertStatement {
  readonly table: string;
  readonly values: ReadonlyMap<string, string>;
  readonly complete: boolean;
}

interface ClaimStatement {
  readonly table: string;
  readonly updates: ReadonlyMap<string, string>;
  readonly selection: readonly string[];
  readonly returned: readonly string[];
}

interface LockedClaimStatement {
  readonly table: string;
  readonly partition: string;
  readonly selected: string;
  readonly state: string;
  readonly waiting: string;
  readonly due: string;
  readonly token: string;
  readonly expiry: string;
  readonly returned: readonly string[];
  readonly bindings: {
    readonly selectPartition: number;
    readonly updatePartition: number;
    readonly due: number;
    readonly expired: number;
    readonly token: number;
    readonly expires: number;
  };
}

const sqlName = /^[a-z_][a-z_0-9]*$/u;
const queueState = /^'[a-z_][a-z_0-9]*'$/u;
const lockedEligibility = new RegExp(
  [
    String.raw`^(?<alias>[a-z_][a-z_0-9]*) \. (?<partition>[a-z_][a-z_0-9]*) = \?(?<selectPartition>\d+)`,
    String.raw`and \k<alias> \. (?<state>[a-z_][a-z_0-9]*) = (?<waiting>'[a-z_][a-z_0-9]*')`,
    String.raw`and \k<alias> \. (?<due>[a-z_][a-z_0-9]*) <= \?(?<dueBinding>\d+)`,
    String.raw`and \( \k<alias> \. (?<expiry>[a-z_][a-z_0-9]*) is null or \k<alias> \. \k<expiry> <= \?(?<expired>\d+) \)$`,
  ].join(' '),
  'u',
);

/** Recognizes the SQL subset that can establish work identity and an atomic claim. */
export class SqlWorkCorrelation {
  public static correlate(
    schema: string,
    write: string,
    receive: string,
  ): { resource: string; keys: string[]; returned: string[]; discriminator: string[] } | undefined {
    const table = SqlWorkCorrelation.#definition(schema);
    const insert = SqlWorkCorrelation.#insert(write);
    const claim = SqlWorkCorrelation.#claim(receive);
    if (
      table === undefined ||
      insert === undefined ||
      claim === undefined ||
      table.table !== insert.table ||
      table.table !== claim.table ||
      table.primary.some(
        (column) => !insert.values.has(column) || !claim.selection.includes(column),
      )
    )
      return undefined;
    const changed = [...claim.updates].filter(([column, value]) => {
      const previous = insert.values.get(column) ?? table.columns.get(column);
      return table.columns.has(column) && value !== previous;
    });
    const eligibility = changed.some(([column]) =>
      claim.selection.some(
        (token, index) =>
          token === column &&
          ['=', 'is', '<', '>', '<=', '>='].includes(claim.selection[index + 1] ?? ''),
      ),
    );
    if (!eligibility) return undefined;

    const discriminator = new Set<string>();
    for (const [index, column] of claim.selection.entries()) {
      const expected = claim.selection[index + 2];
      if (
        !table.columns.has(column) ||
        claim.selection[index + 1] !== '=' ||
        expected === undefined ||
        !SqlWorkCorrelation.#literal(expected)
      )
        continue;
      const value = insert.values.get(column) ?? table.columns.get(column);
      if (value !== expected) return undefined;
      if (!claim.updates.has(column)) discriminator.add(`${column}=${value}`);
    }
    const returned = table.primary.flatMap((column) => {
      if (claim.returned.includes('*')) return [column];
      const at = claim.returned.indexOf(column);
      if (at < 0) return [];
      const alias = claim.returned[at + 2];
      return [claim.returned[at + 1] === 'as' && alias !== undefined ? alias : column];
    });
    if (returned.length === 0) return undefined;
    return {
      resource: table.table,
      keys: [...table.primary].sort(),
      returned,
      discriminator: [...discriminator].sort(),
    };
  }

  /** Correlates a composite row key across an insert and a single locked PostgreSQL claim. */
  public static correlateLocked(schema: string, write: string, receive: string) {
    const table = SqlWorkCorrelation.#definition(schema, true);
    const insert = SqlWorkCorrelation.#insert(write, true);
    const claim = SqlWorkCorrelation.#lockedClaim(receive);
    if (
      table === undefined ||
      insert === undefined ||
      claim === undefined ||
      table.table !== insert.table ||
      table.table !== claim.table ||
      !insert.complete ||
      table.primary.length !== 2 ||
      !table.primary.includes(claim.partition) ||
      !table.primary.includes(claim.selected) ||
      [claim.partition, claim.selected, claim.state, claim.token].some(
        (column) => table.types.get(column) !== 'text',
      ) ||
      [claim.due, claim.expiry].some((column) => table.types.get(column) !== 'bigint') ||
      table.required.some(
        (column) => (insert.values.get(column) ?? table.columns.get(column)) === 'null',
      ) ||
      ![...table.primary, claim.due].every((column) =>
        /^\?\d+$/u.test(insert.values.get(column) ?? ''),
      ) ||
      [...insert.values.values()].some(
        (value) => !/^(?:\?\d+|[+-]?\d+(?:\.\d+)?|null|true|false|'(?:[^']|'')*')$/u.test(value),
      ) ||
      (insert.values.get(claim.state) ?? table.columns.get(claim.state)) !== claim.waiting ||
      [claim.token, claim.expiry].some(
        (column) => (insert.values.get(column) ?? table.columns.get(column)) !== 'null',
      )
    )
      return undefined;
    const queued = new Map([...table.columns, ...insert.values]);
    const locked = new Map(queued);
    locked.set(claim.token, '?1');
    locked.set(claim.expiry, '?1');
    if (
      table.checks.some(
        (check) =>
          SqlWorkCorrelation.#checkValue(check, queued, claim.state, table.types) !== true ||
          SqlWorkCorrelation.#checkValue(check, locked, claim.state, table.types) !== true,
      )
    )
      return undefined;
    return {
      resource: table.table,
      keys: [...table.primary].sort(),
      returned: claim.returned,
      discriminator: [`${claim.state}=${claim.waiting}`],
      bindings: claim.bindings,
    };
  }

  static #lockedClaim(sql: string): LockedClaimStatement | undefined {
    const tokens = SqlWorkCorrelation.#tokens(sql, true);
    if (tokens === undefined || tokens.includes(';')) return undefined;
    const [withKeyword, cte, as, open, select, alias, dot, selected, from, table, fromAlias] =
      tokens;
    if (
      withKeyword !== 'with' ||
      as !== 'as' ||
      open !== '(' ||
      select !== 'select' ||
      alias === undefined ||
      dot !== '.' ||
      selected === undefined ||
      from !== 'from' ||
      table === undefined ||
      cte === undefined ||
      fromAlias !== alias ||
      ![cte, table, alias, selected].every((name) => sqlName.test(name))
    )
      return undefined;
    const update = SqlWorkCorrelation.#atTopLevel(tokens, 'update', 0);
    const where = tokens.indexOf('where', 11);
    const order = tokens.indexOf('order', where + 1);
    const limit = tokens.indexOf('limit', order + 1);
    if (
      where < 11 ||
      order <= where ||
      limit <= order + 2 ||
      update <= limit ||
      tokens.slice(limit, update).join(' ') !== `limit 1 for update of ${alias} skip locked )` ||
      tokens[order + 1] !== 'by' ||
      tokens
        .slice(order + 2, limit)
        .some((token) => !sqlName.test(token) && !['.', ',', '<>', '"C"'].includes(token)) ||
      !SqlWorkCorrelation.#lockedJoin(tokens.slice(11, where), alias)
    )
      return undefined;
    const eligibility = lockedEligibility.exec(tokens.slice(where + 1, order).join(' '))?.groups;
    const partition = eligibility?.partition;
    const state = eligibility?.state;
    const waiting = eligibility?.waiting;
    const due = eligibility?.due;
    const expiry = eligibility?.expiry;
    if (
      eligibility?.alias !== alias ||
      partition === undefined ||
      partition === selected ||
      state === undefined ||
      waiting === undefined ||
      due === undefined ||
      expiry === undefined
    )
      return undefined;

    const assignments = SqlWorkCorrelation.#atTopLevel(tokens, 'from', update + 4);
    const returning = SqlWorkCorrelation.#atTopLevel(tokens, 'returning', assignments + 2);
    if (
      tokens.slice(update, update + 4).join(' ') !== `update ${table} ${alias} set` ||
      assignments !== update + 11 ||
      returning !== assignments + 16 ||
      tokens.slice(assignments, assignments + 7).join(' ') !==
        `from ${cte} where ${alias} . ${partition} =` ||
      tokens.slice(assignments + 8, returning).join(' ') !==
        `and ${alias} . ${selected} = ${cte} . ${selected}`
    )
      return undefined;
    const [token, eqToken, tokenParam, comma, expiryColumn, eqExpiry, expiryParam] = tokens.slice(
      update + 4,
      assignments,
    );
    const updatePartition = tokens[assignments + 7];
    if (
      token === undefined ||
      !sqlName.test(token) ||
      eqToken !== '=' ||
      comma !== ',' ||
      expiryColumn !== expiry ||
      eqExpiry !== '=' ||
      new Set([partition, selected, state, due, token, expiry]).size !== 6
    )
      return undefined;
    const binding = (param?: string) =>
      /^\?\d+$/u.test(param ?? '') ? Number(param?.slice(1)) - 1 : -1;
    const bindings = {
      selectPartition: Number(eligibility.selectPartition) - 1,
      updatePartition: binding(updatePartition),
      due: Number(eligibility.dueBinding) - 1,
      expired: Number(eligibility.expired) - 1,
      token: binding(tokenParam),
      expires: binding(expiryParam),
    };
    const returned = SqlWorkCorrelation.#lockedReturning(tokens.slice(returning + 1), alias, [
      partition,
      selected,
    ]);
    if (
      returned === undefined ||
      Object.values(bindings).some((index) => !Number.isSafeInteger(index) || index < 0)
    )
      return undefined;
    return { table, partition, selected, state, waiting, due, token, expiry, returned, bindings };
  }

  static #lockedJoin(tokens: readonly string[], alias: string): boolean {
    if (tokens.length === 0) return true;
    const [left, join, table, joined, on, first, dot, field, equal, second, separator, target] =
      tokens;
    return (
      tokens.length === 12 &&
      left === 'left' &&
      join === 'join' &&
      on === 'on' &&
      first === joined &&
      second === alias &&
      dot === '.' &&
      separator === '.' &&
      equal === '=' &&
      field === target &&
      table !== undefined &&
      joined !== undefined &&
      joined !== alias &&
      field !== undefined &&
      [table, joined, field].every((name) => sqlName.test(name))
    );
  }

  static #lockedReturning(
    tokens: readonly string[],
    alias: string,
    key: readonly string[],
  ): string[] | undefined {
    const list = SqlWorkCorrelation.#arguments(['(', ...tokens, ')'], 0);
    if (list === undefined || list.end !== tokens.length + 1) return undefined;
    const seen = new Set<string>();
    const returned = new Map<string, string>();
    for (const expression of list.items) {
      const as = SqlWorkCorrelation.#atTopLevel(expression, 'as', 0);
      const value = as === -1 ? expression : expression.slice(0, as);
      const [owner, dot, column] = value;
      const direct = owner === alias && dot === '.' && column !== undefined && value.length === 3;
      const label = as === -1 ? (direct ? column : undefined) : expression[as + 1];
      if (
        label === undefined ||
        (as >= 0 && as !== expression.length - 2) ||
        !/^(?:[a-z_][a-z_0-9]*|"[a-zA-Z_][a-zA-Z_0-9]*")$/u.test(label)
      )
        return undefined;
      const name = label.replace(/^"|"$/g, '');
      if (seen.has(name)) return undefined;
      seen.add(name);
      if (direct && key.includes(column)) returned.set(column, name);
    }
    return returned.size === key.length ? [...returned.values()] : undefined;
  }

  static #definition(sql: string, postgres = false): TableDefinition | undefined {
    const tokens = SqlWorkCorrelation.#tokens(sql, postgres);
    if (tokens?.[0] !== 'create' || tokens[1] !== 'table') return undefined;
    const index = tokens.slice(2, 5).join(' ') === 'if not exists' ? 5 : 2;
    const table = tokens[index];
    const definitions = SqlWorkCorrelation.#arguments(tokens, index + 1);
    if (table === undefined || definitions === undefined) return undefined;
    if (postgres && tokens.slice(definitions.end + 1).some((token) => token !== ';'))
      return undefined;
    const columns = new Map<string, string>();
    const primary = new Set<string>();
    const types = new Map<string, string>();
    const required: string[] = [];
    const checks: (readonly string[])[] = [];
    for (const parts of definitions.items) {
      if (postgres) {
        if (SqlWorkCorrelation.#atTopLevel(parts, 'collate', 0) !== -1) return undefined;
        let index = SqlWorkCorrelation.#atTopLevel(parts, 'check', 0);
        while (index >= 0) {
          const parsed = SqlWorkCorrelation.#arguments(parts, index + 1);
          const [condition] = parsed?.items ?? [];
          if (parsed === undefined || condition === undefined || parsed.items.length !== 1)
            return undefined;
          checks.push(condition);
          index = SqlWorkCorrelation.#atTopLevel(parts, 'check', parsed.end + 1);
        }
      }
      let [column] = parts;
      if (column === 'constraint') column = parts[2];
      if (column === 'primary') {
        const keyList = SqlWorkCorrelation.#arguments(parts, parts.indexOf('('));
        for (const [key] of keyList?.items ?? []) if (key !== undefined) primary.add(key);
        continue;
      }
      if (column === undefined || ['foreign', 'unique', 'check'].includes(column)) continue;
      const defaultIndex = postgres
        ? SqlWorkCorrelation.#atTopLevel(parts, 'default', 2)
        : parts.indexOf('default');
      const value = defaultIndex < 0 ? 'null' : (parts[defaultIndex + 1] ?? '');
      if (postgres && defaultIndex >= 0) {
        const following = parts[defaultIndex + 2];
        if (
          !/^(?:[+-]?\d+(?:\.\d+)?|null|true|false|'(?:[^']|'')*')$/u.test(value) ||
          (following !== undefined &&
            !['check', 'not', 'null', 'unique', 'references', 'primary', 'constraint'].includes(
              following,
            ))
        )
          return undefined;
      }
      if (postgres) {
        const type = parts[1];
        if (type !== undefined) types.set(column, type);
        if (parts.some((token, offset) => token === 'not' && parts[offset + 1] === 'null'))
          required.push(column);
      }
      columns.set(column, value);
      if (parts.some((token, i) => token === 'primary' && parts[i + 1] === 'key'))
        primary.add(column);
    }
    if (primary.size === 0 || [...primary].some((column) => !columns.has(column))) return undefined;
    return { table, columns, primary: [...primary], types, required, checks };
  }

  /** Checks a small SQL subset. Null is Boolean UNKNOWN and undefined means unverified. */
  static #checkValue(
    tokens: readonly string[],
    row: ReadonlyMap<string, string>,
    state: string,
    types: TableDefinition['types'],
  ): string | boolean | null | undefined {
    const [first] = tokens;
    if (first === undefined) return undefined;
    if (tokens.length === 1) {
      if (first === 'true' || first === 'false') return first === 'true';
      const value = first === state ? row.get(state) : first;
      return queueState.test(value ?? '') ? value : undefined;
    }
    const group = SqlWorkCorrelation.#arguments(tokens, 0);
    const [inside] = group?.items ?? [];
    if (group?.end === tokens.length - 1 && group.items.length === 1 && inside !== undefined)
      return SqlWorkCorrelation.#checkValue(inside, row, state, types);
    const [column, operation, field, close, equal, object] = tokens;
    if (
      tokens.length === 6 &&
      column === 'jsonb_typeof' &&
      operation === '(' &&
      close === ')' &&
      equal === '=' &&
      object === "'object'" &&
      field !== undefined &&
      types.get(field) === 'jsonb' &&
      row.get(field) === 'null'
    ) {
      return null;
    }
    for (const operator of ['or', 'and', '='] as const) {
      const position = SqlWorkCorrelation.#atTopLevel(tokens, operator, 0);
      if (position === -1) continue;
      const left = SqlWorkCorrelation.#checkValue(tokens.slice(0, position), row, state, types);
      const right = SqlWorkCorrelation.#checkValue(tokens.slice(position + 1), row, state, types);
      if (left === undefined || right === undefined) return undefined;
      if (operator === '=') {
        if (left === null || right === null)
          return typeof left === 'string' || typeof right === 'string' ? undefined : null;
        return typeof left === typeof right ? left === right : undefined;
      }
      if (typeof left === 'string' || typeof right === 'string') return undefined;
      if (operator === 'or') {
        if (left === true || right === true) return true;
        return left === false && right === false ? false : null;
      }
      if (left === false || right === false) return false;
      return left === true && right === true ? true : null;
    }
    const observed = column === undefined ? undefined : row.get(column);
    if (observed === undefined) return undefined;
    if (operation === 'is' && tokens.slice(2).join(' ') === 'null') return observed === 'null';
    if (operation === 'is' && tokens.slice(2).join(' ') === 'not null') return observed !== 'null';
    if (operation !== 'in' || column !== state || !queueState.test(observed)) return undefined;
    const values = SqlWorkCorrelation.#arguments(tokens, 2);
    if (
      values?.end !== tokens.length - 1 ||
      !values.items.every(([value, ...rest]) => rest.length === 0 && queueState.test(value ?? ''))
    )
      return undefined;
    return values.items.some(([value]) => value === observed);
  }

  static #insert(sql: string, postgres = false): InsertStatement | undefined {
    const tokens = SqlWorkCorrelation.#tokens(sql, postgres);
    if (tokens?.[0] !== 'insert' || tokens[1] !== 'into') return undefined;
    const table = tokens[2];
    const columns = SqlWorkCorrelation.#arguments(tokens, 3);
    if (table === undefined || columns === undefined || tokens[columns.end + 1] !== 'values')
      return undefined;
    const values = SqlWorkCorrelation.#arguments(tokens, columns.end + 2);
    if (
      values === undefined ||
      columns.items.length !== values.items.length ||
      tokens[values.end + 1] === ',' ||
      columns.items.some((item) => item.length !== 1)
    )
      return undefined;
    const entries = new Map<string, string>();
    for (const [index, [column]] of columns.items.entries()) {
      const value = values.items[index];
      if (column === undefined || value === undefined || value.length === 0 || entries.has(column))
        return undefined;
      entries.set(column, value.join(' '));
    }
    return { table, values: entries, complete: values.end === tokens.length - 1 };
  }

  static #claim(sql: string): ClaimStatement | undefined {
    const tokens = SqlWorkCorrelation.#tokens(sql);
    if (tokens?.[0] !== 'update' || tokens[2] !== 'set') return undefined;
    const table = tokens[1];
    const where = SqlWorkCorrelation.#atTopLevel(tokens, 'where', 3);
    const returning = SqlWorkCorrelation.#atTopLevel(tokens, 'returning', where + 1);
    if (table === undefined || where < 0 || returning < 0) return undefined;
    const selection = tokens.slice(where + 1, returning);
    const from = selection.indexOf('from');
    if (selection.includes('select') && (from < 0 || selection[from + 1] !== table))
      return undefined;
    const assignments = SqlWorkCorrelation.#arguments(['(', ...tokens.slice(3, where), ')'], 0);
    if (assignments === undefined) return undefined;
    const updates = new Map<string, string>();
    for (const [column, assign, ...value] of assignments.items) {
      if (column === undefined || assign !== '=' || value.length === 0 || updates.has(column))
        return undefined;
      updates.set(column, value.join(' '));
    }
    return { table, updates, selection, returned: tokens.slice(returning + 1) };
  }

  static #atTopLevel(tokens: readonly string[], match: string, start: number): number {
    let depth = 0;
    for (let i = start; i < tokens.length; i++) {
      if (tokens[i] === '(') depth++;
      if (tokens[i] === ')') depth--;
      if (depth === 0 && tokens[i] === match) return i;
    }
    return -1;
  }

  static #arguments(
    tokens: readonly string[],
    opening: number,
  ): { items: string[][]; end: number } | undefined {
    if (tokens[opening] !== '(') return undefined;
    const items: string[][] = [[]];
    let depth = 0;
    for (let index = opening + 1; index < tokens.length; index++) {
      const token = tokens[index];
      if (token === undefined) break;
      if (token === ')' && depth === 0) return { items, end: index };
      if (token === ')') depth--;
      if (token === '(') depth++;
      if (token === ',' && depth === 0) items.push([]);
      else items.at(-1)?.push(token);
    }
    return undefined;
  }

  static #literal(token: string): boolean {
    return token.startsWith("'") || /^\d/.test(token) || ['null', 'true', 'false'].includes(token);
  }

  static #tokens(sql: string, preserveQuoted = false): readonly string[] | undefined {
    const result: string[] = [];
    const postgresTokens = preserveQuoted ? String.raw`::|->>|\?\d+|` : '';
    const pattern = new RegExp(
      String.raw`\s+|--[^\r\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'|"(?:[^"]|"")*"|[a-z_][a-z_0-9$]*|\d+(?:\.\d+)?|<=|>=|<>|!=|${postgresTokens}[?=<>.,;()+*/-]|.`,
      'gi',
    );
    for (const [token] of sql.matchAll(pattern)) {
      if (/^(?:\s|--|\/\*)/.test(token)) continue;
      if (token !== '::' && !/^(?:['"a-z0-9_?=<>!.,;()+*/-])/i.test(token)) return undefined;
      result.push(
        token.startsWith("'") || (preserveQuoted && token.startsWith('"'))
          ? token
          : token.replace(/^"|"$/g, '').toLowerCase(),
      );
    }
    return result;
  }
}
