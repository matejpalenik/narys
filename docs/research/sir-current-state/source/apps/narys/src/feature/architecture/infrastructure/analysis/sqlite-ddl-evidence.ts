import { z } from 'zod';

type Token = {
  readonly value: string;
  readonly kind: 'word' | 'identifier' | 'literal' | 'symbol';
  readonly start: number;
  readonly end: number;
};

export interface SqliteSchemaChange {
  readonly kind: 'creates-table' | 'creates-index' | 'alters-table';
  readonly table: string;
  readonly name: string;
  readonly startByte: number;
  readonly endByte: number;
}

const journalSchema = z.object({
  dialect: z.literal('sqlite'),
  entries: z.array(
    z.object({
      idx: z.number().int().nonnegative(),
      when: z.number().int().nonnegative(),
      tag: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/),
    }),
  ),
});

/** Reads the stable migration order from Drizzle's checked-in SQLite journal. */
export function registeredSqliteMigrations(text: string): readonly string[] {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return [];
  }
  const parsed = journalSchema.safeParse(value);
  if (!parsed.success) return [];
  const { entries } = parsed.data;
  if (
    new Set(entries.map(({ tag }) => tag)).size !== entries.length ||
    entries.some(
      ({ idx, when }, position) => idx !== position || (entries[position - 1]?.when ?? -1) >= when,
    )
  )
    return [];
  return entries.map(({ tag }) => `${tag}.sql`);
}

function tokens(text: string) {
  const pattern =
    /(?<trivia>\s+|--[^\r\n]*|\/\*[\s\S]*?\*\/)|(?<identifier>"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\])|(?<literal>'(?:[^']|'')*')|(?<word>[A-Za-z_][A-Za-z_0-9$]*)|(?<symbol>[^'"`\[])/uy;
  const result: Token[] = [];
  while (pattern.lastIndex < text.length) {
    const match = pattern.exec(text);
    if (!match) return [];
    const [value] = match;
    if (match.groups?.trivia) continue;
    if (value === '/' && text[match.index + 1] === '*') return [];
    const kind = match.groups?.identifier
      ? 'identifier'
      : match.groups?.literal
        ? 'literal'
        : match.groups?.word
          ? 'word'
          : 'symbol';
    result.push({ value, kind, start: match.index, end: pattern.lastIndex });
  }
  return result;
}

function schemaChange(
  statement: readonly Token[],
): Omit<SqliteSchemaChange, 'startByte' | 'endByte'> | undefined {
  let offset = 0;
  const word = (expected: string) => {
    const token = statement[offset];
    if (token?.kind !== 'word' || token.value.toUpperCase() !== expected) return false;
    offset++;
    return true;
  };
  const identifier = () => {
    const token = statement[offset++];
    if (token?.kind === 'word') return token.value;
    if (token?.kind !== 'identifier') return undefined;
    const quote = token.value[0] ?? '';
    return token.value.slice(1, -1).replaceAll(quote + quote, quote);
  };
  const identifierAfterIf = () => {
    if (word('IF') && (!word('NOT') || !word('EXISTS'))) return undefined;
    return identifier();
  };
  const columns = () => {
    if (statement[offset++]?.value !== '(') return false;
    let depth = 1;
    for (const token of statement.slice(offset)) {
      if (token.kind !== 'symbol') continue;
      if (token.value === '(') depth++;
      if (token.value === ')' && --depth === 0) return true;
    }
    return false;
  };
  if (word('CREATE')) {
    if (word('TABLE')) {
      const table = identifierAfterIf();
      return table && columns() ? { kind: 'creates-table', table, name: table } : undefined;
    }
    word('UNIQUE');
    if (!word('INDEX')) return undefined;
    const name = identifierAfterIf();
    if (!name || !word('ON')) return undefined;
    const table = identifier();
    return table && columns() ? { kind: 'creates-index', table, name } : undefined;
  }
  if (!word('ALTER') || !word('TABLE')) return undefined;
  const table = identifier();
  if (!table || !word('ADD')) return undefined;
  word('COLUMN');
  const name = identifier();
  return name ? { kind: 'alters-table', table, name } : undefined;
}

/** Parses supported literal DDL without running SQL or interpreting comments or strings as code. */
export function sqliteSchemaChanges(text: string): readonly SqliteSchemaChange[] {
  const result: SqliteSchemaChange[] = [];
  let statement: Token[] = [];
  const record = () => {
    const first = statement[0];
    const last = statement.at(-1);
    const change = schemaChange(statement);
    if (first && last && change)
      result.push({
        ...change,
        startByte: Buffer.byteLength(text.slice(0, first.start)),
        endByte: Buffer.byteLength(text.slice(0, last.end)),
      });
    statement = [];
  };
  for (const token of tokens(text)) {
    if (token.kind === 'symbol' && token.value === ';') record();
    else statement.push(token);
  }
  record();
  return result;
}
