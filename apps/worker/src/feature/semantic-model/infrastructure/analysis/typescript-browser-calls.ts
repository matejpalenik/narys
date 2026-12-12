import ts from 'typescript';
import type {
  Record_CallSite,
  Record_Callable,
  Record_GuardCondition,
  Record_TargetBinding,
} from '@narys/semantic-model';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import type { StructuralKnowledge } from '../../domain/structural-knowledge';
import { TypeScriptBodyAnalysis } from './typescript-body-analysis';
import { TypeScriptFlowExpressions } from './typescript-flow-expressions';

/** A source callable whose executable body can support a browser path. */
export type BrowserCallable = (
  ts.ArrowFunction | ts.FunctionDeclaration | ts.FunctionExpression | ts.MethodDeclaration
) & { readonly body: ts.ConciseBody };

/** A checked path through one canonical invocation and its source conditions. */
export interface BrowserInvocation {
  readonly expression: ts.CallExpression;
  readonly site: Record_CallSite;
  readonly positive: readonly Record_GuardCondition[];
  readonly negative: readonly Record_GuardCondition[];
}

interface BrowserTarget {
  readonly callable: BrowserCallable;
  readonly binding: Record_TargetBinding;
}

/** Recognizes possible normal paths to calls in the supported source forms. */
export class TypeScriptBrowserCalls {
  readonly #origin: SourceOrigin;
  readonly #knowledge: StructuralKnowledge;
  readonly #checker: ts.TypeChecker;
  readonly #findCallable: (node: ts.Declaration) => Record_Callable | undefined;

  public constructor(
    origin: SourceOrigin,
    knowledge: StructuralKnowledge,
    checker: ts.TypeChecker,
    findCallable: (node: ts.Declaration) => Record_Callable | undefined,
  ) {
    this.#origin = origin;
    this.#knowledge = knowledge;
    this.#checker = checker;
    this.#findCallable = findCallable;
  }

  public static callable(node: ts.Node | undefined): node is BrowserCallable {
    return (
      node !== undefined &&
      (ts.isArrowFunction(node) ||
        ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isMethodDeclaration(node)) &&
      (!('asteriskToken' in node) || node.asteriskToken === undefined) &&
      node.body !== undefined
    );
  }

  public of(
    callable: BrowserCallable,
    renderedTruth: (condition: ts.Expression) => boolean | undefined,
  ): readonly BrowserInvocation[] {
    const owner = this.#findCallable(callable);
    if (owner === undefined) return [];
    const found: BrowserInvocation[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
      if (ts.isCallExpression(node) && !ts.isCallChain(node)) {
        const site = this.#knowledge.find(
          CanonicalIdentity.recordId(
            this.#origin,
            TypeScriptBodyAnalysis.occurrenceKey(owner.id, node, RecordKinds.CallSite),
          ),
        );
        const conditions = this.#conditions(callable.body, owner, node, renderedTruth);
        if (site?.kind === RecordKinds.CallSite && conditions !== undefined)
          found.push({ expression: node, site, ...conditions });
      }
      node.forEachChild(visit);
    };
    visit(callable.body);
    return found;
  }

  public target(call: BrowserInvocation): BrowserTarget | undefined {
    const syntax = this.#checker.getResolvedSignature(call.expression)?.getDeclaration();
    if (!TypeScriptBrowserCalls.callable(syntax)) return undefined;
    const callable = this.#findCallable(syntax);
    if (callable === undefined) return undefined;
    const bindings = call.site.applicableBindingIds.flatMap((id) => {
      const binding = this.#knowledge.find(id);
      return binding?.kind === RecordKinds.TargetBinding && binding.contextId === undefined
        ? [binding]
        : [];
    });
    const [binding] = bindings;
    return bindings.length === 1 && binding?.callableId === callable.id
      ? { callable: syntax, binding }
      : undefined;
  }

  #conditions(
    body: ts.ConciseBody,
    owner: Record_Callable,
    call: ts.CallExpression,
    renderedTruth: (condition: ts.Expression) => boolean | undefined,
  ): { positive: Record_GuardCondition[]; negative: Record_GuardCondition[] } | undefined {
    const positive = new Map<string, Record_GuardCondition>();
    const negative = new Map<string, Record_GuardCondition>();
    const require = (condition: ts.Expression, value: boolean): boolean => {
      const constant = TypeScriptFlowExpressions.literalTruth(condition);
      if (constant !== undefined) return constant === value;
      const supplied = renderedTruth(condition);
      if (supplied !== undefined && supplied !== value) return false;
      const key = TypeScriptBodyAnalysis.occurrenceKey(
        owner.id,
        condition,
        RecordKinds.GuardCondition,
      );
      const guard = this.#knowledge.find(CanonicalIdentity.recordId(this.#origin, key));
      if (guard?.kind !== RecordKinds.GuardCondition) return false;
      const required = value ? positive : negative;
      const impossible = value ? negative : positive;
      if (impossible.has(guard.id)) return false;
      required.set(guard.id, guard);
      return true;
    };
    let node: ts.Node = call;
    while (node !== body) {
      const parent: ts.Node = node.parent;
      if (ts.isBlock(parent) && !this.#follows(parent, node, require)) return undefined;
      if (
        ts.isIfStatement(parent) &&
        node !== parent.expression &&
        !require(parent.expression, node === parent.thenStatement)
      )
        return undefined;
      if (
        ts.isConditionalExpression(parent) &&
        node !== parent.condition &&
        !require(parent.condition, node === parent.whenTrue)
      )
        return undefined;
      if (
        ts.isBinaryExpression(parent) &&
        node === parent.right &&
        (parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
          parent.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
          parent.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
      )
        return undefined;
      if (
        ts.isCallChain(parent) ||
        ts.isPropertyAccessChain(parent) ||
        ts.isIterationStatement(parent, false) ||
        ts.isSwitchStatement(parent) ||
        ts.isFunctionLike(parent) ||
        (ts.isTryStatement(parent) && node !== parent.tryBlock)
      )
        return undefined;
      node = parent;
    }
    return { positive: [...positive.values()], negative: [...negative.values()] };
  }

  #follows(
    block: ts.Block,
    member: ts.Node,
    require: (condition: ts.Expression, value: boolean) => boolean,
  ): boolean {
    for (const statement of block.statements) {
      if (statement === member) return true;
      if (ts.isIfStatement(statement)) {
        const whenTrue = this.#completesNormally(statement.thenStatement);
        const whenFalse =
          statement.elseStatement === undefined || this.#completesNormally(statement.elseStatement);
        if (!whenTrue && !whenFalse) return false;
        if (whenTrue !== whenFalse && !require(statement.expression, whenTrue)) return false;
      } else if (!this.#completesNormally(statement)) return false;
    }
    return false;
  }

  #completesNormally(statement: ts.Statement): boolean {
    return (
      ts.isVariableStatement(statement) ||
      ts.isExpressionStatement(statement) ||
      ts.isEmptyStatement(statement) ||
      ts.isFunctionDeclaration(statement) ||
      (ts.isBlock(statement) &&
        statement.statements.every((child) => this.#completesNormally(child)))
    );
  }
}
