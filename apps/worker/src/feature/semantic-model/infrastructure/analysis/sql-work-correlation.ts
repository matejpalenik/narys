interface TableDefinition {
  readonly table: string;
  readonly columns: ReadonlyMap<string, string>;
  readonly primary: readonly string[];
}

interface InsertStatement {
  readonly table: string;
  readonly values: ReadonlyMap<string, string>;
}

interface ClaimStatement {
  readonly table: string;
  readonly updates: ReadonlyMap<string, string>;
  readonly selection: readonly string[];
  readonly returned: readonly string[];
}

/** Recognizes the SQL subset that can establish work identity and an atomic claim. */
export class SqlWorkCorrelation {
  static correlate(schema: string, write: string, receive: string) {
    const table = this.definition(schema);
    const insert = this.insert(write);
    const claim = this.claim(receive);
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
        !this.literal(expected)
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

  private static definition(sql: string): TableDefinition | undefined {
    const tokens = this.tokens(sql);
    if (tokens?.[0] !== 'create' || tokens[1] !== 'table') return undefined;
    const index = tokens.slice(2, 5).join(' ') === 'if not exists' ? 5 : 2;
    const table = tokens[index];
    const definitions = this.arguments(tokens, index + 1);
    if (table === undefined || definitions === undefined) return undefined;
    const columns = new Map<string, string>();
    const primary = new Set<string>();
    for (const parts of definitions.items) {
      let [column] = parts;
      if (column === 'constraint') column = parts[2];
      if (column === 'primary') {
        const keyList = this.arguments(parts, parts.indexOf('('));
        for (const [key] of keyList?.items ?? []) if (key !== undefined) primary.add(key);
        continue;
      }
      if (column === undefined || ['foreign', 'unique', 'check'].includes(column)) continue;
      const defaultIndex = parts.indexOf('default');
      const value = defaultIndex < 0 ? 'null' : (parts[defaultIndex + 1] ?? '');
      columns.set(column, value);
      if (parts.some((token, i) => token === 'primary' && parts[i + 1] === 'key'))
        primary.add(column);
    }
    if (primary.size === 0 || [...primary].some((column) => !columns.has(column))) return undefined;
    return { table, columns, primary: [...primary] };
  }

  private static insert(sql: string): InsertStatement | undefined {
    const tokens = this.tokens(sql);
    if (tokens?.[0] !== 'insert' || tokens[1] !== 'into') return undefined;
    const table = tokens[2];
    const columns = this.arguments(tokens, 3);
    if (table === undefined || columns === undefined || tokens[columns.end + 1] !== 'values')
      return undefined;
    const values = this.arguments(tokens, columns.end + 2);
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
    return { table, values: entries };
  }

  private static claim(sql: string): ClaimStatement | undefined {
    const tokens = this.tokens(sql);
    if (tokens?.[0] !== 'update' || tokens[2] !== 'set') return undefined;
    const table = tokens[1];
    const where = this.atTopLevel(tokens, 'where', 3);
    const returning = this.atTopLevel(tokens, 'returning', where + 1);
    if (table === undefined || where < 0 || returning < 0) return undefined;
    const selection = tokens.slice(where + 1, returning);
    const from = selection.indexOf('from');
    if (selection.includes('select') && (from < 0 || selection[from + 1] !== table))
      return undefined;
    const assignments = this.arguments(['(', ...tokens.slice(3, where), ')'], 0);
    if (assignments === undefined) return undefined;
    const updates = new Map<string, string>();
    for (const [column, assign, ...value] of assignments.items) {
      if (column === undefined || assign !== '=' || value.length === 0 || updates.has(column))
        return undefined;
      updates.set(column, value.join(' '));
    }
    return { table, updates, selection, returned: tokens.slice(returning + 1) };
  }

  private static atTopLevel(tokens: readonly string[], match: string, start: number): number {
    let depth = 0;
    for (let i = start; i < tokens.length; i++) {
      if (tokens[i] === '(') depth++;
      if (tokens[i] === ')') depth--;
      if (depth === 0 && tokens[i] === match) return i;
    }
    return -1;
  }

  private static arguments(tokens: readonly string[], opening: number) {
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

  private static literal(token: string): boolean {
    return token.startsWith("'") || /^\d/.test(token) || ['null', 'true', 'false'].includes(token);
  }

  private static tokens(sql: string): readonly string[] | undefined {
    const result: string[] = [];
    for (const [token] of sql.matchAll(
      /\s+|--[^\r\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'|"(?:[^"]|"")*"|[a-z_][a-z_0-9$]*|\d+(?:\.\d+)?|<=|>=|<>|!=|[?=<>.,;()+*/-]|./gi,
    )) {
      if (/^(?:\s|--|\/\*)/.test(token)) continue;
      if (!/^(?:['"a-z0-9_?=<>!.,;()+*/-])/i.test(token)) return undefined;
      result.push(token.startsWith("'") ? token : token.replace(/^"|"$/g, '').toLowerCase());
    }
    return result;
  }
}
