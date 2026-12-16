import ts from 'typescript';
import type { IdentityKey, RecordId } from '@narys/semantic-model';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import { AssociationKinds, ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';
import type { StructuralKnowledge } from '../../domain/structural-knowledge';
import { sqliteLiteral, type SqliteStatement } from './sqlite-literal';
import { TypeScriptClassUses } from './typescript-class-uses';
import { TypeScriptValueReferences } from './typescript-value-references';

type Span = RecordId<'SourceSpan'>;
type SpanFor = (source: ts.SourceFile, start: number, end: number) => Span;
type Statement = SqliteStatement & {
  sql: string;
  span: Span;
  binding: readonly Span[];
  call: ts.CallExpression;
};
export type StatementInvocations = ReadonlyMap<
  ts.CallExpression,
  RecordId<'sql_database.SqlStatementDefinition'>
>;
type Connection = { statements: Statement[]; unknown: Span[] };
const sqlFields = ExtensionFields.SqlDatabase;
const kinds = RecordKinds.SqlDatabase;

/** Establishes written effects against one statically identified SQLite allocation. */
export class TypeScriptSqlite {
  readonly #checker: ts.TypeChecker;
  readonly #classes: TypeScriptClassUses;
  readonly #origin: SourceOrigin;
  readonly #knowledge: StructuralKnowledge;
  readonly #span: SpanFor;
  readonly #instances = new Map<ts.ClassDeclaration, ts.NewExpression[]>();
  readonly #connections = new Map<ts.VariableDeclaration, Connection>();
  readonly #issued = new Map<ts.CallExpression, RecordId<'sql_database.SqlStatementDefinition'>>();
  readonly #executions = new Map<ts.CallExpression, ts.CallExpression[]>();

  public constructor(
    program: ts.Program,
    origin: SourceOrigin,
    knowledge: StructuralKnowledge,
    span: SpanFor,
  ) {
    this.#checker = program.getTypeChecker();
    this.#classes = new TypeScriptClassUses(program);
    this.#origin = origin;
    this.#knowledge = knowledge;
    this.#span = span;
  }

  public establish(sources: readonly ts.SourceFile[]): StatementInvocations {
    const calls: ts.CallExpression[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isNewExpression(node)) {
        const declaration = this.#declaration(node.expression);
        if (declaration && ts.isClassDeclaration(declaration)) {
          const instances = this.#instances.get(declaration) ?? [];
          instances.push(node);
          this.#instances.set(declaration, instances);
        } else if (
          ts.isIdentifier(node.expression) &&
          declaration &&
          ts.isImportSpecifier(declaration) &&
          (declaration.propertyName ?? declaration.name).text === 'DatabaseSync' &&
          !declaration.isTypeOnly &&
          !declaration.parent.parent.isTypeOnly
        ) {
          const from = declaration.parent.parent.parent.moduleSpecifier;
          const variable = node.parent;
          if (
            ts.isStringLiteral(from) &&
            from.text === 'node:sqlite' &&
            ts.isVariableDeclaration(variable) &&
            variable.initializer === node &&
            ts.isIdentifier(variable.name) &&
            ts.isVariableDeclarationList(variable.parent) &&
            (variable.parent.flags & ts.NodeFlags.Const) !== 0 &&
            ts.isVariableStatement(variable.parent.parent) &&
            ts.isSourceFile(variable.parent.parent.parent)
          )
            this.#connections.set(variable, { statements: [], unknown: [] });
        }
      }
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        const method = node.expression.name.text;
        if (method === 'exec' || method === 'prepare') calls.push(node);
        else if (['run', 'get', 'all'].includes(method))
          this.#execution(node, node.expression.expression);
      }
      ts.forEachChild(node, visit);
    };
    for (const source of sources) visit(source);
    if (!this.#connections.size) return this.#issued;
    this.#checkReceivers(sources);
    for (const call of calls) this.#statement(call);
    for (const [db, connection] of this.#connections) this.#publish(db, connection);
    return this.#issued;
  }

  // An allocation identifies the database, but does not guarantee that invocations
  // still dispatch to the driver. Check all uses, including imports and injections,
  // before classifying a literal. Do not rely on lexical order across functions.
  #checkReceivers(sources: readonly ts.SourceFile[]): void {
    const references = new TypeScriptValueReferences(this.#checker);
    let driverEscape: ts.Expression | undefined;
    let statementEscape: ts.Expression | undefined;
    const checkHandle = (expression: ts.Expression) => {
      if (statementEscape) return;
      const handle = references.constantOrigin(expression);
      if (
        ts.isCallExpression(handle) &&
        ts.isPropertyAccessExpression(handle.expression) &&
        handle.expression.name.text === 'prepare' &&
        this.#receiver(handle.expression.expression)
      )
        statementEscape = expression;
    };
    const check = (node: ts.Expression) => {
      if (ts.isIdentifier(node) && !TypeScriptValueReferences.isValueUse(node)) return;
      const use = node.parent;
      if (ts.isIdentifier(node)) {
        const declaration = this.#checker.getSymbolAtLocation(node)?.declarations?.[0];
        if (declaration && (ts.isNamespaceImport(declaration) || ts.isImportClause(declaration))) {
          const from = (ts.isNamespaceImport(declaration) ? declaration.parent : declaration).parent
            .moduleSpecifier;
          if (ts.isStringLiteral(from) && from.text === 'node:sqlite') driverEscape ??= node;
          return;
        }
        if (declaration && ts.isImportSpecifier(declaration)) {
          const driver = (declaration.propertyName ?? declaration.name).text;
          const from = declaration.parent.parent.parent.moduleSpecifier;
          if (
            ts.isStringLiteral(from) &&
            from.text === 'node:sqlite' &&
            (driver === 'StatementSync' ||
              (driver === 'DatabaseSync' && !(ts.isNewExpression(use) && use.expression === node)))
          )
            driverEscape ??= node;
        }
      }
      const declaration = references.symbol(node)?.valueDeclaration;
      if (!declaration || !ts.isVariableDeclaration(declaration)) return;
      const connection = this.#connections.get(declaration);
      if (!connection) return;
      if (
        ts.isPropertyAccessExpression(use) &&
        use.expression === node &&
        ts.isCallExpression(use.parent) &&
        use.parent.expression === use &&
        ['exec', 'prepare', 'close'].includes(use.name.text)
      )
        return;
      if (this.#classes.retainsDependency(node)) return;
      connection.unknown.push(this.#location(node));
    };
    const visit = (node: ts.Node): void => {
      if (ts.isTypeNode(node) || ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
        return;
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        const [first] = node.arguments ?? [];
        if (
          first &&
          ts.isStringLiteralLike(first) &&
          first.text === 'node:sqlite' &&
          (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
            (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
        )
          driverEscape ??= node;
        // An escaped handle exposes the common StatementSync prototype, even
        // when a later invocation uses a different, freshly prepared statement.
        node.arguments?.forEach(checkHandle);
      }
      if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
        const key = references.accessKey(node);
        if (key === 'constructor' || key === '__proto__') checkHandle(node.expression);
      }
      if (
        ts.isIdentifier(node) ||
        ts.isPropertyAccessExpression(node) ||
        ts.isElementAccessExpression(node)
      )
        check(node);
      ts.forEachChild(node, visit);
    };
    for (const source of sources) visit(source);
    for (const [declaration, connection] of this.#connections) {
      if (driverEscape) connection.unknown.push(this.#location(driverEscape));
      if (connection.unknown.length) {
        this.#publish(declaration, connection);
        this.#connections.delete(declaration);
      } else if (statementEscape) {
        connection.unknown.push(this.#location(statementEscape));
      }
    }
    if (statementEscape) this.#executions.clear();
  }

  // Preparation alone does not issue SQL. Match the exact AST node, including
  // an immutable local handle. A shadowing variable is a different symbol.
  #execution(call: ts.CallExpression, receiver: ts.Expression) {
    if (ts.isCallChain(call)) return;
    let value = receiver;
    if (ts.isIdentifier(receiver)) {
      const decl = this.#declaration(receiver);
      if (
        !decl ||
        !ts.isVariableDeclaration(decl) ||
        !ts.isIdentifier(decl.name) ||
        !decl.initializer ||
        !ts.isVariableDeclarationList(decl.parent) ||
        (decl.parent.flags & ts.NodeFlags.Const) === 0 ||
        decl.getSourceFile() !== call.getSourceFile() ||
        decl.getEnd() > call.getStart()
      )
        return;
      value = decl.initializer;
      if (
        !ts.isCallExpression(value) ||
        !ts.isPropertyAccessExpression(value.expression) ||
        value.expression.name.text !== 'prepare' ||
        !this.#stableHandle(decl)
      )
        return;
    }
    if (
      !ts.isCallExpression(value) ||
      ts.isCallChain(value) ||
      !ts.isPropertyAccessExpression(value.expression) ||
      value.expression.name.text !== 'prepare'
    )
      return;
    const calls = this.#executions.get(value) ?? [];
    calls.push(call);
    this.#executions.set(value, calls);
  }

  #stableHandle(declaration: ts.VariableDeclaration): boolean {
    const statement = declaration.parent.parent;
    if (
      !ts.isVariableStatement(statement) ||
      (!ts.isBlock(statement.parent) && !ts.isSourceFile(statement.parent)) ||
      !ts.isIdentifier(declaration.name) ||
      statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    )
      return false;
    const name = declaration.name;
    const escape = (node: ts.Node): true | undefined => {
      if (ts.isIdentifier(node) && node !== name && node.text === name.text) {
        const parent = node.parent;
        if (ts.isExportSpecifier(parent)) return true;
        const symbol = ts.isShorthandPropertyAssignment(parent)
          ? this.#checker.getShorthandAssignmentValueSymbol(parent)
          : this.#checker.getSymbolAtLocation(node);
        if (
          symbol?.valueDeclaration === declaration &&
          (!ts.isPropertyAccessExpression(parent) ||
            parent.expression !== node ||
            !['get', 'all', 'run'].includes(parent.name.text) ||
            !ts.isCallExpression(parent.parent) ||
            parent.parent.expression !== parent)
        )
          return true;
      }
      return node.forEachChild(escape);
    };
    return !escape(statement.parent);
  }

  #declaration(node: ts.Expression) {
    const symbol = this.#checker.getSymbolAtLocation(node);
    const decl = symbol?.declarations?.[0];
    if (!symbol || symbol.declarations?.length !== 1 || !decl) return;
    if (ts.isImportSpecifier(decl)) {
      if (decl.isTypeOnly || decl.parent.parent.isTypeOnly) return;
      const module = decl.parent.parent.parent.moduleSpecifier;
      if (ts.isStringLiteral(module) && module.text === 'node:sqlite') return decl;
      const target = this.#checker.getAliasedSymbol(symbol);
      return target.declarations?.length === 1 ? target.valueDeclaration : undefined;
    }
    return decl;
  }

  #location(node: ts.Node) {
    return this.#span(node.getSourceFile(), node.getStart(), node.getEnd());
  }

  #direct(expression: ts.Expression | undefined) {
    if (!expression || !ts.isIdentifier(expression)) return;
    const decl = this.#declaration(expression);
    if (decl && ts.isVariableDeclaration(decl)) return this.#connections.get(decl);
    return;
  }

  #receiver(expression: ts.Expression) {
    const direct = this.#direct(expression);
    if (direct) return { connection: direct, binding: [] };
    if (
      !ts.isPropertyAccessExpression(expression) ||
      expression.expression.kind !== ts.SyntaxKind.ThisKeyword
    )
      return;
    const parameter = this.#checker.getSymbolAtLocation(expression.name)?.valueDeclaration;
    if (
      !parameter ||
      !ts.isParameter(parameter) ||
      !ts.isConstructorDeclaration(parameter.parent) ||
      !ts.isClassDeclaration(parameter.parent.parent) ||
      !ts.isParameterPropertyDeclaration(parameter, parameter.parent) ||
      !(ts.getCombinedModifierFlags(parameter) & ts.ModifierFlags.Readonly)
    )
      return;
    const instances = this.#instances.get(parameter.parent.parent) ?? [];
    const index = parameter.parent.parameters.indexOf(parameter);
    const possible = instances.map((node) =>
      node.arguments?.some(ts.isSpreadElement) ? undefined : this.#direct(node.arguments?.[index]),
    );
    const [connection] = possible;
    // Even a readonly parameter property may be reassigned in the constructor.
    if (
      !connection ||
      parameter.parent.body?.statements.length !== 0 ||
      possible.some((candidate) => candidate !== connection)
    ) {
      for (const entry of new Set(possible)) entry?.unknown.push(this.#location(expression));
      return;
    }
    return {
      connection,
      binding: [this.#location(parameter), ...instances.map((n) => this.#location(n))],
    };
  }

  #statement(call: ts.CallExpression) {
    const callee = call.expression;
    if (!ts.isPropertyAccessExpression(callee)) return;
    const result = this.#receiver(callee.expression);
    if (!result) return;
    const { connection, binding } = result;
    const [literal] = call.arguments;
    const unsupported = () => {
      connection.unknown.push(this.#location(call));
    };
    if (!literal || call.arguments.length !== 1 || !ts.isStringLiteralLike(literal))
      return unsupported();
    const raw = literal.getText().slice(1, -1);
    // Offsets are valid only when the TS source contains the exact SQL bytes.
    if (!raw.trim() || raw !== literal.text || raw.includes('--') || raw.includes('/*'))
      return unsupported();
    if (callee.name.text === 'exec' && /^\s*(BEGIN|ROLLBACK|COMMIT)\s*;?\s*$/iu.test(raw)) return;
    const parts = raw.split(';');
    if (!parts.at(-1)?.trim()) parts.pop();
    const parsed = parts.map((part) => sqliteLiteral(part));
    const schema =
      callee.name.text === 'exec' && parsed.every((entry) => entry?.action === 'create');
    if (!schema && (parts.length !== 1 || parsed[0]?.action === 'create')) return unsupported();
    let offset = literal.getStart() + 1;
    for (const [i, part] of parts.entries()) {
      const statement = parsed[i];
      if (!statement) return unsupported();
      const sql = part.trim();
      const start = offset + part.indexOf(sql);
      const span = this.#span(literal.getSourceFile(), start, start + sql.length);
      connection.statements.push({ ...statement, sql, span, binding, call });
      offset += part.length + 1;
    }
  }

  #key<
    K extends
      | 'DataResource'
      | 'sql_database.Table'
      | 'sql_database.SqlStatementDefinition'
      | 'sql_database.TargetReference'
      | 'sql_database.StatementEffect',
  >(kind: K, policy: IdentityKey['policy'], ...parts: string[]) {
    const identity = { policy, key: CanonicalIdentity.tuple([kind, ...parts]) };
    return { id: CanonicalIdentity.recordId<K>(this.#origin, identity), kind, identity };
  }

  #publish(db: ts.VariableDeclaration, { statements, unknown }: Connection) {
    if (!db.initializer || !ts.isIdentifier(db.name) || (!statements.length && !unknown.length))
      return;
    const knowledge = this.#knowledge;
    knowledge.useOntology('sql_database');
    const allocation = this.#location(db.initializer);
    const resource = this.#key(RecordKinds.DataResource, 'logical-boundary', allocation);
    knowledge.establish({ ...resource, descriptiveName: db.name.text, evidenceIds: [allocation] });
    const declarations = new Map<string, Statement[]>();
    for (const entry of statements) {
      if (entry.action !== 'create') continue;
      const key = entry.table.toLowerCase();
      const group = declarations.get(key) ?? [];
      group.push(entry);
      declarations.set(key, group);
    }
    const tables = new Map<string, RecordId<'sql_database.Table'>>();
    for (const [name, group] of declarations) {
      const [definition] = group;
      if (!definition || group.length !== 1) {
        unknown.push(...group.map((d) => d.span));
        continue;
      }
      const table = this.#key(kinds.Table, 'logical-boundary', resource.id, name);
      tables.set(name, table.id);
      knowledge.establish({
        ...table,
        evidenceIds: [definition.span, allocation],
        descriptiveName: definition.table,
        extensions: { [sqlFields.DeclaredName]: [definition.table] },
      });
      knowledge.relate({
        kind: AssociationKinds.StructuralPart,
        sourceId: resource.id,
        targetId: table.id,
      });
    }
    for (const entry of statements) {
      if (entry.action === 'create') continue;
      const table = tables.get(entry.table.toLowerCase());
      if (!table) {
        unknown.push(entry.span);
        continue;
      }
      const statement = this.#key(kinds.SqlStatementDefinition, 'source-declaration', entry.span);
      const callee = entry.call.expression;
      if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'exec')
        this.#issued.set(entry.call, statement.id);
      for (const call of this.#executions.get(entry.call) ?? [])
        this.#issued.set(call, statement.id);
      const reference = this.#key(kinds.TargetReference, 'source-occurrence', statement.id, table);
      const effect = this.#key(
        kinds.StatementEffect,
        'contextual-finding',
        statement.id,
        entry.action,
        reference.id,
      );
      knowledge.establish({
        ...statement,
        descriptiveName: entry.sql,
        writtenExpression: entry.sql,
        evidenceIds: [entry.span],
      });
      knowledge.establish({
        ...reference,
        evidenceIds: [entry.span, allocation, ...entry.binding],
        extensions: {
          [sqlFields.WrittenTargetExpression]: [entry.table],
          [sqlFields.ResolvesTo]: [table],
        },
      });
      knowledge.establish({
        ...effect,
        evidenceIds: [entry.span],
        extensions: {
          [sqlFields.ActionKind]: [entry.action],
          [sqlFields.ActionTargetReference]: [reference.id],
        },
      });
      knowledge.relate({
        kind: AssociationKinds.SqlDatabase.SpecifiesStatementEffect,
        sourceId: statement.id,
        targetId: effect.id,
      });
    }
    if (unknown.length)
      knowledge.discloseCoverageGap(
        resource.id,
        'sql_database',
        'Some SQL expressions or database bindings are outside the supported literal SQLite subset.',
        [...new Set(unknown)].sort(),
      );
  }
}
