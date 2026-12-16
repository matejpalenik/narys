export type SqliteOperation = 'read' | 'insert' | 'update' | 'delete';
export interface SqliteStatement {
  readonly action: SqliteOperation | 'create';
  readonly table: string;
}

const identifier = /^[a-z_][a-z0-9_]*$/iu;
const token = /[a-z_][a-z0-9_]*|"[a-z_][a-z0-9_]*"|'(?:[^']|'')*'|\d+|\?\d*|<>|!=|[<>]=?|[=,()*]/iy;

// A small, closed grammar. No repository query or schema is sent to a database.
// Reject unconsumed input, including joins, nested SELECTs, comments and compound writes.
export function sqliteLiteral(sql: string): SqliteStatement | undefined {
  const tokens: string[] = [];
  for (let i = 0; i < sql.length;) {
    if (/\s/u.test(sql[i] ?? '')) {
      i++;
      continue;
    }
    token.lastIndex = i;
    const match = token.exec(sql);
    if (!match) return;
    tokens.push(match[0]);
    i = token.lastIndex;
  }
  let index = 0;
  function take(word: string) {
    if (tokens[index]?.toUpperCase() !== word) return false;
    index++;
    return true;
  }
  function name() {
    const value = tokens[index] ?? '';
    if (!identifier.test(value) && !value.startsWith('"')) return;
    index++;
    return value.replaceAll('"', '');
  }
  function value() {
    if (!/^(?:\?\d*|\d+|NULL|TRUE|FALSE|'.*')$/iu.test(tokens[index] ?? '')) return false;
    index++;
    return true;
  }
  function list(entry: () => boolean) {
    do {
      if (!entry()) return false;
    } while (take(','));
    return true;
  }
  const names = () => list(() => !!name());
  function filter() {
    if (!take('WHERE')) return true;
    do {
      if (
        !name() ||
        !['=', '!=', '<>', '<', '<=', '>', '>='].includes(tokens[index++] ?? '') ||
        !value()
      )
        return false;
    } while (take('AND') || take('OR'));
    return true;
  }
  let action: SqliteStatement['action'];
  if (take('CREATE')) {
    if (!take('TABLE')) return;
    if (take('IF') && !(take('NOT') && take('EXISTS'))) return;
    action = 'create';
  } else if (take('SELECT')) {
    if (!(take('*') || names()) || !take('FROM')) return;
    action = 'read';
  } else if (take('INSERT')) {
    if (!take('INTO')) return;
    action = 'insert';
  } else if (take('UPDATE')) action = 'update';
  else if (take('DELETE') && take('FROM')) action = 'delete';
  else return;
  const table = name();
  if (!table) return;
  if (action === 'create') {
    if (!take('(') || !name()) return;
    let depth = 1;
    while (depth && index < tokens.length) {
      if (take('(')) depth++;
      else if (take(')')) depth--;
      else index++;
    }
    if (depth) return;
  } else if (action === 'insert') {
    if (take('(') && !(names() && take(')'))) return;
    if (!(take('VALUES') && take('(') && list(value) && take(')'))) return;
  } else {
    if (action === 'update' && !(take('SET') && list(() => !!name() && take('=') && value())))
      return;
    if (!filter()) return;
    if (action === 'read' && take('ORDER')) {
      if (!take('BY') || !name()) return;
      if (!take('ASC')) take('DESC');
    }
    if (action === 'read' && take('LIMIT') && !value()) return;
  }
  return index === tokens.length ? { table, action } : undefined;
}
