import ts from 'typescript';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/workspace/semantic-model/domain/canonical-identity';
import type { SourceLocation } from '../../domain/source-anchor';
import type {
  EvidenceSpan,
  PinnedSourceReader,
} from '@narys/workspace/semantic-model/domain/source-evidence';
import type {
  WorkflowEvidencePolicy,
  WorkHandoffEvidence,
  WorkHandoffProof,
} from '../../domain/workflow-evidence-policy';
import { SqlWorkCorrelation } from './sql-work-correlation';
import { TypeScriptDrizzleWorkClaims } from './typescript-drizzle-work-claims';
import { TypeScriptDrizzleSyntax } from './typescript-drizzle-syntax';
import { TypeScriptDrizzleDependentClaims } from './typescript-drizzle-dependent-claims';
import { TypeScriptDrizzleCasClaims } from './typescript-drizzle-cas-claims';
import { TypeScriptDrizzleCursorHandoffs } from './typescript-drizzle-cursor-handoffs';

type FunctionBody = ts.SignatureDeclaration & { readonly body: ts.ConciseBody };

interface SqlCall {
  readonly call: ts.CallExpression;
  readonly query: string;
}

/** Recognizes TypeScript call sites with source-defined SQL and a guarded dispatch of the claim result. */
export class TypeScriptSqlHandoffs implements WorkflowEvidencePolicy {
  private readonly scripts = new Map<string, ts.SourceFile>();
  private readonly syntax: TypeScriptDrizzleSyntax;
  private readonly drizzle: TypeScriptDrizzleWorkClaims;
  private readonly dependentClaims: TypeScriptDrizzleDependentClaims;
  private readonly casClaims: TypeScriptDrizzleCasClaims;
  private readonly cursors: TypeScriptDrizzleCursorHandoffs;

  constructor(
    private readonly origin: SourceOrigin,
    private readonly source: PinnedSourceReader,
  ) {
    this.syntax = new TypeScriptDrizzleSyntax((path) => this.scriptAt(path));
    this.drizzle = new TypeScriptDrizzleWorkClaims(this.syntax);
    this.dependentClaims = new TypeScriptDrizzleDependentClaims(this.syntax);
    this.casClaims = new TypeScriptDrizzleCasClaims(this.syntax);
    this.cursors = new TypeScriptDrizzleCursorHandoffs(this.syntax);
  }

  handoff(evidence: WorkHandoffEvidence): WorkHandoffProof | undefined {
    return this.directSql(evidence) ?? this.queryBuilder(evidence);
  }

  private directSql(evidence: WorkHandoffEvidence): WorkHandoffProof | undefined {
    const write = this.sqlCall(evidence.write, /^\s*insert\b/i, ['run', 'execute']);
    const claim = this.sqlCall(evidence.claim, /^\s*update\b/i, ['get', 'query', 'execute']);
    const schema = this.schema(evidence.mediator);
    if (write === undefined || claim === undefined || schema === undefined) return undefined;
    const known = SqlWorkCorrelation.correlate(schema, write.query, claim.query);
    if (known === undefined) return undefined;
    for (const dispatch of this.invocations(evidence.dispatch)) {
      const delivery = this.delivery(claim.call, dispatch, known.returned);
      if (delivery !== undefined)
        return {
          resource: known.resource,
          keys: known.keys,
          discriminator: known.discriminator,
          write: this.location(write.call),
          claim: this.location(claim.call),
          dispatch: this.location(dispatch),
          eligibility: this.location(delivery.guard),
          ...(delivery.forwarding === undefined ? {} : { forwarding: delivery.forwarding }),
        };
    }
    return undefined;
  }

  private queryBuilder(evidence: WorkHandoffEvidence): WorkHandoffProof | undefined {
    const consumer = evidence.consumer;
    if (consumer === undefined) return undefined;
    const script = this.script(consumer);
    if (script === undefined) return undefined;
    const sites = {
      tables: this.invocations(evidence.mediator),
      writes: this.invocations(evidence.write),
      claims: this.invocations(evidence.claim),
      entries: this.invocations(evidence.dispatch),
      consumers: this.nodes(script, ts.isMethodDeclaration).filter((node) =>
        this.inside(node, consumer),
      ),
    };
    const proof =
      this.drizzle.prove(sites) ?? this.dependentClaims.prove(sites) ?? this.casClaims.prove(sites);
    if (proof === undefined) {
      const work = evidence.work;
      const workScript = work === undefined ? undefined : this.script(work);
      const properties =
        work === undefined || workScript === undefined
          ? []
          : this.nodes(workScript, ts.isPropertyAssignment).filter((node) =>
              this.inside(node, work),
            );
      const cursor =
        this.cursors.proveReceipt(sites) ?? this.cursors.proveContinuation(sites, properties);
      return cursor === undefined
        ? undefined
        : {
            resource: cursor.table.name,
            keys: cursor.keys,
            discriminator: cursor.discriminator ?? [],
            mediatorDeclaration: this.location(cursor.table.declaration),
            write: this.location(cursor.write),
            admission: this.location(cursor.admission),
            claim: this.location(cursor.claim),
            claimCondition: this.location(cursor.condition),
            dispatch: this.location(cursor.dispatch),
            eligibility: this.location(cursor.eligibility),
            dispatchConditions: (cursor.dispatchConditions ?? []).map((node) =>
              this.location(node),
            ),
            executionEvidence: cursor.evidence.map((node) => this.location(node)),
            ...(cursor.callbackDispatch === undefined
              ? {}
              : {
                  callbackDispatch: {
                    invocation: this.location(cursor.callbackDispatch.invocation),
                    ingress: this.location(cursor.callbackDispatch.ingress),
                    target: this.location(cursor.callbackDispatch.target),
                    produced: this.location(cursor.callbackDispatch.produced),
                    consumed: cursor.callbackDispatch.consumed.map((node) => this.location(node)),
                  },
                }),
            ...(cursor.scheduledContinuation === undefined
              ? {}
              : {
                  scheduledContinuation: {
                    producer: this.callbackLocation(cursor.scheduledContinuation.producer),
                    receiver: this.callbackLocation(cursor.scheduledContinuation.receiver),
                    produced: this.location(cursor.scheduledContinuation.produced),
                    consumed: cursor.scheduledContinuation.consumed.map((node) =>
                      this.location(node),
                    ),
                  },
                }),
          };
    }
    const consumption = this.invocations(consumer).flatMap((call) => {
      const delivery = this.delivery(
        proof.lease,
        call,
        proof.returned,
        proof.requiresReturnedField,
      );
      return delivery === undefined ? [] : [{ call, guard: delivery.guard }];
    });
    const [first] = consumption;
    if (first === undefined || consumption.some(({ guard }) => guard !== first.guard))
      return undefined;
    return {
      resource: proof.resource,
      keys: proof.keys,
      discriminator: [],
      mediatorDeclaration: this.location(proof.mediator),
      write: this.location(proof.write),
      admission: this.location(proof.admission),
      ...(proof.admissionDispatch === undefined
        ? {}
        : {
            admissionDispatch: {
              invocation: this.location(proof.admissionDispatch.invocation),
              ingress: this.location(proof.admissionDispatch.ingress),
            },
          }),
      claim: this.location(proof.claim),
      claimCondition: this.location(proof.condition),
      dispatch: this.location(proof.entry),
      eligibility: this.location(first.guard),
      dispatchConditions: (proof.dispatchConditions ?? []).map((node) => this.location(node)),
      executionEvidence: [
        proof.construction,
        proof.lease,
        ...(proof.sourceEvidence ?? []),
        ...consumption.map(({ call }) => call),
      ].map((node) => this.location(node)),
    };
  }

  private callbackLocation(callback: {
    readonly invocation: ts.CallExpression;
    readonly ingress: ts.CallExpression;
    readonly target: ts.ArrowFunction;
  }) {
    return {
      invocation: this.location(callback.invocation),
      ingress: this.location(callback.ingress),
      target: this.location(callback.target),
    };
  }

  private delivery(
    claim: ts.CallExpression,
    dispatch: ts.CallExpression,
    returned: readonly string[],
    requiresReturnedField = false,
  ):
    | { readonly guard: ts.Expression; readonly forwarding?: WorkHandoffProof['forwarding'] }
    | undefined {
    const owner = this.functionOf(dispatch);
    if (owner === undefined) return undefined;
    const claimReturn = this.returnedBy(claim);
    const candidates = this.nodes(
      owner.body,
      (node): node is ts.VariableDeclaration =>
        ts.isVariableDeclaration(node) && this.functionOf(node) === owner,
    );
    for (const declaration of candidates) {
      const { name, initializer, parent } = declaration;
      if (
        !ts.isIdentifier(name) ||
        !ts.isVariableDeclarationList(parent) ||
        (parent.flags & ts.NodeFlags.Const) === 0 ||
        initializer === undefined ||
        !ts.isCallExpression(initializer) ||
        initializer.getEnd() > dispatch.getStart() ||
        !ts.isVariableStatement(parent.parent) ||
        !this.encloses(parent.parent.parent, dispatch) ||
        candidates.some(
          (other) =>
            other !== declaration && ts.isIdentifier(other.name) && other.name.text === name.text,
        ) ||
        !dispatch.arguments.some((arg) =>
          this.usesClaim(arg, name, returned, requiresReturnedField),
        ) ||
        (requiresReturnedField && this.syntax.changesLease(owner.body, name, initializer, dispatch))
      )
        continue;
      const guard = this.gate(dispatch, parent.parent, name.text);
      if (guard === undefined) continue;
      if (initializer === claim) return { guard };
      if (claimReturn !== undefined)
        return {
          guard,
          forwarding: {
            invocation: this.location(initializer),
            callable: this.location(claimReturn),
          },
        };
    }
    return undefined;
  }

  private usesClaim(
    expression: ts.Expression,
    identifier: ts.Identifier,
    returned: readonly string[],
    requiresReturnedField: boolean,
  ): boolean {
    return (
      (!requiresReturnedField && this.syntax.sameLocalValue(expression, identifier)) ||
      (ts.isPropertyAccessExpression(expression) &&
        this.syntax.sameLocalValue(expression.expression, identifier) &&
        returned.includes(expression.name.text))
    );
  }

  private gate(
    dispatch: ts.CallExpression,
    declaration: ts.VariableStatement,
    variable: string,
  ): ts.Expression | undefined {
    let node: ts.Node | undefined = dispatch;
    const owner = this.functionOf(dispatch);
    while (node !== undefined && node !== owner) {
      const parent: ts.Node | undefined = node.parent;
      if (parent !== undefined && ts.isIfStatement(parent)) {
        const result = this.presence(parent.expression, variable);
        if (
          (result === 'present' && parent.thenStatement === node) ||
          (result === 'missing' && parent.elseStatement === node)
        )
          return parent.expression;
      }
      if (parent !== undefined && ts.isBlock(parent) && ts.isStatement(node)) {
        const previous = parent.statements.slice(0, parent.statements.indexOf(node));
        for (const statement of previous) {
          if (
            ts.isIfStatement(statement) &&
            statement.getStart() > declaration.getEnd() &&
            this.presence(statement.expression, variable) === 'missing' &&
            this.exits(statement.thenStatement)
          )
            return statement.expression;
        }
      }
      node = parent;
    }
    return undefined;
  }

  private presence(node: ts.Expression, name: string): 'present' | 'missing' | undefined {
    if (ts.isIdentifier(node) && node.text === name) return 'present';
    if (
      ts.isPrefixUnaryExpression(node) &&
      node.operator === ts.SyntaxKind.ExclamationToken &&
      ts.isIdentifier(node.operand) &&
      node.operand.text === name
    )
      return 'missing';
    if (
      !ts.isBinaryExpression(node) ||
      !ts.isIdentifier(node.left) ||
      node.left.text !== name ||
      (node.right.kind !== ts.SyntaxKind.NullKeyword &&
        (!ts.isIdentifier(node.right) || node.right.text !== 'undefined'))
    )
      return undefined;
    if (
      [ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.EqualsEqualsEqualsToken].includes(
        node.operatorToken.kind,
      )
    )
      return 'missing';
    if (
      [ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(
        node.operatorToken.kind,
      )
    )
      return 'present';
    return undefined;
  }

  private exits(statement: ts.Statement): boolean {
    if (ts.isReturnStatement(statement) || ts.isThrowStatement(statement)) return true;
    const last = ts.isBlock(statement) ? statement.statements.at(-1) : undefined;
    return last !== undefined && (ts.isReturnStatement(last) || ts.isThrowStatement(last));
  }

  private returnedBy(node: ts.CallExpression): FunctionBody | undefined {
    const owner = this.functionOf(node);
    if (owner === undefined || !(owner.body === node || ts.isReturnStatement(node.parent)))
      return undefined;
    const transaction = owner.parent;
    if (
      ts.isCallExpression(transaction) &&
      ts.isPropertyAccessExpression(transaction.expression) &&
      transaction.expression.name.text === 'transaction' &&
      transaction.arguments[0] === owner &&
      transaction
        .getSourceFile()
        .statements.some(
          (statement) =>
            ts.isImportDeclaration(statement) &&
            ts.isStringLiteral(statement.moduleSpecifier) &&
            statement.moduleSpecifier.text === 'drizzle-orm',
        )
    )
      return this.returnedBy(transaction);
    return owner;
  }

  private sqlCall(
    span: EvidenceSpan,
    operation: RegExp,
    methods: readonly string[],
  ): SqlCall | undefined {
    const matches = this.invocations(span)
      .filter(
        ({ expression }) =>
          ts.isPropertyAccessExpression(expression) && methods.includes(expression.name.text),
      )
      .flatMap((call) =>
        call.arguments.flatMap((arg) => {
          const query = this.query(arg);
          return query !== undefined && operation.test(query) ? [{ call, query }] : [];
        }),
      );
    return matches.length === 1 ? matches[0] : undefined;
  }

  private schema(span: EvidenceSpan): string | undefined {
    const bytes = this.content(span);
    if (bytes === undefined) return undefined;
    if (span.path.endsWith('.sql'))
      return bytes.subarray(span.startByte, span.endByteExclusive).toString('utf8');
    const script = this.script(span);
    if (script === undefined) return undefined;
    const queries = this.nodes(script, ts.isExpression)
      .filter((node) => this.inside(node, span))
      .map((node) => this.query(node))
      .filter((query) => query !== undefined && /^\s*create\s+table\b/i.test(query));
    const unique = [...new Set(queries)];
    return unique.length === 1 ? unique[0] : undefined;
  }

  private query(node: ts.Expression): string | undefined {
    if (ts.isStringLiteralLike(node)) return node.text;
    if (!ts.isTaggedTemplateExpression(node)) return undefined;
    return ts.isNoSubstitutionTemplateLiteral(node.template)
      ? node.template.text
      : node.template.head.text +
          node.template.templateSpans.map(({ literal }) => `?${literal.text}`).join('');
  }

  private invocations(span: EvidenceSpan): readonly ts.CallExpression[] {
    const script = this.script(span);
    return script === undefined
      ? []
      : this.nodes(script, ts.isCallExpression).filter(
          (node) => this.inside(node, span) && !this.syntax.unreachable(node),
        );
  }

  private script(span: EvidenceSpan): ts.SourceFile | undefined {
    return this.content(span) === undefined ? undefined : this.scriptAt(span.path);
  }

  private scriptAt(path: string): ts.SourceFile | undefined {
    const earlier = this.scripts.get(path);
    if (earlier !== undefined) return earlier;
    if (!/\.[cm]?[jt]sx?$/.test(path)) return undefined;
    const bytes = this.source.read(this.origin, path);
    if (bytes === undefined) return undefined;
    const file = ts.createSourceFile(
      path,
      Buffer.from(bytes).toString('utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    this.scripts.set(path, file);
    return file;
  }

  private content(span: EvidenceSpan): Buffer | undefined {
    const data = this.source.read(this.origin, span.path);
    if (data === undefined || CanonicalIdentity.sha256(data) !== span.fileSha256) return undefined;
    return Buffer.from(data);
  }

  private inside(node: ts.Node, span: EvidenceSpan): boolean {
    const text = node.getSourceFile().text;
    return (
      Buffer.byteLength(text.slice(0, node.getStart())) >= span.startByte &&
      Buffer.byteLength(text.slice(0, node.getEnd())) <= span.endByteExclusive
    );
  }

  private nodes<Node extends ts.Node>(
    root: ts.Node,
    matches: (node: ts.Node) => node is Node,
  ): Node[] {
    const found: Node[] = [];
    const pending = [root];
    for (const node of pending) {
      if (matches(node)) found.push(node);
      ts.forEachChild(node, (child) => {
        pending.push(child);
      });
    }
    return found;
  }

  private functionOf(node: ts.Node): FunctionBody | undefined {
    let parent: ts.Node | undefined = node.parent;
    while (parent !== undefined) {
      if (ts.isFunctionLike(parent) && 'body' in parent && parent.body !== undefined)
        return parent as FunctionBody;
      parent = parent.parent;
    }
    return undefined;
  }

  private encloses(ancestor: ts.Node, descendant: ts.Node): boolean {
    let node: ts.Node | undefined = descendant;
    while (node !== undefined && ancestor !== node) node = node.parent;
    return node === ancestor;
  }

  private location(node: ts.Node): SourceLocation {
    const file = node.getSourceFile();
    const start = node.getStart(file);
    const end = node.getEnd();
    const first = file.getLineAndCharacterOfPosition(start);
    const last = file.getLineAndCharacterOfPosition(end - 1);
    return {
      path: file.fileName,
      range: {
        kind: 'columns',
        startLine: first.line + 1,
        startColumn: [...file.text.slice(start - first.character, start)].length + 1,
        endLine: last.line + 1,
        endColumn: [...file.text.slice(end - 1 - last.character, end)].length,
      },
    };
  }
}
