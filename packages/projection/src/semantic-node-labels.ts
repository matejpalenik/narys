import type { Record_ControlPoint } from '@narys/semantic-model';
import type { NodeSyntax, NodeSyntaxAnalysis } from '@narys/semantic-model/domain/node-syntax';
import type { AcquiredSirSource } from '@narys/semantic-model/domain/sir-snapshot';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import {
  EvidenceRevisions,
  EvidenceVerificationError,
  PinnedEvidence,
} from '@narys/semantic-model/domain/source-evidence';
import type { PrimaryNode, ContextSelection } from '../contract/generated/model';
import type { ScopedInspectorRequest, ScopedInspectorResponse } from '../contract/scoped/model';
import {
  branchNavigationScope,
  type BranchNavigationResult,
  type BranchPredicate,
} from './branch-navigation';

type Response = Extract<ScopedInspectorResponse, { section: 'source' }>;
type Target = Pick<Response, 'resultId' | 'scopeId' | 'context' | 'sourceStatus'> & {
  readonly node: PrimaryNode;
  readonly request: Omit<Extract<ScopedInspectorRequest, { section: 'source' }>, 'resultHandle'>;
};

/** Optional execution captions for an already inspected placement. Never replace a wire label or ID. */
export class SemanticNodeLabels {
  readonly #primary: AcquiredSirSource['primary'];
  readonly #evidence: PinnedEvidence;
  readonly #files = new Map<string, string>();
  readonly #analysis: NodeSyntaxAnalysis;
  readonly #snapshotId: string;
  readonly #context: string;
  readonly #decisions = new Map<string, BranchNavigationResult>();
  readonly #counts = new Map<string, string>();
  readonly #captions = new Map<string, string>();

  public constructor(
    scope: { snapshotId: string; context: ContextSelection },
    source: AcquiredSirSource,
    analysis: NodeSyntaxAnalysis,
    decisions: readonly BranchNavigationResult[],
  ) {
    this.#snapshotId = scope.snapshotId;
    this.#context = CanonicalIdentity.serialize(scope.context);
    this.#primary = source.primary;
    this.#evidence = new PinnedEvidence(EvidenceRevisions.create(source.primary, []), {
      read: (origin, path) => {
        const bytes = source.source.read(origin, path);
        if (!bytes || bytes.byteLength > 2_000_000) return;
        this.#files.set(path, new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes));
        return bytes;
      },
    });
    this.#analysis = analysis;
    for (const result of decisions) {
      if (
        result.snapshotId !== scope.snapshotId ||
        result.scopeId !== branchNavigationScope(result, true) ||
        CanonicalIdentity.serialize(result.context) !== this.#context ||
        !result.entryTransitionIds.length
      )
        continue;
      this.#decisions.set(result.targetId, result);
      for (const fact of result.predicates ?? []) {
        if (fact.test.kind !== 'positive-count' || this.#fact(result, fact.expression) !== fact)
          continue;
        const ref = result.references?.find((r) => r.name === fact.reference);
        const initial = ref?.steps[0];
        if (
          initial?.kind !== 'declaration' ||
          !ref?.changes?.writes.length ||
          !ref.changes.writes.every(
            (w) => w.kind === 'increment' && w.toUse.at(-1)?.targetId === fact.pointId,
          )
        )
          continue;
        this.#counts.set(initial.recordId, initial.evidenceId);
        for (const write of ref.changes.writes) this.#counts.set(write.recordId, write.evidenceId);
      }
    }
  }

  public boundary(node: PrimaryNode, point: Record_ControlPoint): string | undefined {
    if (node.recordKind !== 'ControlPoint' || point.id !== node.primaryId) return;
    if (point.pointKind === 'exit') return 'Function exit';
    if (point.pointKind === 'entry') return 'Function entry';
    return;
  }

  /** Combine already inspected steps only where every route through this
   * region witnesses their order. Containment cannot supply missing links. */
  public branchSummary(
    choiceId: string,
    regionId: string,
    members: readonly string[],
  ): string | undefined {
    const choice = this.#decisions.get(choiceId);
    if (!choice || members.length < 2) return;
    let witnessed = false;
    for (const { steps } of choice.paths) {
      const start = steps.findIndex(
        (step) => step.recordKind === 'BranchRegion' && step.recordId === regionId,
      );
      if (start < 0) continue;
      for (const [index, id] of members.entries()) {
        const from = steps[start + index];
        const to = steps[start + index + 1];
        if (
          !from?.evidenceIds.length ||
          !to?.evidenceIds.length ||
          to.sourceId !== from.targetId ||
          to.recordId !== id
        )
          return;
      }
      witnessed = true;
    }
    const titles = members.map((id) => this.#captions.get(id));
    if (!witnessed || !titles.every(Boolean)) return;
    const summary = titles.join(' · ');
    return summary.length <= 46 ? summary : undefined;
  }

  /** Source and branch results must come from the same authorized read as the selected node. */
  public project(target: Target, response: Response): string | undefined {
    const { node, request } = target;
    if (
      ![
        'Decision',
        'Assignment',
        'Return',
        'Throw',
        'Continue',
        'Break',
        'CallSite',
        'CollectionIteration',
        'MultiWaySelection',
      ].includes(node.recordKind)
    )
      return;
    const { data } = response;
    const at = data.location;
    const primary = this.#primary;
    if (
      data.status !== 'verified' ||
      response.schemaVersion !== request.schemaVersion ||
      response.resultId !== target.resultId ||
      response.scopeId !== target.scopeId ||
      response.sourceStatus !== target.sourceStatus ||
      response.sceneId !== request.sceneId ||
      response.snapshotId !== this.#snapshotId ||
      request.snapshotId !== this.#snapshotId ||
      CanonicalIdentity.serialize(target.context) !== this.#context ||
      CanonicalIdentity.serialize(response.context) !== this.#context ||
      response.selection.kind !== 'node' ||
      response.selection.id !== node.id ||
      request.selection.kind !== 'node' ||
      request.selection.id !== node.id ||
      response.citation.kind !== 'record' ||
      response.citation.recordId !== node.primaryId ||
      request.citation.kind !== 'record' ||
      request.citation.recordId !== node.primaryId ||
      response.contributionId !== request.contributionId ||
      request.evidenceId !== at.id ||
      at.origin !== 'primary' ||
      at.repositoryIdentifier !== primary.repository ||
      at.revisionIdentifier !== primary.revision ||
      at.revisionId !==
        CanonicalIdentity.recordId(primary, CanonicalIdentity.revisionKey(primary)) ||
      at.id !== CanonicalIdentity.recordId(primary, CanonicalIdentity.spanKey(primary, at))
    )
      return;
    try {
      if (this.#evidence.verify(primary, at) !== data.excerpt) return;
      const text = this.#files.get(at.path);
      if (!text) return;
      const syntax = this.#analysis.describe(at.path, text, at, node.recordKind);
      if (!syntax || syntax.kind !== node.recordKind) return;
      const label = this.#caption(syntax, node.primaryId, at.id);
      if (label && label.length <= 46) {
        this.#captions.set(
          node.primaryId,
          syntax.kind === 'Continue' && !syntax.label ? 'Continue' : label,
        );
        return label;
      }
    } catch (error) {
      if (!(error instanceof EvidenceVerificationError)) throw error;
    }
    return;
  }

  #caption(syntax: NodeSyntax, id: string, evidenceId: string): string | undefined {
    switch (syntax.kind) {
      case 'CollectionIteration':
        return this.#words(syntax.binding) ? 'For each ' + this.#words(syntax.binding) : undefined;
      case 'MultiWaySelection': {
        const subject = this.#words(syntax.subject);
        return subject ? 'Select ' + subject : 'Select a case';
      }
      case 'Continue':
        return syntax.label ? 'Continue ' + syntax.label : 'Continue to next iteration';
      case 'Break':
        return syntax.label ? 'Break ' + syntax.label : 'Break';
      case 'Throw':
        return 'Throw ' + (syntax.constructorName ?? 'exception');
      case 'CallSite': {
        const parts = syntax.callee.split('.');
        const method = parts.at(-1);
        if (!method || !this.#words(syntax.callee)) return;
        if (
          parts.length === 2 &&
          parts[0] &&
          parts[0] !== 'this' &&
          !syntax.arguments &&
          /^[a-z]+$/u.test(method)
        )
          return this.#upper(method) + ' ' + this.#words(parts[0]);
        return 'Call ' + (parts.length > 2 ? method : syntax.callee);
      }
      case 'Assignment': {
        const name = this.#words(syntax.name);
        if (!name) return;
        const counter =
          this.#counts.get(id) === evidenceId && !name.endsWith('count') ? ' count' : '';
        switch (syntax.operation) {
          case 'increment':
            return 'Increment ' + name + counter;
          case 'decrement':
            return 'Decrement ' + name;
          case 'extract':
            return 'Read ' + name;
          case 'assign':
            return 'Set ' + name;
          case 'initialize': {
            const callee = syntax.callee;
            if (callee && this.#words(callee)) {
              const method = callee.split('.').at(-1) ?? '';
              const action = this.#words(method);
              if (action.startsWith('find by ')) return 'Find ' + name + action.slice(4);
              if (action === 'find') return 'Find ' + name;
              if (action.includes(' ')) return this.#upper(action);
              if (callee.length < 24) return 'Call ' + callee.replace(/^this\./u, '');
            }
            return 'Initialize ' + name + counter;
          }
        }
      }
      case 'Return': {
        const value = syntax.value;
        switch (syntax.result) {
          case 'empty':
            return 'Return';
          case 'literal':
            return 'Return “' + value + '”';
          case 'name':
            return 'Return ' + (this.#words(value) || 'value');
          case 'status':
            return 'Return HTTP ' + value;
          case 'fields': {
            const fields = value.split(',').map((f) => this.#words(f));
            return fields.every(Boolean) && fields.join(', ').length <= 36
              ? 'Return ' + fields.join(', ')
              : 'Return object';
          }
          case 'json':
            return 'Return JSON';
          case 'conditional':
            return 'Return conditional result';
          case 'comparison':
            return 'Return comparison result';
          case 'call':
            return this.#words(value) ? 'Return result of ' + value : 'Return call result';
          case 'value':
            return 'Return value';
        }
      }
      case 'Decision': {
        const result = this.#decisions.get(id);
        const literal =
          syntax.expression.length <= 38 && !syntax.expression.includes('\n')
            ? syntax.expression
            : 'Check condition';
        if (!result || !result.expression || result.expression !== syntax.expression)
          return literal;
        const facts = syntax.operands.map((e) => this.#fact(result, e));
        if (!facts.every((f): f is BranchPredicate => !!f)) {
          // A falsy value need not be missing. Name the check, never assert absence.
          const check = syntax.negatedCheck;
          if (check && this.#words(check) && check.length <= 27) {
            return (
              (check.includes('.') ? check : this.#upper(this.#words(check))) + ' check failed?'
            );
          }
          return literal;
        }
        if (syntax.operator === 'or') {
          const validation = this.#validation(facts);
          if (validation) return validation;
        }
        if (facts.length > 2) return literal;
        const clauses = facts.map((f) => this.#clause(f));
        if (clauses.every(Boolean))
          return this.#upper(clauses.join(' ' + syntax.operator + ' ')) + '?';
        return literal;
      }
    }
    return;
  }

  #fact(result: BranchNavigationResult, expression: string): BranchPredicate | undefined {
    const matches = result.predicates?.filter((f) => f.expression === expression);
    const fact = matches?.[0];
    if (
      !fact ||
      matches?.length !== 1 ||
      !result.paths.some((path) =>
        path.steps.some(
          (step) =>
            step.sourceId === fact.pointId &&
            step.guardId === fact.guardId &&
            step.guardExpression === expression &&
            step.evidenceIds.includes(fact.evidenceId),
        ),
      )
    )
      return;
    return fact;
  }

  #clause({ reference, test, positiveOn }: BranchPredicate): string | undefined {
    const name = this.#words(reference.split('.').at(-1) ?? '');
    if (!name) return;
    const yes = positiveOn === 'true';
    switch (test.kind) {
      case 'positive-count':
        return /^[a-z]+ed$/u.test(name)
          ? (yes ? 'anything ' : 'nothing ') + name
          : name + (yes ? ' above zero' : ' is zero');
      case 'boolean': {
        if (name.startsWith('is ')) return (yes ? '' : 'not ') + name.slice(3);
        if (name.startsWith('can ')) return (yes ? 'can ' : 'cannot ') + name.slice(4);
        return name + (yes ? '' : ' off');
      }
      case 'present':
        return name + (yes ? ' present' : ' missing');
      case 'method': {
        const action = this.#words(test.method);
        if (action.startsWith('can ')) return (yes ? 'can ' : 'cannot ') + action.slice(4);
        return;
      }
      case 'null':
        return name + (yes ? ' is null' : ' is not null');
      case 'empty':
        return this.#words(reference.slice(0, -7)) + (yes ? ' empty' : ' not empty');
      case 'blank':
        return name + (yes ? ' blank' : ' not blank');
      case 'equals':
        return name + (yes ? ' is ' : ' is not ') + JSON.stringify(test.value);
      case 'property':
      case 'type':
      case 'at-least':
        return;
    }
  }

  // Summarize only a disjunction of rejection tests for one property. Another
  // guard (for example a feature flag) would change the meaning of the title.
  #validation(facts: BranchPredicate[]): string | undefined {
    const property = facts.find((f) => f.test.kind === 'property' && f.positiveOn === 'false');
    if (property?.test.kind !== 'property' || property.test.key.includes('.')) return;
    const field = property.reference + '.' + property.test.key;
    if (!facts.some((f) => f.reference === field)) return;
    for (const fact of facts) {
      if (fact === property) continue;
      const { test, positiveOn, reference } = fact;
      if (reference === property.reference) {
        if (test.kind === 'type' && test.type === 'object' && positiveOn === 'false') continue;
        if (test.kind === 'null' && positiveOn === 'true') continue;
      }
      if (reference === field) {
        if (test.kind === 'type' && positiveOn === 'false') continue;
        if (test.kind === 'blank' && positiveOn === 'true') continue;
      }
      return;
    }
    const name = this.#words(property.test.key);
    return name ? 'Missing or invalid ' + name + '?' : undefined;
  }

  #upper(s: string): string {
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  #words(identifier: string): string {
    if (!/^[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)*$/u.test(identifier)) return '';
    return identifier
      .replace(/([a-z0-9])([A-Z])/gu, '$1 $2')
      .replace(/[_.]+/gu, ' ')
      .toLowerCase()
      .replace(/\bid\b/gu, 'ID');
  }
}
