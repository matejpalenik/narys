import type {
  AnalysisRun,
  Association,
  IdentityKey,
  RecordId,
  RecordKind,
  Record_BehaviorGroup,
  Record_CallSite,
  Record_Callable,
  Record_SourceSpan,
  Record_SemanticRoleClaim,
  Record_TargetBinding,
  Record_background_work_and_events_StaticWorkHandoff,
  Record_WorkflowDefinition,
  Record_WorkflowStep,
  Record_WorkflowTransition,
  SirRecord,
  Snapshot,
} from '@narys/semantic-model';
import coreMapping from '@narys/semantic-model/ontology-mapping.json';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import { HttpRequestWitnesses } from '@narys/semantic-model/domain/http-request-witnesses';
import { CapabilitySourceWitnesses } from '../domain/capability-source-witnesses';
import { ResponsibilityMembership } from '../domain/responsibility-membership';
import { OntologySelection, type OntologyModule } from '../domain/ontology-selection';
import { SemanticContributions, type SemanticSupport } from '../domain/semantic-contributions';
import { SirControlFlow } from '@narys/semantic-model/domain/sir-control-flow';
import type { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import {
  SourceAnchorResolver,
  type SourceAnchorResolution,
} from '../domain/source-anchor-resolver';
import type {
  EvidenceSpan,
  PinnedSourceReader,
} from '@narys/semantic-model/domain/source-evidence';
import type {
  HandoffCallback,
  WorkflowEvidencePolicy,
  WorkHandoffProof,
} from '../domain/workflow-evidence-policy';
import { WorkflowWitnesses } from '@narys/semantic-model/domain/workflow-witnesses';
import { AssociationKinds, ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';
import type {
  FindingEvidenceAnchor,
  FindingReference,
  FindingSourceAnchor,
  SemanticFinding,
  SemanticFindingsArtifact,
} from '../contract/semantic-findings-contract';
import { SemanticFindingBatch } from './semantic-finding-batch';
import { TypeScriptSourceReachability } from './typescript-source-reachability';

/** Pinned structure and the trusted identity of the completed semantic producer run. */
interface BindingContext {
  readonly origin: SourceOrigin;
  readonly structure: Snapshot;
  readonly source: PinnedSourceReader;
  readonly producer: AnalysisRun;
  readonly investigable?: readonly OntologyModule[];
  readonly excludedPaths?: ReadonlySet<string>;
  readonly workflowEvidence?: WorkflowEvidencePolicy;
}

/** Durable diagnostics can keep local producer identifiers outside canonical identities. */
export type FindingDisposition =
  | { readonly id: string; readonly status: 'bound'; readonly recordId: RecordId }
  | { readonly id: string; readonly status: 'withheld'; readonly reason: string };

/** Local verification of one transition at its index in the original workflow proposal. */
export type WorkflowTransitionDisposition = {
  readonly findingId: string;
  readonly index: number;
  readonly evidenceIds: readonly RecordId<typeof RecordKinds.SourceSpan>[];
} & (
  | {
      readonly status: 'bound';
      readonly recordIds: readonly RecordId<typeof RecordKinds.WorkflowTransition>[];
    }
  | { readonly status: 'withheld' | 'unexamined'; readonly reason: string }
);

/** Canonical candidate and the producer-local outcomes that explain its coverage. */
export interface SemanticBindingResult {
  readonly draft: SirDraft;
  readonly dispositions: readonly FindingDisposition[];
  readonly findingEvidence: ReadonlyMap<string, FindingSourceReview>;
  readonly transitionDispositions: readonly WorkflowTransitionDisposition[];
}

interface Binding {
  readonly record: SirRecord;
  readonly support: SemanticSupport;
  readonly associations?: readonly Association[];
  readonly describe?: string;
  readonly invocationId?: RecordId<typeof RecordKinds.CallSite>;
  readonly ownership?: readonly RecordId[];
  readonly membership?: ResponsibilityMembership;
  readonly steps?: ReadonlyMap<string, Record_WorkflowStep>;
  readonly relatedRecords?: readonly SirRecord[];
  readonly limitations?: readonly BindingLimitation[];
  readonly capabilityEntries?: ReadonlySet<RecordId>;
  readonly implementationEvidence?: ReadonlyMap<RecordId, SemanticSupport['evidenceIds']>;
}

interface BindingLimitation {
  readonly reason: string;
  readonly evidenceIds: readonly RecordId<typeof RecordKinds.SourceSpan>[];
  readonly reviewedEvidenceIds?: readonly RecordId<typeof RecordKinds.SourceSpan>[];
}

/** Recorded citations and rejected parts of a locally checked finding. */
interface FindingSourceReview {
  readonly evidenceIds: readonly RecordId<typeof RecordKinds.SourceSpan>[];
  readonly limitations: readonly BindingLimitation[];
}

interface SourceChecks {
  readonly verified: Set<RecordId<typeof RecordKinds.SourceSpan>>;
  readonly rejected: Set<RecordId<typeof RecordKinds.SourceSpan>>;
}

interface WorkflowProgression {
  readonly from: Record_WorkflowStep;
  readonly to: Record_WorkflowStep;
  readonly kind: Record_WorkflowTransition['progressionKind'];
  readonly witness: SirRecord;
  readonly invocationId?: RecordId<typeof RecordKinds.CallSite>;
  readonly conditions: readonly RecordId<typeof RecordKinds.SourceSpan>[];
}

interface CursorEvidence {
  readonly admission: Record_CallSite;
  readonly produced: RecordId<typeof RecordKinds.SourceSpan>;
  readonly consumed: readonly RecordId<typeof RecordKinds.SourceSpan>[];
  readonly bindings: readonly FindingEvidenceAnchor[];
}

interface DelegatedCall {
  readonly site: Record_CallSite;
  readonly target: Record_Callable;
}

type WorkflowFinding = Extract<SemanticFinding, { kind: 'workflow' }>;
type RelationshipFinding = Extract<SemanticFinding, { kind: 'qualified-relationship' }>;

type StructuralMember = Extract<
  SirRecord,
  {
    kind:
      | typeof RecordKinds.SourceModule
      | typeof RecordKinds.Callable
      | typeof RecordKinds.ClassDeclaration
      | typeof RecordKinds.TypeDeclaration
      | typeof RecordKinds.InterfaceDeclaration;
  }
>;
type BehaviorMember = Extract<
  SirRecord,
  { kind: Record_BehaviorGroup['memberIds'][number] extends RecordId<infer Kind> ? Kind : never }
>;

class RejectedFinding extends Error {
  public readonly limitations: readonly BindingLimitation[];

  public constructor(reason: string, limitations: readonly BindingLimitation[] = []) {
    super(reason);
    this.limitations = limitations;
  }
}

/** Resolves and authorizes findings before they can contribute facts to the canonical draft. */
export class SemanticBindingService {
  readonly #context: BindingContext;

  public constructor(context: BindingContext) {
    this.#context = context;
  }

  public bind(artifact: SemanticFindingsArtifact): SemanticBindingResult {
    return new BindingAttempt(this.#context, new SemanticFindingBatch(artifact)).reconcile(
      artifact.ontologySelection,
    );
  }
}

class BindingAttempt {
  static readonly #semanticRoles: ReadonlySet<string> = new Set(
    coreMapping.semanticRoleRegistry.map(({ iri }) => iri),
  );
  readonly #anchors: SourceAnchorResolver;
  readonly #writer: SemanticContributions;
  readonly #records: ReadonlyMap<string, SirRecord>;
  readonly #existingOwners: Map<string, string> = new Map<string, string>();
  readonly #sourceParents: Map<string, string> = new Map<string, string>();
  readonly #bindings: Map<string, Binding> = new Map<string, Binding>();
  readonly #withheld: Map<string, string> = new Map<string, string>();
  readonly #withheldLimitations: Map<string, readonly BindingLimitation[]> = new Map<
    string,
    readonly BindingLimitation[]
  >();
  readonly #cited: Map<string, readonly RecordId<typeof RecordKinds.SourceSpan>[]> = new Map<
    string,
    readonly RecordId<typeof RecordKinds.SourceSpan>[]
  >();
  readonly #citedSpans: Map<RecordId<typeof RecordKinds.SourceSpan>, EvidenceSpan> = new Map<
    RecordId<typeof RecordKinds.SourceSpan>,
    EvidenceSpan
  >();
  readonly #checkedEvidence: Map<string, SourceChecks> = new Map<string, SourceChecks>();
  #activeEvidence: SourceChecks | undefined;
  #callsByCaller: ReadonlyMap<string, readonly Record_CallSite[]> | undefined;
  #capabilityWitnesses: CapabilitySourceWitnesses | undefined;
  readonly #sourceReachability: TypeScriptSourceReachability;
  #httpRequests: HttpRequestWitnesses | undefined;
  #modules: ReadonlySet<OntologyModule> = new Set(['software']);
  readonly #context: BindingContext;
  readonly #batch: SemanticFindingBatch;

  public constructor(context: BindingContext, batch: SemanticFindingBatch) {
    this.#context = context;
    this.#batch = batch;
    this.#sourceReachability = new TypeScriptSourceReachability(
      context.origin,
      context.source,
      context.excludedPaths,
    );

    this.#anchors = new SourceAnchorResolver({
      origin: context.origin,
      structure: context.structure,
      source: context.source,
      ...(context.excludedPaths === undefined ? {} : { excludedPaths: context.excludedPaths }),
    });
    this.#writer = new SemanticContributions(context.structure, context.origin, context.producer);
    this.#records = new Map(context.structure.records.map((record) => [record.id, record]));
    for (const association of context.structure.associations) {
      if (association.kind === AssociationKinds.StructuralPart)
        this.#existingOwners.set(association.targetId, association.sourceId);
      if (
        association.kind === AssociationKinds.StructuralPart ||
        association.kind === AssociationKinds.Declares
      )
        this.#sourceParents.set(association.targetId, association.sourceId);
    }
  }

  public reconcile(
    selections: SemanticFindingsArtifact['ontologySelection'],
  ): SemanticBindingResult {
    const ontology = this.#selectOntology(selections);
    this.#modules = new Set(ontology.modules);
    const findings = this.#batch.findings();
    const { ready, cyclic } = this.#batch.bindingOrder();
    for (const id of cyclic) this.#withheld.set(id, 'cyclic-finding-dependency');
    for (const finding of ready) this.#allocate(finding);
    this.#rejectConflictingOwnership();
    this.#rejectConflictingWorkflows();
    this.#rejectWithheldDependencies();
    const records = new Map(this.#records);
    const associations = [...this.#context.structure.associations];
    for (const [id, binding] of this.#bindings) {
      if (this.#withheld.has(id)) continue;
      records.set(binding.record.id, binding.record);
      for (const step of binding.steps?.values() ?? []) records.set(step.id, step);
      for (const related of binding.relatedRecords ?? []) records.set(related.id, related);
      associations.push(...(binding.associations ?? []));
    }
    const witnesses = new WorkflowWitnesses(
      records,
      associations,
      this.#context.structure.provenance,
      this.#citedSpans,
      this.#context.structure.contexts,
    );
    const dispositions: FindingDisposition[] = [];
    const findingEvidence = new Map<string, FindingSourceReview>();
    const transitionDispositions: WorkflowTransitionDisposition[] = [];
    for (const finding of findings) {
      const reason = this.#withheld.get(finding.id);
      const binding = this.#bindings.get(finding.id);
      const sourceChecks = this.#checkedEvidence.get(finding.id);
      if (reason !== undefined || binding === undefined) {
        const withheld = reason ?? 'finding-unresolved';
        const evidence = this.#cited.get(finding.id) ?? [];
        const limitations = this.#withheldLimitations.get(finding.id) ?? [];
        if (
          finding.kind === 'qualified-relationship' &&
          finding.relationship.kind === 'static-work-handoff' &&
          this.#modules.has('background_work_and_events')
        )
          this.#writer.workHandoffGap(withheld, evidence);
        else this.#writer.gap(withheld, evidence);
        for (const limitation of limitations)
          this.#writer.gap(limitation.reason, limitation.evidenceIds);
        dispositions.push({ id: finding.id, status: 'withheld', reason: withheld });
        findingEvidence.set(finding.id, {
          evidenceIds: [
            ...new Set([...(sourceChecks?.verified ?? []), ...(sourceChecks?.rejected ?? [])]),
          ].sort(),
          limitations: limitations.map(({ reason, evidenceIds, reviewedEvidenceIds }) => ({
            reason,
            evidenceIds: reviewedEvidenceIds ?? evidenceIds,
          })),
        });
        if (finding.kind === 'workflow') {
          for (const index of finding.transitions.keys()) {
            transitionDispositions.push({
              findingId: finding.id,
              index,
              status: 'unexamined',
              reason: 'workflow-withheld',
              evidenceIds: [],
            });
          }
        }
        continue;
      }
      if (binding.invocationId !== undefined)
        this.#writer.corroborateInvocation(
          binding.invocationId,
          binding.record.id,
          binding.support,
        );
      else if (binding.record.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment)
        this.#writer.corroborateRequest(binding.record.id, binding.support);
      else if (binding.describe !== undefined)
        this.#writer.describe(binding.record.id, binding.describe, binding.support);
      else this.#writer.record(binding.record, binding.support);
      for (const association of binding.associations ?? []) {
        const evidence = binding.implementationEvidence?.get(association.targetId);
        const member = binding.membership?.evidence(association.targetId);
        if (association.kind === AssociationKinds.ImplementedBy && evidence !== undefined)
          this.#writer.associateImplementation(association, evidence);
        else if (member !== undefined)
          this.#writer.associate(association, { basis: 'inferred', evidenceIds: member });
        else this.#writer.associate(association, binding.support);
      }
      for (const related of binding.relatedRecords ?? [])
        this.#writer.record(related, binding.support);
      const workflow =
        binding.record.kind === RecordKinds.WorkflowDefinition ? binding.record : undefined;
      const limitations = [...(binding.limitations ?? [])];
      const gapSubject =
        workflow?.id ??
        (finding.kind === 'capability' || finding.kind === 'responsibility'
          ? binding.record.id
          : undefined);
      for (const limitation of limitations)
        this.#writer.gap(limitation.reason, limitation.evidenceIds, gapSubject);
      if ('classifications' in finding) {
        for (const classification of new Set(finding.classifications ?? [])) {
          if (classification !== binding.record.kind) {
            const reason = `Classification requires an established witness for ${classification}.`;
            this.#writer.gap(reason, binding.support.evidenceIds);
            limitations.push({ reason, evidenceIds: binding.support.evidenceIds });
          }
        }
      }
      findingEvidence.set(finding.id, {
        evidenceIds: [...(sourceChecks?.verified ?? [])].sort(),
        limitations: limitations.map(({ reason, evidenceIds, reviewedEvidenceIds }) => ({
          reason,
          evidenceIds: reviewedEvidenceIds ?? evidenceIds,
        })),
      });
      if (finding.kind === 'workflow' && workflow !== undefined && binding.steps !== undefined) {
        for (const step of binding.steps.values()) this.#writer.record(step, binding.support);
        // A proven handoff can establish a concrete ingress configuration for later calls.
        const progression = finding.transitions
          .map((transition, index) => ({ transition, index }))
          .sort(
            (left, right) =>
              Number(right.transition.progression.kind === 'handoff') -
              Number(left.transition.progression.kind === 'handoff'),
          );
        const checked: WorkflowTransitionDisposition[] = [];
        for (const { transition, index } of progression) {
          const evidence: SourceChecks = { verified: new Set(), rejected: new Set() };
          try {
            const steps = binding.steps;
            const produced = this.#withSourceChecks(evidence, () =>
              this.#transition(steps, transition, witnesses, records),
            );
            checked[index] = {
              findingId: finding.id,
              index,
              status: 'bound',
              recordIds: produced.map(({ id }) => id),
              evidenceIds: [
                ...new Set([
                  ...evidence.verified,
                  ...produced.flatMap(({ evidenceIds }) => evidenceIds),
                ]),
              ].sort(),
            };
          } catch (error) {
            if (!(error instanceof RejectedFinding)) throw error;
            const citations = transition.evidence.flatMap((anchor) => {
              const verified = this.#anchors.verifyEvidence(anchor);
              return verified.kind === 'verified' ? [this.#addEvidence(verified.span)] : [];
            });
            this.#writer.gap(error.message, citations, workflow.id);
            checked[index] = {
              findingId: finding.id,
              index,
              status: 'withheld',
              reason: error.message,
              evidenceIds: [
                ...new Set([...evidence.verified, ...evidence.rejected, ...citations]),
              ].sort(),
            };
          }
        }
        transitionDispositions.push(...checked);
      }
      dispositions.push({ id: finding.id, status: 'bound', recordId: binding.record.id });
    }
    return {
      draft: this.#writer.finish(ontology),
      dispositions,
      findingEvidence,
      transitionDispositions,
    };
  }

  #selectOntology(selections: SemanticFindingsArtifact['ontologySelection']): Snapshot['ontology'] {
    const allowed = this.#context.investigable ?? OntologySelection.registeredModules();
    const applicable = new Set<OntologyModule>(['software']);
    const seen = new Set<OntologyModule>();
    for (const { module, applicability, evidence } of selections) {
      if (seen.has(module)) {
        if (module !== 'software') applicable.delete(module);
        this.#writer.gap(`Ontology applicability is ambiguous for ${module}.`, []);
        continue;
      }
      seen.add(module);
      if (module === 'software' || applicability !== 'applicable') continue;
      if (
        allowed.includes(module) &&
        evidence.length > 0 &&
        evidence.every((anchor) => this.#anchors.verifyEvidence(anchor).kind === 'verified')
      )
        applicable.add(module);
      else this.#writer.gap(`Ontology applicability was withheld for ${module}.`, []);
    }
    const established = OntologySelection.registeredModules().filter((module) =>
      this.#context.structure.ontology.modules.includes(module),
    );
    return {
      ...this.#context.structure.ontology,
      modules: OntologySelection.closureFor(new Set([...established, ...applicable]))
        .validationModules,
    };
  }

  #allocate(finding: SemanticFinding): void {
    const evidence: SourceChecks = { verified: new Set(), rejected: new Set() };
    try {
      const result = this.#withSourceChecks(evidence, () => this.#prepare(finding));
      this.#bindings.set(finding.id, result);
    } catch (error) {
      if (!(error instanceof RejectedFinding)) throw error;
      this.#withheld.set(finding.id, error.message);
      if (error.limitations.length > 0)
        this.#withheldLimitations.set(finding.id, error.limitations);
    } finally {
      this.#checkedEvidence.set(finding.id, evidence);
    }
  }

  #withSourceChecks<Value>(checks: SourceChecks, read: () => Value): Value {
    const parent = this.#activeEvidence;
    this.#activeEvidence = checks;
    try {
      return read();
    } finally {
      this.#activeEvidence = parent;
    }
  }

  #prepare(finding: SemanticFinding): Binding {
    if (finding.kind === 'capability') return this.#capability(finding);
    if (finding.kind === 'responsibility') return this.#responsibility(finding);
    const evidenceIds = this.#verifiedEvidence(finding.evidence ?? []);
    this.#cited.set(finding.id, evidenceIds);
    if (finding.kind === 'limitation') throw new RejectedFinding(finding.reason);
    const support = { basis: 'inferred' as const, evidenceIds };
    switch (finding.kind) {
      case 'system-purpose':
        return {
          record: {
            ...this.#identity(RecordKinds.System, [this.#context.structure.sourceRevisionId]),
            descriptiveName: finding.name,
            semanticDescription: finding.purpose,
            evidenceIds: support.evidenceIds,
          },
          support,
        };
      case 'behavior-group':
        return this.#behaviorGroup(finding, support);
      case 'interpretation': {
        const subject = this.#reference(finding.subject);
        if (finding.role !== undefined) {
          if (!BindingAttempt.#registeredRole(finding.role))
            throw new RejectedFinding('unknown-semantic-role');
          return {
            record: {
              ...this.#identity(RecordKinds.SemanticRoleClaim, [
                subject.id,
                finding.role,
                support.basis,
              ]),
              subjectId: subject.id,
              roleIri: finding.role,
              basis: support.basis,
              semanticDescription: finding.description,
              evidenceIds: support.evidenceIds,
            },
            support,
          };
        }
        return { record: subject, describe: finding.description, support };
      }
      case 'workflow':
        return this.#workflow(finding, support);
      case 'qualified-relationship':
        return this.#relationship(finding, support);
    }
  }

  #responsibility(finding: Extract<SemanticFinding, { kind: 'responsibility' }>): Binding {
    const limitations: BindingLimitation[] = [];
    const citations = this.#proposalCitations(finding.evidence, limitations);
    this.#cited.set(finding.id, [...citations.keys()].sort());
    const scope = finding.scope === undefined ? undefined : this.#reference(finding.scope);
    const proposed = this.#supportedClaims(
      finding.members,
      ({ role, anchor }) => {
        const resolution = this.#resolveSource(anchor);
        if (resolution.kind !== 'resolved')
          throw new RejectedFinding(`source-anchor-${resolution.kind}`);
        const { record, span } = resolution;
        if (!this.#structuralMember(record)) throw new RejectedFinding('invalid-structural-member');
        return { role, record, span };
      },
      (member) => member.anchor,
      limitations,
    );
    const membership = new ResponsibilityMembership(proposed, citations, this.#sourceParents, () =>
      this.#witnesses(),
    );
    const members = proposed.filter(({ record, span }) => {
      if (membership.evidence(record.id)) return true;
      limitations.push({ reason: 'responsibility-member-unconfirmed', evidenceIds: [span.id] });
      return false;
    });
    if (members.length === 0)
      throw new RejectedFinding('responsibility-members-unconfirmed', limitations);
    const evidenceIds = [...citations.keys()].filter((id) => membership.cited(id)).sort();
    for (const id of citations.keys()) {
      if (!membership.cited(id))
        limitations.push({ reason: 'responsibility-citation-unrelated', evidenceIds: [id] });
    }
    this.#activeEvidence?.verified.clear();
    for (const { record } of members) {
      for (const id of membership.evidence(record.id) ?? []) this.#activeEvidence?.verified.add(id);
    }
    if (finding.uncertainty !== undefined)
      limitations.push({
        reason: `Extraction reported uncertainty. ${finding.uncertainty}`,
        evidenceIds,
      });
    const support: SemanticSupport = { basis: 'inferred', evidenceIds };
    const ids = this.#normalizedIds(members.map(({ record }) => record));
    const record = {
      ...this.#identity(RecordKinds.Component, [
        scope?.id ?? this.#context.structure.sourceRevisionId,
        ...ids,
      ]),
      descriptiveName: finding.name,
      semanticDescription: finding.purpose,
      evidenceIds: support.evidenceIds,
    };
    const existing = new Set<string>(ids);
    const associations: Association[] = [];
    for (const { role, record: member } of members) {
      if (role === 'participant') {
        associations.push(
          this.#association(AssociationKinds.ComponentParticipation, record.id, member.id),
        );
        continue;
      }
      const owner = this.#existingOwners.get(member.id);
      if (owner === undefined)
        associations.push(this.#association(AssociationKinds.StructuralPart, record.id, member.id));
      else if (!existing.has(owner)) throw new RejectedFinding('existing-structural-owner');
    }
    if (
      scope?.kind === RecordKinds.System ||
      scope?.kind === RecordKinds.Application ||
      scope?.kind === RecordKinds.Component
    )
      associations.push(this.#association(AssociationKinds.StructuralPart, scope.id, record.id));
    const ownership = members.flatMap(({ role, record: member }) =>
      role === 'owner' ? [member.id] : [],
    );
    return { record, support, associations, ownership, membership, limitations };
  }

  #witnesses(): CapabilitySourceWitnesses {
    return (this.#capabilityWitnesses ??= new CapabilitySourceWitnesses(
      this.#records,
      this.#existingOwners,
      this.#anchors,
      this.#context.structure.coverage,
      this.#sourceReachability,
    ));
  }

  #capability(finding: Extract<SemanticFinding, { kind: 'capability' }>): Binding {
    const limitations: BindingLimitation[] = [];
    const citations = this.#proposalCitations(finding.evidence, limitations);
    this.#cited.set(finding.id, [...citations.keys()].sort());
    const scope = this.#reference(finding.exposedBy);
    if (!this.#isExposingElement(scope)) throw new RejectedFinding('invalid-capability-owner');
    // A v1 citation locates source. It does not by itself establish an operation contract.
    for (const [role, anchors] of [
      ['input', finding.inputs],
      ['outcome', finding.outcomes],
    ] as const) {
      for (const anchor of anchors ?? []) {
        const checked = this.#anchors.verifyEvidence(anchor);
        if (checked.kind === 'verified') {
          limitations.push({
            reason: `capability-${role}-unconfirmed`,
            evidenceIds: [this.#addEvidence(checked.span, this.#activeEvidence?.rejected)],
          });
        } else limitations.push({ reason: `capability-${role}-${checked.kind}`, evidenceIds: [] });
      }
    }
    const witnesses = this.#witnesses();
    const entryRecords = this.#supportedClaims(
      finding.entries,
      (anchor) => {
        const entry = this.#resolve(anchor);
        if (!witnesses.executable(entry))
          throw new RejectedFinding('capability-entry-body-unconfirmed');
        if (!this.#capabilityEntryInScope(entry, scope, finding.exposedBy))
          throw new RejectedFinding('capability-entry-outside-exposing-scope');
        return entry;
      },
      (anchor) => anchor,
      limitations,
    );
    const confirmed = this.#supportedClaims(
      finding.implementations,
      (anchor) => {
        const implementation = this.#resolve(anchor);
        if (
          implementation.kind !== RecordKinds.ClassDeclaration &&
          (implementation.kind !== RecordKinds.Callable || !witnesses.executable(implementation))
        )
          throw new RejectedFinding('invalid-capability-implementation');
        const examined = entryRecords.map((entry) =>
          witnesses.find(entry, implementation, citations),
        );
        const supported = examined.flatMap((result) =>
          result.kind === 'witnessed' ? [result.witness] : [],
        );
        const reached = new Set(
          examined
            .map((result) =>
              result.kind === 'witnessed' ? result.witness.target.id : result.reachedId,
            )
            .filter((id) => id !== undefined),
        );
        if (
          implementation.kind === RecordKinds.ClassDeclaration &&
          (reached.size > 1 ||
            examined.some(
              (result) =>
                result.kind === 'unconfirmed' &&
                (result.reason === 'capability-class-ambiguous' ||
                  result.reason === 'capability-traversal-limit'),
            ))
        )
          throw new RejectedFinding('capability-class-ambiguous');
        if (supported.length === 0) throw new RejectedFinding(this.#capabilityFailure(examined));
        const pinned = supported.flatMap((witness) => {
          if (witness.evidence.some((span) => this.#anchors.excerpt(span) === undefined)) return [];
          const headers = witness.headers.map(({ declaration, body }) =>
            this.#capabilityHeader(declaration, body),
          );
          if (headers.some((span) => span === undefined)) return [];
          return [
            {
              ...witness,
              evidenceIds: [
                ...witness.evidence.map(({ id }) => id),
                ...headers.flatMap((span) => (span === undefined ? [] : [this.#addEvidence(span)])),
              ],
            },
          ];
        });
        if (pinned.length === 0) throw new RejectedFinding('capability-witness-source-unconfirmed');
        return pinned;
      },
      (anchor) => anchor,
      limitations,
    ).flat();
    const entries = this.#normalizedIds(confirmed.map(({ entry }) => entry));
    const usedCitations = new Set(confirmed.flatMap(({ citations }) => [...citations]));
    for (const id of citations.keys()) {
      if (!usedCitations.has(id))
        limitations.push({ reason: 'capability-citation-unrelated', evidenceIds: [id] });
    }
    if (entries.length === 0)
      throw new RejectedFinding('capability-entry-or-implementation-unestablished', limitations);
    const entryIds = new Set(entries);
    for (const entry of entryRecords) {
      if (!entryIds.has(entry.id))
        limitations.push({
          reason: 'capability-entry-connection-unconfirmed',
          evidenceIds: entry.evidenceIds,
        });
    }
    const implementationEvidence = new Map<Record_Callable['id'], SemanticSupport['evidenceIds']>();
    for (const { target, evidenceIds } of confirmed) {
      implementationEvidence.set(
        target.id,
        [...new Set([...(implementationEvidence.get(target.id) ?? []), ...evidenceIds])].sort(),
      );
    }
    const implementations = [...implementationEvidence.keys()].sort();
    const evidenceIds = [...new Set([...implementationEvidence.values()].flat())].sort();
    this.#activeEvidence?.verified.clear();
    for (const id of evidenceIds) this.#activeEvidence?.verified.add(id);
    if (finding.uncertainty !== undefined)
      limitations.push({
        reason: `Extraction reported uncertainty. ${finding.uncertainty}`,
        evidenceIds,
      });
    const record = {
      ...this.#identity(RecordKinds.Operation, [
        scope.id,
        entries.length,
        ...entries,
        ...implementations,
      ]),
      descriptiveName: finding.name,
      semanticDescription: finding.purpose,
      evidenceIds,
    };
    return {
      record,
      support: { basis: 'inferred', evidenceIds },
      limitations,
      capabilityEntries: entryIds,
      implementationEvidence,
      associations: [
        this.#association(AssociationKinds.ExposesOperation, scope.id, record.id),
        ...implementations.map((id) =>
          this.#association(AssociationKinds.ImplementedBy, record.id, id),
        ),
      ],
    };
  }

  #proposalCitations(
    evidence: readonly FindingEvidenceAnchor[],
    limitations: BindingLimitation[],
  ): ReadonlyMap<Record_SourceSpan['id'], EvidenceSpan> {
    const citations = new Map<Record_SourceSpan['id'], EvidenceSpan>();
    for (const anchor of evidence) {
      const verified = this.#anchors.verifyEvidence(anchor);
      if (verified.kind === 'verified') {
        citations.set(
          this.#addEvidence(verified.span, this.#activeEvidence?.rejected),
          verified.span,
        );
      } else {
        limitations.push({ reason: `evidence-anchor-${verified.kind}`, evidenceIds: [] });
      }
    }
    return citations;
  }

  #capabilityHeader(
    declaration: Record_SourceSpan,
    body: Record_SourceSpan,
  ): EvidenceSpan | undefined {
    if (
      declaration.path !== body.path ||
      declaration.startByte > body.startByte ||
      declaration.endByteExclusive < body.endByteExclusive ||
      declaration.startColumn === undefined ||
      body.startColumn === undefined
    )
      return undefined;
    const located = this.#anchors.verifyEvidence({
      path: declaration.path,
      range: {
        kind: 'columns',
        startLine: declaration.startLine,
        startColumn: declaration.startColumn,
        endLine: body.startLine,
        endColumn: body.startColumn,
      },
    });
    return located.kind === 'verified' &&
      located.span.fileSha256 === declaration.fileSha256 &&
      located.span.fileSha256 === body.fileSha256
      ? located.span
      : undefined;
  }

  #capabilityFailure(examined: readonly ReturnType<CapabilitySourceWitnesses['find']>[]): string {
    const failures = new Set(
      examined.flatMap((result) => (result.kind === 'unconfirmed' ? [result.reason] : [])),
    );
    return (
      [
        'capability-traversal-limit',
        'capability-citation-unrelated',
        'capability-dispatch-unconfirmed',
      ].find((reason) => failures.has(reason)) ?? 'capability-connection-unconfirmed'
    );
  }

  #capabilityEntryInScope(
    entry: Record_Callable | Record_CallSite,
    scope: SirRecord,
    reference: FindingReference,
  ): boolean {
    if (scope.kind === RecordKinds.System) return true;
    const members = new Set<string>([scope.id]);
    if (reference.kind === 'finding') {
      for (const association of this.#bindings.get(reference.id)?.associations ?? []) {
        if (
          association.sourceId === scope.id &&
          (association.kind === AssociationKinds.StructuralPart ||
            association.kind === AssociationKinds.ComponentParticipation)
        )
          members.add(association.targetId);
      }
    }
    let enclosing: string | undefined =
      entry.kind === RecordKinds.CallSite ? entry.callerId : entry.id;
    const visited = new Set<string>();
    while (enclosing !== undefined && !visited.has(enclosing)) {
      if (members.has(enclosing)) return true;
      visited.add(enclosing);
      enclosing = this.#sourceParents.get(enclosing);
    }
    return false;
  }

  #callsOf(caller: RecordId): readonly Record_CallSite[] {
    if (this.#callsByCaller === undefined) {
      const byCaller = new Map<string, Record_CallSite[]>();
      for (const record of this.#records.values()) {
        if (record.kind !== RecordKinds.CallSite || record.callerId === undefined) continue;
        const calls = byCaller.get(record.callerId);
        if (calls === undefined) byCaller.set(record.callerId, [record]);
        else calls.push(record);
      }
      this.#callsByCaller = byCaller;
    }
    return this.#callsByCaller.get(caller) ?? [];
  }

  #supportedClaims<Claim, Bound>(
    claims: readonly Claim[],
    bind: (claim: Claim) => Bound,
    cite: (claim: Claim) => FindingEvidenceAnchor,
    limitations: BindingLimitation[],
  ): Bound[] {
    const established: Bound[] = [];
    for (const claim of claims) {
      const checks: SourceChecks = { verified: new Set(), rejected: new Set() };
      const parent = this.#activeEvidence;
      try {
        established.push(this.#withSourceChecks(checks, () => bind(claim)));
        for (const id of checks.verified) parent?.verified.add(id);
        for (const id of checks.rejected) parent?.rejected.add(id);
      } catch (error) {
        if (!(error instanceof RejectedFinding)) throw error;
        const evidence = this.#anchors.verifyEvidence(cite(claim));
        const evidenceIds =
          evidence.kind === 'verified' ? [this.#addEvidence(evidence.span, checks.verified)] : [];
        const reviewedEvidenceIds = [...new Set([...checks.verified, ...checks.rejected])].sort();
        for (const id of reviewedEvidenceIds) parent?.rejected.add(id);
        limitations.push({
          reason: error.message,
          evidenceIds,
          reviewedEvidenceIds,
        });
      }
    }
    return established;
  }

  #behaviorGroup(
    finding: Extract<SemanticFinding, { kind: 'behavior-group' }>,
    support: SemanticSupport,
  ): Binding {
    const region = this.#resolve(finding.region);
    if (!this.#isRegion(region)) throw new RejectedFinding('invalid-behavior-region');
    const members = finding.members.map((anchor) => {
      const member = this.#resolve(anchor);
      if (
        !this.#isBehaviorMember(member) ||
        !SirControlFlow.contains(this.#records, region.id, member.id)
      )
        throw new RejectedFinding('invalid-behavior-group-member');
      return member;
    });
    const record = {
      ...this.#identity(RecordKinds.BehaviorGroup, [region.id, ...this.#normalizedIds(members)]),
      descriptiveName: finding.name,
      ...(finding.purpose === undefined ? {} : { semanticDescription: finding.purpose }),
      evidenceIds: support.evidenceIds,
      basis: support.basis,
      regionId: region.id,
      memberIds: [...new Set(members.map(({ id }) => id))].sort(),
    } satisfies Record_BehaviorGroup;
    return { record, support };
  }

  #workflow(finding: WorkflowFinding, support: SemanticSupport): Binding {
    const scopeId = this.#workflowScope(finding.scope);
    const proposed = new Map(finding.steps.map((step) => [step.id, step]));
    if (proposed.size !== finding.steps.length)
      throw new RejectedFinding('duplicate-workflow-step-alias');
    if (finding.entries.some((id) => !proposed.has(id)))
      throw new RejectedFinding('unknown-workflow-entry');
    const limitations: BindingLimitation[] = [];
    const parts = new Map(
      this.#supportedClaims(
        finding.steps,
        (step) => {
          const participant = this.#reference(step.participant);
          if (!WorkflowWitnesses.participant(participant))
            throw new RejectedFinding('invalid-workflow-participant');
          const occurrence = this.#stepOccurrence(participant, step);
          const outcome =
            step.outcome === undefined
              ? undefined
              : this.#supportedClaims(
                  [step.outcome],
                  (anchor) => this.#participationEvidence(participant, anchor),
                  (anchor) => anchor,
                  limitations,
                )[0];
          return [step.id, { step, participant, occurrence, outcome }] as const;
        },
        (step) => step.occurrence,
        limitations,
      ),
    );
    const entries = finding.entries.flatMap((id) => {
      const entry = parts.get(id);
      return entry === undefined
        ? []
        : [CanonicalIdentity.tuple([entry.participant.id, entry.occurrence])];
    });
    if (entries.length === 0) throw new RejectedFinding('unverified-workflow-entry');
    const outcomes = [...parts.values()].flatMap(({ outcome }) =>
      outcome === undefined ? [] : [outcome],
    );
    const definition = this.#identity(RecordKinds.WorkflowDefinition, [
      scopeId,
      CanonicalIdentity.tuple([...new Set(entries)].sort()),
      CanonicalIdentity.tuple([...new Set(outcomes)].sort()),
    ]);
    const steps = new Map<string, Record_WorkflowStep>();
    for (const { step, participant, occurrence, outcome } of parts.values()) {
      const record = {
        ...this.#identity(RecordKinds.WorkflowStep, [definition.id, participant.id, occurrence]),
        workflowId: definition.id,
        participantId: participant.id,
        occurrenceSpanId: occurrence,
        ...(outcome === undefined ? {} : { outcomeSpanId: outcome }),
        descriptiveName: step.name,
        evidenceIds:
          outcome === undefined
            ? [occurrence]
            : [occurrence, outcome].filter((value, i, all) => all.indexOf(value) === i),
      } satisfies Record_WorkflowStep;
      steps.set(step.id, record);
    }
    if (new Set([...steps.values()].map(({ id }) => id)).size !== steps.size)
      throw new RejectedFinding('indistinguishable-workflow-step-occurrences');
    const entryStepIds = [...new Set(finding.entries.map((id) => steps.get(id)?.id))]
      .filter((id) => id !== undefined)
      .sort();
    const record = {
      ...definition,
      scopeId,
      descriptiveName: finding.name,
      semanticDescription: finding.objective,
      basis: 'inferred',
      entryStepIds,
      evidenceIds: support.evidenceIds,
    } satisfies Record_WorkflowDefinition;
    return { record, steps, limitations, support: { ...support, basis: 'inferred' } };
  }

  #workflowScope(reference: WorkflowFinding['scope']): Record_WorkflowDefinition['scopeId'] {
    if (reference === undefined) return this.#context.structure.sourceRevisionId;
    const scope = this.#reference(reference);
    if (this.#isExposingElement(scope)) return scope.id;
    if (scope.kind === RecordKinds.Operation && reference.kind === 'finding') {
      const exposure = this.#bindings
        .get(reference.id)
        ?.associations?.find(
          (association) =>
            association.kind === AssociationKinds.ExposesOperation &&
            association.targetId === scope.id,
        );
      if (exposure !== undefined) return exposure.sourceId;
    }
    throw new RejectedFinding('invalid-workflow-scope');
  }

  #relationship(finding: RelationshipFinding, support: SemanticSupport): Binding {
    const relation = finding.relationship;
    if (relation.kind === 'invokes')
      return this.#bindInvocation(
        relation.source,
        relation.target,
        relation.callOrRegistration,
        support,
      );
    if (relation.kind === 'http-request')
      return this.#bindRequest(
        relation.source,
        relation.target,
        relation.callOrRegistration,
        support,
      );
    if (relation.kind !== 'static-work-handoff' || !this.#modules.has('background_work_and_events'))
      throw new RejectedFinding('relationship-witness-not-established');
    const writeSpan = this.#verifiedSpan(relation.write);
    const claimSpan = this.#verifiedSpan(relation.claim);
    const dispatchSpan = this.#verifiedSpan(relation.dispatch);
    const mediatorSpan = this.#verifiedSpan(relation.mediator);
    const workSpan = this.#verifiedSpan(relation.work);
    const consumer = this.#reference(relation.consumer);
    const declaration =
      relation.consumer.kind === 'source' && consumer.kind === RecordKinds.Callable
        ? this.#resolveSource(relation.consumer.anchor)
        : undefined;
    const proof = this.#context.workflowEvidence?.handoff({
      write: writeSpan,
      claim: claimSpan,
      dispatch: dispatchSpan,
      mediator: mediatorSpan,
      work: workSpan,
      ...(declaration?.kind === 'resolved' && declaration.record.id === consumer.id
        ? { consumer: declaration.span }
        : {}),
    });
    if (proof === undefined) throw new RejectedFinding('work-handoff-correlation-not-established');
    const write = this.#resolve({ ...proof.write, kind: 'invocation' });
    const admissionSite =
      proof.admission === undefined
        ? write
        : this.#resolve({ ...proof.admission, kind: 'invocation' });
    const claim = this.#resolve({ ...proof.claim, kind: 'invocation' });
    const dispatch = this.#resolve({ ...proof.dispatch, kind: 'invocation' });
    if (
      write.kind !== RecordKinds.CallSite ||
      admissionSite.kind !== RecordKinds.CallSite ||
      claim.kind !== RecordKinds.CallSite ||
      dispatch.kind !== RecordKinds.CallSite
    )
      throw new RejectedFinding('work-handoff-call-site-not-established');
    for (const { invocation, callable } of proof.adapterBindings ?? []) {
      const call = this.#resolve({ ...invocation, kind: 'invocation' });
      const adapter = this.#resolve({ ...callable, kind: 'callable' });
      if (call.kind !== RecordKinds.CallSite || this.#uniqueCallableTarget(call)?.id !== adapter.id)
        throw new RejectedFinding('work-handoff-adapter-not-established');
    }
    const producer = this.#reference(relation.producer);
    this.#participationEvidence(producer, proof.write);
    this.#consumerEvidence(consumer, proof.claim, proof.dispatch);
    const admissionSites: Record_CallSite[] = [admissionSite];
    const admissionContext: FindingEvidenceAnchor[] = [];
    if (proof.admissionDispatch !== undefined) {
      const { invocation, ingress } = proof.admissionDispatch;
      const entry = this.#resolve({ ...ingress, kind: 'invocation' });
      const admissionDispatch = this.#resolve({ ...invocation, kind: 'invocation' });
      if (
        entry.kind !== RecordKinds.CallSite ||
        admissionDispatch.kind !== RecordKinds.CallSite ||
        producer.kind !== RecordKinds.Callable ||
        !admissionDispatch.applicableBindingIds.some((id) => {
          const target = this.#records.get(id);
          return (
            target?.kind === RecordKinds.TargetBinding &&
            target.callableId === producer.id &&
            target.bindingLevel === 'implementation' &&
            entry.evidenceIds.some((evidence) => target.evidenceIds.includes(evidence))
          );
        })
      )
        throw new RejectedFinding('work-handoff-admission-dispatch-not-established');
      admissionSites.push(admissionDispatch);
      admissionContext.push(invocation, ingress);
    }
    const dispatchTarget = this.#callableTarget(dispatch);
    const cursor = this.#cursorEvidence(dispatch, dispatchTarget, producer, proof);
    if (cursor !== undefined) admissionSites.push(cursor.admission);
    const produced = cursor === undefined ? [] : [cursor.produced];
    if (proof.forwarding !== undefined) {
      const forwarding = this.#resolve({ ...proof.forwarding.invocation, kind: 'invocation' });
      const called = this.#resolve({ ...proof.forwarding.callable, kind: 'callable' });
      if (
        forwarding.kind !== RecordKinds.CallSite ||
        this.#callableTarget(forwarding).id !== called.id
      )
        throw new RejectedFinding('work-handoff-forwarding-not-established');
      this.#participationEvidence(called, proof.claim);
    }
    const correlation = relation.correlation.map(({ producer, consumer }) => ({
      source: this.#verifiedSpan(producer),
      target: this.#verifiedSpan(consumer),
    }));
    if (
      correlation.some(
        ({ source, target }) =>
          !this.#citesOccurrence(source, writeSpan) || !this.#citesOccurrence(target, claimSpan),
      )
    )
      throw new RejectedFinding('work-handoff-correlation-citation-mismatch');
    const guard = this.#verifiedSpan(proof.eligibility);
    const dispatcherConditions = (proof.dispatchConditions ?? []).map((anchor) =>
      this.#verifiedSpan(anchor),
    );
    const eligibility = (relation.eligibility ?? []).map((anchor) => this.#verifiedSpan(anchor));
    if (
      eligibility.some(
        (span) =>
          ![claimSpan, guard, ...dispatcherConditions].some((condition) =>
            this.#citesOccurrence(span, condition),
          ),
      )
    )
      throw new RejectedFinding('work-handoff-eligibility-citation-mismatch');
    const resourceSupport = this.#addEvidence(
      proof.mediatorDeclaration === undefined
        ? mediatorSpan
        : this.#verifiedSpan(proof.mediatorDeclaration),
    );
    const writeEvidence = this.#addEvidence(this.#verifiedSpan(proof.write));
    const claimEvidence = this.#addEvidence(this.#verifiedSpan(proof.claim));
    const dispatchEvidence = this.#addEvidence(this.#verifiedSpan(proof.dispatch));
    const admissionEvidence =
      proof.admission === undefined
        ? writeEvidence
        : this.#addEvidence(this.#verifiedSpan(proof.admission));
    const executionEvidence = [
      dispatchEvidence,
      ...this.#verifiedEvidence([...(proof.executionEvidence ?? []), ...(cursor?.bindings ?? [])]),
    ];
    const claimCondition =
      proof.claimCondition === undefined
        ? claimEvidence
        : this.#addEvidence(this.#verifiedSpan(proof.claimCondition));
    const eligibilityEvidence = [
      ...new Set([
        claimEvidence,
        claimCondition,
        this.#addEvidence(guard),
        ...dispatcherConditions.map((span) => this.#addEvidence(span)),
      ]),
    ].sort();
    const correlationEvidence = [
      ...new Set([
        writeEvidence,
        claimEvidence,
        ...correlation.flatMap(({ source, target }) => [
          this.#addEvidence(source),
          this.#addEvidence(target),
        ]),
      ]),
    ].sort();
    const resourceParts = [resourceSupport, proof.resource];
    const mediator = {
      ...(this.#modules.has('sql_database')
        ? this.#identity(RecordKinds.SqlDatabase.Table, resourceParts)
        : this.#identity(RecordKinds.DataResource, resourceParts)),
      descriptiveName: proof.resource,
      evidenceIds: [resourceSupport],
    } satisfies SirRecord;
    const work = {
      ...this.#identity(RecordKinds.BackgroundWorkAndEvents.WorkDefinition, [
        mediator.id,
        dispatchTarget.id,
        ...proof.discriminator,
      ]),
      evidenceIds: [
        ...new Set([this.#addEvidence(workSpan), writeEvidence, dispatchEvidence, ...produced]),
      ].sort(),
    } satisfies SirRecord;
    const admission = {
      ...this.#identity(RecordKinds.BackgroundWorkAndEvents.WorkAdmission, [write.id, work.id]),
      evidenceIds: [
        ...new Set([
          admissionEvidence,
          writeEvidence,
          ...produced,
          ...this.#verifiedEvidence(admissionContext),
        ]),
      ].sort(),
    } satisfies SirRecord;
    const handler = {
      ...this.#identity(RecordKinds.BackgroundWorkAndEvents.WorkHandler, [
        dispatch.id,
        dispatchTarget.id,
        work.id,
      ]),
      evidenceIds: [
        ...new Set(
          cursor === undefined ? executionEvidence : [dispatchEvidence, ...cursor.consumed],
        ),
      ].sort(),
    } satisfies SirRecord;
    const evidenceIds = [
      ...new Set([
        ...support.evidenceIds,
        ...correlationEvidence,
        ...eligibilityEvidence,
        ...executionEvidence,
        resourceSupport,
        ...admission.evidenceIds,
      ]),
    ].sort();
    const record = {
      ...this.#identity(RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff, [
        admission.id,
        work.id,
        handler.id,
        mediator.id,
        claim.id,
        dispatch.id,
        ...proof.keys,
      ]),
      evidenceIds,
      extensions: {
        [ExtensionFields.BackgroundWorkAndEvents.HandoffAdmission]: [admission.id],
        [ExtensionFields.BackgroundWorkAndEvents.HandoffDefinition]: [work.id],
        [ExtensionFields.BackgroundWorkAndEvents.HandoffHandler]: [handler.id],
        [ExtensionFields.BackgroundWorkAndEvents.HandoffMediator]: [mediator.id],
        [ExtensionFields.BackgroundWorkAndEvents.HandoffClaimSite]: [claim.id],
        [ExtensionFields.BackgroundWorkAndEvents.HandoffDispatchSite]: [dispatch.id],
        [ExtensionFields.BackgroundWorkAndEvents.HandoffCorrelationKey]: [
          ...new Set([...proof.keys, ...proof.discriminator]),
        ].sort(),
        [ExtensionFields.BackgroundWorkAndEvents.HandoffCorrelationEvidence]: correlationEvidence,
        [ExtensionFields.BackgroundWorkAndEvents.HandoffEligibilityEvidence]: eligibilityEvidence,
        [ExtensionFields.BackgroundWorkAndEvents.HandoffBasis]: ['inferred'],
      },
    } satisfies Record_background_work_and_events_StaticWorkHandoff;
    return {
      record,
      support: { basis: 'inferred', evidenceIds },
      relatedRecords: [work, admission, handler, mediator],
      associations: [
        ...admissionSites.map((site) =>
          this.#association(
            AssociationKinds.BackgroundWorkAndEvents.HasAdmissionCallSite,
            admission.id,
            site.id,
          ),
        ),
        this.#association(
          AssociationKinds.BackgroundWorkAndEvents.HasHandlerCallable,
          handler.id,
          dispatchTarget.id,
        ),
      ],
    };
  }

  #bindInvocation(
    source: FindingReference,
    target: FindingReference,
    occurrence: FindingEvidenceAnchor,
    support: SemanticSupport,
  ): Binding {
    const call = this.#resolve({ ...occurrence, kind: 'invocation' });
    const caller = this.#reference(source);
    if (
      call.kind !== RecordKinds.CallSite ||
      !this.#matchesInvocationCaller(source, caller, call)
    ) {
      throw new RejectedFinding('invocation-caller-not-established');
    }
    const [binding, ...other] = this.#contextlessBindings(call);
    if (
      binding === undefined ||
      other.length > 0 ||
      (caller.kind === RecordKinds.Operation &&
        this.#capabilityWitnesses?.confirmsDispatch(call, binding.callableId) !== true) ||
      !this.#matchesInvocationEndpoint(target, this.#reference(target), binding.callableId)
    ) {
      throw new RejectedFinding('invocation-target-not-established');
    }
    const evidence = this.#participationEvidence(call, occurrence);
    return {
      record: binding,
      invocationId: call.id,
      support: {
        basis: support.basis,
        evidenceIds: [...new Set([evidence, ...call.evidenceIds, ...binding.evidenceIds])].sort(),
      },
    };
  }

  #bindRequest(
    source: FindingReference,
    target: FindingReference,
    occurrence: FindingEvidenceAnchor,
    support: SemanticSupport,
  ): Binding {
    const call = this.#resolve({ ...occurrence, kind: 'invocation' });
    const caller = this.#reference(source);
    const receiving = this.#reference(target);
    if (call.kind !== RecordKinds.CallSite || !this.#matchesInvocationCaller(source, caller, call))
      throw new RejectedFinding('request-caller-not-established');
    this.#httpRequests ??= new HttpRequestWitnesses(
      this.#records,
      this.#context.structure.associations,
      this.#context.structure.provenance,
    );
    const applicable = this.#httpRequests
      .at(call.id)
      .filter(
        ({ operation, handlerId }) =>
          receiving.id === operation.id ||
          this.#matchesInvocationEndpoint(target, receiving, handlerId),
      );
    const selected =
      applicable.length <= 1
        ? applicable
        : applicable.filter(({ assessment }) =>
            assessment.evidenceIds.some((id) =>
              support.evidenceIds.some((citation) => {
                const span = this.#citedSpans.get(citation);
                const established = this.#records.get(id);
                return (
                  span !== undefined &&
                  established?.kind === RecordKinds.SourceSpan &&
                  this.#citesOccurrence(span, established)
                );
              }),
            ),
          );
    const [witness] = selected;
    if (witness === undefined || selected.length !== 1)
      throw new RejectedFinding('request-receiver-not-established');
    return {
      record: witness.assessment,
      support: {
        basis: support.basis,
        evidenceIds: [...new Set([...support.evidenceIds, ...witness.evidence])].sort(),
      },
    };
  }

  #matchesInvocationEndpoint(
    reference: FindingReference,
    participant: SirRecord,
    callableId: RecordId<typeof RecordKinds.Callable> | undefined,
  ): boolean {
    if (participant.kind === RecordKinds.Callable) return participant.id === callableId;
    return (
      participant.kind === RecordKinds.Operation &&
      reference.kind === 'finding' &&
      (this.#bindings
        .get(reference.id)
        ?.associations?.some(
          ({ kind, sourceId, targetId }) =>
            kind === AssociationKinds.ImplementedBy &&
            sourceId === participant.id &&
            targetId === callableId,
        ) ??
        false)
    );
  }

  #matchesInvocationCaller(
    reference: FindingReference,
    participant: SirRecord,
    call: Record_CallSite,
  ): boolean {
    if (participant.id === call.id || participant.id === call.callerId) return true;
    if (participant.kind !== RecordKinds.Operation || reference.kind !== 'finding') return false;
    if (this.#capabilityWitnesses?.executable(call) !== true) return false;
    const binding = this.#bindings.get(reference.id);
    return (
      binding?.capabilityEntries?.has(call.id) === true ||
      (call.callerId !== undefined &&
        (binding?.capabilityEntries?.has(call.callerId) === true ||
          binding?.implementationEvidence?.has(call.callerId) === true))
    );
  }

  #consumerEvidence(
    consumer: SirRecord,
    claim: FindingEvidenceAnchor,
    dispatch: FindingEvidenceAnchor,
  ): void {
    try {
      this.#participationEvidence(consumer, claim);
    } catch (error) {
      if (!(error instanceof RejectedFinding)) throw error;
      this.#participationEvidence(consumer, dispatch);
    }
  }

  #callableTarget(site: Record_CallSite): Record_Callable {
    const target = this.#uniqueCallableTarget(site);
    if (target === undefined)
      throw new RejectedFinding('work-handoff-dispatch-target-not-established');
    return target;
  }

  #cursorEvidence(
    dispatch: Record_CallSite,
    handler: Record_Callable,
    writer: SirRecord,
    proof: WorkHandoffProof,
  ): CursorEvidence | undefined {
    const shared = proof.callbackDispatch;
    if (shared !== undefined) {
      const callback = this.#callbackBinding(shared);
      if (dispatch.callerId !== callback.callable.id)
        throw new RejectedFinding('work-handoff-callback-dispatch-not-established');
      return {
        admission: dispatch,
        produced: this.#participationEvidence(handler, shared.produced),
        consumed: shared.consumed.map((anchor) => this.#participationEvidence(handler, anchor)),
        bindings: callback.evidence,
      };
    }
    const scheduled = proof.scheduledContinuation;
    if (scheduled === undefined) return undefined;
    const producer = this.#callbackBinding(scheduled.producer);
    const receiver = this.#callbackBinding(scheduled.receiver);
    const resumes = producer.entry.id === receiver.entry.id;
    const receiverMatches = resumes
      ? dispatch.id === receiver.entry.id && producer.callable.id === receiver.callable.id
      : dispatch.callerId === receiver.callable.id || receiver.entry.callerId === handler.id;
    if (
      writer.kind !== RecordKinds.Callable ||
      producer.apply.id !== receiver.apply.id ||
      this.#uniqueCallableTarget(producer.entry)?.id !== writer.id ||
      this.#uniqueCallableTarget(receiver.entry)?.id !== writer.id ||
      !receiverMatches
    )
      throw new RejectedFinding('work-handoff-scheduled-continuation-not-established');
    this.#participationEvidence(producer.entry, scheduled.produced);
    const outcomeOwner = resumes ? receiver.callable : handler;
    return {
      admission: producer.entry,
      produced: this.#participationEvidence(producer.callable, scheduled.produced),
      consumed: scheduled.consumed.map((anchor) =>
        this.#participationEvidence(outcomeOwner, anchor),
      ),
      bindings: [...producer.evidence, ...receiver.evidence],
    };
  }

  #callbackBinding(callback: HandoffCallback) {
    const { invocation, ingress, target } = callback;
    const apply = this.#resolve({ ...invocation, kind: 'invocation' });
    const entry = this.#resolve({ ...ingress, kind: 'invocation' });
    const callable = this.#resolve({ ...target, kind: 'callable' });
    if (
      apply.kind !== RecordKinds.CallSite ||
      entry.kind !== RecordKinds.CallSite ||
      callable.kind !== RecordKinds.Callable ||
      !apply.applicableBindingIds.some((id) => {
        const binding = this.#records.get(id);
        if (
          binding?.kind !== RecordKinds.TargetBinding ||
          binding.referenceId !== apply.targetReferenceId ||
          binding.callableId !== callable.id ||
          binding.bindingLevel !== 'implementation' ||
          binding.contextId === undefined
        )
          return false;
        const context = this.#context.structure.contexts.find(({ id }) => id === binding.contextId);
        return (
          context?.kind === 'application-resolution' &&
          entry.evidenceIds.some(
            (evidence) =>
              binding.evidenceIds.includes(evidence) && context.evidenceIds.includes(evidence),
          )
        );
      })
    )
      throw new RejectedFinding('work-handoff-callback-dispatch-not-established');
    return { apply, entry, callable, evidence: [invocation, ingress, target] };
  }

  #contextlessBindings(site: Record_CallSite): readonly Record_TargetBinding[] {
    const candidates = site.applicableBindingIds
      .map((id) => this.#records.get(id))
      .filter(
        (record): record is Record_TargetBinding =>
          record?.kind === RecordKinds.TargetBinding &&
          record.referenceId === site.targetReferenceId &&
          record.contextId === undefined,
      );
    const implementations = candidates.filter(
      ({ bindingLevel }) => bindingLevel === 'implementation',
    );
    return implementations.length === 0 ? candidates : implementations;
  }

  #uniqueCallableTarget(site: Record_CallSite): Record_Callable | undefined {
    const targets = new Set(this.#contextlessBindings(site).map(({ callableId }) => callableId));
    const target = targets.size === 1 ? this.#records.get([...targets][0] ?? '') : undefined;
    return target?.kind === RecordKinds.Callable ? target : undefined;
  }

  #citesOccurrence(first: EvidenceSpan, second: EvidenceSpan): boolean {
    return (
      first.path === second.path &&
      first.startByte < second.endByteExclusive &&
      second.startByte < first.endByteExclusive
    );
  }

  #stepOccurrence(
    participant: SirRecord,
    step: WorkflowFinding['steps'][number],
  ): RecordId<typeof RecordKinds.SourceSpan> {
    const { occurrence } = step;
    const anchor = step.participant.kind === 'source' ? step.participant.anchor : undefined;
    if (
      participant.kind === RecordKinds.Callable &&
      anchor?.kind === 'callable' &&
      anchor.qualifiedSymbol !== undefined &&
      anchor.path === occurrence.path &&
      anchor.range.kind === 'lines' &&
      occurrence.range.kind === 'lines' &&
      anchor.range.startLine === occurrence.range.startLine &&
      anchor.range.endLine === occurrence.range.endLine
    ) {
      const declaration = this.#resolveSource(anchor);
      if (declaration.kind === 'resolved' && declaration.record.id === participant.id) {
        const startLine = Math.max(occurrence.range.startLine, declaration.span.startLine);
        const endLine = Math.min(occurrence.range.endLine, declaration.span.endLine);
        if (
          startLine <= endLine &&
          (startLine !== occurrence.range.startLine || endLine !== occurrence.range.endLine)
        ) {
          // A declaration citation may include leading comments or adjacent lines. The
          // occurrence uses only its intersection with the verified declaration.
          this.#verifiedSpan(occurrence);
          return this.#addEvidence(
            this.#verifiedSpan({
              path: occurrence.path,
              range: { kind: 'lines', startLine, endLine },
            }),
          );
        }
      }
    }
    return this.#participationEvidence(participant, occurrence);
  }

  #participationEvidence(
    participant: SirRecord,
    anchor: FindingEvidenceAnchor,
  ): RecordId<typeof RecordKinds.SourceSpan> {
    const span = this.#verifiedSpan(anchor);
    const context: RecordId<typeof RecordKinds.SourceSpan>[] = [...participant.evidenceIds];
    const members = participant.kind === RecordKinds.BehaviorGroup ? participant.memberIds : [];
    for (const member of members) context.push(...(this.#records.get(member)?.evidenceIds ?? []));
    if (participant.kind === RecordKinds.Operation) {
      for (const binding of this.#bindings.values()) {
        if (binding.record.id !== participant.id) continue;
        for (const association of binding.associations ?? []) {
          if (association.kind === AssociationKinds.ImplementedBy)
            context.push(...(this.#records.get(association.targetId)?.evidenceIds ?? []));
        }
      }
    }
    if (!context.some((id) => this.#cites(span, id))) {
      const call = this.#resolveSource({ ...anchor, kind: 'invocation' });
      if (
        participant.kind !== RecordKinds.Callable ||
        call.kind !== 'resolved' ||
        call.record.kind !== RecordKinds.CallSite ||
        !call.record.applicableBindingIds.some((id) => {
          const binding = this.#records.get(id);
          return (
            binding?.kind === RecordKinds.TargetBinding && binding.callableId === participant.id
          );
        })
      )
        throw new RejectedFinding('workflow-occurrence-not-linked-to-participant');
    }
    return this.#addEvidence(span);
  }

  #transition(
    steps: ReadonlyMap<string, Record_WorkflowStep>,
    finding: WorkflowFinding['transitions'][number],
    witnesses: WorkflowWitnesses,
    records: Map<string, SirRecord>,
  ): readonly Record_WorkflowTransition[] {
    const from = steps.get(finding.from);
    const to = steps.get(finding.to);
    if (from === undefined || to === undefined)
      throw new RejectedFinding('unknown-transition-step');
    const { progression } = finding;
    let witness: SirRecord;
    let invocationId: RecordId<typeof RecordKinds.CallSite> | undefined;
    let conditions: readonly RecordId<typeof RecordKinds.SourceSpan>[] = [];
    let requestEvidence: readonly RecordId<typeof RecordKinds.SourceSpan>[] = [];
    if (progression.kind === 'invocation') {
      const call = this.#resolve(progression.witness);
      if (call.kind !== RecordKinds.CallSite)
        throw new RejectedFinding('workflow-invocation-binding-not-established');
      const binding = witnesses.invocation(from, to, call);
      if (binding === undefined) {
        const delegated =
          this.#delegatedInvocation(from, to, call, finding, witnesses, records) ??
          this.#invocationInDelegate(from, to, call, finding, witnesses, records);
        if (delegated !== undefined) return delegated;
        throw new RejectedFinding('workflow-invocation-binding-not-established');
      }
      witness = binding;
      invocationId = call.id;
      conditions = this.#enclosingGuards(call);
    } else if (progression.kind === 'local') {
      const flow = this.#resolve(progression.witness);
      if (flow.kind !== RecordKinds.ControlFlowTransition || !witnesses.local(from, to, flow))
        throw new RejectedFinding('workflow-control-witness-not-established');
      witness = flow;
      conditions =
        flow.guardId === undefined ? [] : (this.#records.get(flow.guardId)?.evidenceIds ?? []);
    } else if (progression.kind === 'request') {
      const request = witnesses.request(from, to, this.#reference(progression.witness).id);
      if (request === undefined)
        throw new RejectedFinding('workflow-request-witness-not-established');
      witness = request.assessment;
      conditions = request.conditions;
      requestEvidence = request.evidence;
    } else {
      witness = this.#reference(progression.witness);
      if (
        witness.kind !== RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff ||
        !witnesses.handoff(from, to, witness)
      )
        throw new RejectedFinding('workflow-qualified-witness-not-established');
      conditions =
        witness.extensions?.[ExtensionFields.BackgroundWorkAndEvents.HandoffEligibilityEvidence] ??
        [];
    }
    this.#verifyTransitionConditions(finding, conditions);
    const transition = this.#recordTransition(
      {
        from,
        to,
        kind: progression.kind,
        witness,
        conditions,
        ...(invocationId === undefined ? {} : { invocationId }),
      },
      finding.basis,
      [...this.#verifiedEvidence(finding.evidence), ...requestEvidence],
    );
    if (transition.progressionKind === 'handoff') witnesses.establishHandoff(transition);
    return [transition];
  }

  #delegatedInvocation(
    from: Record_WorkflowStep,
    to: Record_WorkflowStep,
    call: Record_CallSite,
    finding: WorkflowFinding['transitions'][number],
    witnesses: WorkflowWitnesses,
    records: Map<string, SirRecord>,
  ): readonly Record_WorkflowTransition[] | undefined {
    const delegate = this.#uniqueCallableTarget(call);
    if (delegate === undefined) return undefined;
    const middle = this.#delegatedStep(from.workflowId, { site: call, target: delegate }, records);
    if (middle === undefined) return undefined;
    if (middle.id === from.id || middle.id === to.id) return undefined;
    const first = witnesses.invocation(from, middle, call);
    if (first === undefined) return undefined;
    const onward = this.#callsOf(delegate.id).flatMap((site) => {
      const binding = witnesses.invocation(middle, to, site);
      return binding === undefined ||
        (binding.contextId === undefined &&
          this.#uniqueCallableTarget(site)?.id !== binding.callableId)
        ? []
        : [{ site, binding }];
    });
    const [second] = onward;
    if (onward.length !== 1 || second === undefined) return undefined;
    const firstConditions = this.#enclosingGuards(call);
    const secondConditions = this.#enclosingGuards(second.site);
    this.#verifyTransitionConditions(finding, [...firstConditions, ...secondConditions]);
    const evidence = this.#verifiedEvidence(finding.evidence);
    this.#addDelegatedStep(middle, records);
    const firstTransition = this.#recordTransition(
      {
        from,
        to: middle,
        kind: 'invocation',
        witness: first,
        invocationId: call.id,
        conditions: firstConditions,
      },
      finding.basis,
      [...evidence, ...call.evidenceIds],
    );
    const secondTransition = this.#recordTransition(
      {
        from: middle,
        to,
        kind: 'invocation',
        witness: second.binding,
        invocationId: second.site.id,
        conditions: secondConditions,
      },
      'source-supported',
      second.site.evidenceIds,
    );
    return [firstTransition, secondTransition];
  }

  #invocationInDelegate(
    from: Record_WorkflowStep,
    to: Record_WorkflowStep,
    call: Record_CallSite,
    finding: WorkflowFinding['transitions'][number],
    witnesses: WorkflowWitnesses,
    records: Map<string, SirRecord>,
  ): readonly Record_WorkflowTransition[] | undefined {
    const root = records.get(from.participantId);
    const caller = call.callerId === undefined ? undefined : records.get(call.callerId);
    if (
      root?.kind !== RecordKinds.Callable ||
      caller?.kind !== RecordKinds.Callable ||
      root.id === caller.id
    )
      return undefined;
    const path = this.#sameReceiverPath(root.id, caller.id);
    if (path === undefined) return undefined;
    const steps: Record_WorkflowStep[] = [];
    const legs: { readonly progression: WorkflowProgression; readonly call: Record_CallSite }[] =
      [];
    let start = from;
    for (const edge of path) {
      const step = this.#delegatedStep(from.workflowId, edge, records);
      if (step === undefined || step.id === to.id) return undefined;
      const witness = witnesses.invocation(start, step, edge.site);
      if (witness === undefined) return undefined;
      legs.push({
        call: edge.site,
        progression: {
          from: start,
          to: step,
          kind: 'invocation',
          witness,
          invocationId: edge.site.id,
          conditions: this.#enclosingGuards(edge.site),
        },
      });
      steps.push(step);
      start = step;
    }
    const witness = witnesses.invocation(start, to, call);
    if (witness === undefined) return undefined;
    const conditions = this.#enclosingGuards(call);
    this.#verifyTransitionConditions(finding, [
      ...legs.flatMap(({ progression }) => progression.conditions),
      ...conditions,
    ]);
    const evidence = this.#verifiedEvidence(finding.evidence);
    for (const step of steps) this.#addDelegatedStep(step, records);
    const transitions = legs.map(({ progression, call }) =>
      this.#recordTransition(progression, 'source-supported', call.evidenceIds),
    );
    const last = this.#recordTransition(
      { from: start, to, kind: 'invocation', witness, invocationId: call.id, conditions },
      finding.basis,
      [...evidence, ...call.evidenceIds],
    );
    return [...transitions, last];
  }

  #sameReceiverPath(
    first: RecordId<typeof RecordKinds.Callable>,
    last: RecordId<typeof RecordKinds.Callable>,
  ): readonly DelegatedCall[] | undefined {
    const owner = this.#existingOwners.get(first);
    if (owner === undefined || this.#existingOwners.get(last) !== owner) return undefined;
    const reachable = new Set([first]);
    const calls = new Map<RecordId<typeof RecordKinds.Callable>, DelegatedCall[]>();
    const callers = new Map<
      RecordId<typeof RecordKinds.Callable>,
      RecordId<typeof RecordKinds.Callable>[]
    >();
    for (const caller of reachable) {
      if (caller === last) continue;
      for (const site of this.#callsOf(caller)) {
        const target = this.#uniqueCallableTarget(site);
        const reference = this.#records.get(site.targetReferenceId);
        if (
          target?.callableKind !== 'method' ||
          target.callableName === undefined ||
          this.#existingOwners.get(target.id) !== owner ||
          reference?.kind !== RecordKinds.WrittenCallTargetReference ||
          reference.writtenReferenceText !== `this.${target.callableName}`
        )
          continue;
        const following = calls.get(caller) ?? [];
        following.push({ site, target });
        calls.set(caller, following);
        const preceding = callers.get(target.id) ?? [];
        preceding.push(caller);
        callers.set(target.id, preceding);
        reachable.add(target.id);
      }
    }
    const leadsToTarget = new Set([last]);
    for (const target of leadsToTarget)
      for (const caller of callers.get(target) ?? []) leadsToTarget.add(caller);
    const path: DelegatedCall[] = [];
    const seen = new Set<RecordId<typeof RecordKinds.Callable>>();
    let current = first;
    while (current !== last && !seen.has(current)) {
      seen.add(current);
      const possible = (calls.get(current) ?? []).filter(({ target }) =>
        leadsToTarget.has(target.id),
      );
      const [edge] = possible;
      if (possible.length !== 1 || edge === undefined) return undefined;
      path.push(edge);
      current = edge.target.id;
    }
    return current === last ? path : undefined;
  }

  #delegatedStep(
    workflowId: RecordId<typeof RecordKinds.WorkflowDefinition>,
    { site, target }: DelegatedCall,
    records: ReadonlyMap<string, SirRecord>,
  ): Record_WorkflowStep | undefined {
    const [occurrence] = site.evidenceIds;
    if (occurrence === undefined) return undefined;
    const identity = this.#identity(RecordKinds.WorkflowStep, [workflowId, target.id, occurrence]);
    const existing = records.get(identity.id);
    return existing?.kind === RecordKinds.WorkflowStep
      ? existing
      : {
          ...identity,
          workflowId,
          participantId: target.id,
          occurrenceSpanId: occurrence,
          evidenceIds: [occurrence],
        };
  }

  #addDelegatedStep(step: Record_WorkflowStep, records: Map<string, SirRecord>): void {
    if (records.has(step.id)) return;
    records.set(step.id, step);
    this.#writer.record(step, { basis: 'source-supported', evidenceIds: step.evidenceIds });
  }

  #verifyTransitionConditions(
    finding: WorkflowFinding['transitions'][number],
    conditions: readonly RecordId<typeof RecordKinds.SourceSpan>[],
  ): void {
    const statedConditions = (finding.conditions ?? []).map((anchor) => this.#verifiedSpan(anchor));
    if (
      statedConditions.some(
        (span) =>
          !conditions.some((id) => {
            if (this.#cites(span, id)) return true;
            if (finding.progression.kind !== 'handoff' || span.startColumn !== undefined)
              return false;
            const exact = this.#citedSpans.get(id);
            // A line citation can include the surrounding selection or dispatch block.
            // Only the independently recognized predicate contributes to the transition.
            return (
              exact !== undefined &&
              span.path === exact.path &&
              span.startByte <= exact.startByte &&
              exact.endByteExclusive <= span.endByteExclusive
            );
          }),
      )
    )
      throw new RejectedFinding('workflow-condition-not-established');
  }

  #recordTransition(
    { from, to, kind, witness, invocationId, conditions }: WorkflowProgression,
    claimBasis: SemanticSupport['basis'],
    evidence: readonly RecordId<typeof RecordKinds.SourceSpan>[],
  ): Record_WorkflowTransition {
    const conditionEvidenceIds = [...new Set(conditions)].sort();
    const evidenceIds = [
      ...new Set([...evidence, ...witness.evidenceIds, ...conditionEvidenceIds]),
    ].sort();
    const basis = kind === 'handoff' ? 'inferred' : 'source-supported';
    const contextId = witness.kind === RecordKinds.TargetBinding ? witness.contextId : undefined;
    const record = {
      ...this.#identity(RecordKinds.WorkflowTransition, [
        from.workflowId,
        from.id,
        to.id,
        kind,
        witness.id,
        invocationId ?? '',
        CanonicalIdentity.tuple(conditionEvidenceIds),
      ]),
      workflowId: from.workflowId,
      fromStepId: from.id,
      toStepId: to.id,
      progressionKind: kind,
      witnessId: witness.id,
      ...(invocationId === undefined ? {} : { invocationId }),
      ...(contextId === undefined ? {} : { contextId }),
      conditionEvidenceIds,
      basis,
      evidenceIds,
    } satisfies Record_WorkflowTransition;
    this.#writer.record(record, {
      basis: claimBasis,
      evidenceIds,
      ...(contextId === undefined ? {} : { contextId }),
    });
    return record;
  }

  #enclosingGuards(site: SirRecord): readonly RecordId<typeof RecordKinds.SourceSpan>[] {
    const guards: RecordId<typeof RecordKinds.SourceSpan>[] = [];
    let current: SirRecord | undefined = site;
    while (current !== undefined && 'placement' in current && current.placement?.kind === 'child') {
      const parent = this.#records.get(current.placement.parentId);
      if (
        current.kind === RecordKinds.BranchRegion &&
        parent?.kind === RecordKinds.Decision &&
        parent.guardId !== undefined
      )
        guards.push(...(this.#records.get(parent.guardId)?.evidenceIds ?? []));
      current = parent;
    }
    return guards;
  }

  #cites(span: EvidenceSpan, id: RecordId<typeof RecordKinds.SourceSpan>): boolean {
    const record = this.#records.get(id);
    const canonical = record?.kind === RecordKinds.SourceSpan ? record : this.#citedSpans.get(id);
    if (canonical === undefined || canonical.path !== span.path) return false;
    return (
      (canonical.startByte <= span.startByte &&
        canonical.endByteExclusive >= span.endByteExclusive) ||
      (span.startColumn === undefined &&
        canonical.startLine <= span.startLine &&
        canonical.endLine >= span.endLine)
    );
  }

  #rejectConflictingWorkflows(): void {
    const boundaries = new Map<RecordId, { key: string; findings: string[] }>();
    for (const [id, binding] of this.#bindings) {
      if (binding.record.kind !== RecordKinds.WorkflowDefinition) continue;
      const { record } = binding;
      const signature = CanonicalIdentity.tuple([
        record.semanticDescription,
        ...record.entryStepIds,
      ]);
      const group = boundaries.get(record.id) ?? { key: signature, findings: [] };
      group.findings.push(id);
      if (group.key !== signature || group.findings.some((alias) => this.#withheld.has(alias)))
        for (const alias of group.findings)
          this.#withheld.set(alias, 'conflicting-workflow-boundary');
      boundaries.set(record.id, group);
    }
  }

  #rejectConflictingOwnership(): void {
    const owners = new Map<string, Map<string, string[]>>();
    for (const [finding, binding] of this.#bindings) {
      for (const member of binding.ownership ?? []) {
        const claims = owners.get(member) ?? new Map<string, string[]>();
        const ids = claims.get(binding.record.id) ?? [];
        ids.push(finding);
        claims.set(binding.record.id, ids);
        owners.set(member, claims);
      }
    }
    for (const claims of owners.values()) {
      if (claims.size > 1)
        for (const id of [...claims.values()].flat())
          this.#withheld.set(id, 'conflicting-structural-ownership');
    }
  }

  #rejectWithheldDependencies(): void {
    const dependents = new Map<string, string[]>();
    for (const finding of this.#batch.findings()) {
      for (const dependency of this.#batch.dependsOn(finding)) {
        const affected = dependents.get(dependency) ?? [];
        affected.push(finding.id);
        dependents.set(dependency, affected);
      }
    }
    const visits = [...this.#withheld.keys()];
    for (const id of visits) {
      for (const dependent of dependents.get(id) ?? []) {
        if (this.#withheld.has(dependent)) continue;
        this.#withheld.set(dependent, 'dependent-finding-withheld');
        visits.push(dependent);
      }
    }
  }

  #reference(reference: FindingReference): SirRecord {
    if (reference.kind === 'source') return this.#resolve(reference.anchor);
    const established = this.#bindings.get(reference.id);
    if (established === undefined || this.#withheld.has(reference.id))
      throw new RejectedFinding('local-reference-not-established');
    return established.record;
  }

  #resolve(anchor: FindingSourceAnchor): SirRecord {
    const resolution = this.#resolveSource(anchor);
    if (resolution.kind !== 'resolved')
      throw new RejectedFinding(`source-anchor-${resolution.kind}`);
    return resolution.record;
  }

  #resolveSource(anchor: FindingSourceAnchor): SourceAnchorResolution {
    const resolution = this.#anchors.resolve(anchor);
    if (resolution.kind === 'resolved') this.#activeEvidence?.verified.add(resolution.span.id);
    return resolution;
  }

  #verifiedEvidence(
    evidence: readonly FindingEvidenceAnchor[],
  ): readonly RecordId<typeof RecordKinds.SourceSpan>[] {
    const verified = evidence.map((anchor) => this.#verifiedSpan(anchor));
    return [...new Set(verified.map((span) => this.#addEvidence(span)))].sort();
  }

  #addEvidence(
    span: EvidenceSpan,
    verified = this.#activeEvidence?.verified,
  ): RecordId<typeof RecordKinds.SourceSpan> {
    const id = this.#writer.evidence(span);
    this.#citedSpans.set(id, span);
    verified?.add(id);
    return id;
  }

  #verifiedSpan(anchor: FindingEvidenceAnchor): EvidenceSpan {
    const resolution = this.#anchors.verifyEvidence(anchor);
    if (resolution.kind !== 'verified')
      throw new RejectedFinding(`evidence-anchor-${resolution.kind}`);
    return resolution.span;
  }

  #identity<Kind extends RecordKind>(
    kind: Kind,
    parts: readonly (string | number)[],
  ): {
    readonly id: RecordId<Kind>;
    readonly identity: IdentityKey;
    readonly kind: Kind;
  } {
    const identity = {
      policy: 'logical-boundary' as const,
      key: CanonicalIdentity.tuple([kind, ...parts]),
    };
    return { kind, id: CanonicalIdentity.recordId<Kind>(this.#context.origin, identity), identity };
  }

  #normalizedIds(records: readonly SirRecord[]): readonly RecordId[] {
    return [...new Set(records.map(({ id }) => id))].sort();
  }

  #association<Kind extends Association['kind'], Source extends RecordId, Target extends RecordId>(
    kind: Kind,
    sourceId: Source,
    targetId: Target,
  ): {
    readonly id: Association['id'];
    readonly kind: Kind;
    readonly sourceId: Source;
    readonly targetId: Target;
  } {
    return {
      id: CanonicalIdentity.associationId(kind, sourceId, targetId),
      kind,
      sourceId,
      targetId,
    };
  }

  #structuralMember(record: SirRecord): record is StructuralMember {
    return (
      record.kind === RecordKinds.SourceModule ||
      record.kind === RecordKinds.Callable ||
      record.kind === RecordKinds.ClassDeclaration ||
      record.kind === RecordKinds.TypeDeclaration ||
      record.kind === RecordKinds.InterfaceDeclaration
    );
  }

  #isExposingElement(record: SirRecord): record is Extract<
    SirRecord,
    {
      kind:
        | StructuralMember['kind']
        | typeof RecordKinds.System
        | typeof RecordKinds.Application
        | typeof RecordKinds.Component
        | typeof RecordKinds.Resource
        | typeof RecordKinds.DataResource;
    }
  > {
    return (
      this.#structuralMember(record) ||
      record.kind === RecordKinds.System ||
      record.kind === RecordKinds.Application ||
      record.kind === RecordKinds.Component ||
      record.kind === RecordKinds.Resource ||
      record.kind === RecordKinds.DataResource
    );
  }

  #isRegion(
    record: SirRecord,
  ): record is Extract<
    SirRecord,
    { kind: Record_BehaviorGroup['regionId'] extends RecordId<infer Kind> ? Kind : never }
  > {
    return (
      record.kind === RecordKinds.Sequence ||
      record.kind === RecordKinds.Loop ||
      record.kind === RecordKinds.CollectionIteration ||
      record.kind === RecordKinds.Decision ||
      record.kind === RecordKinds.MultiWaySelection ||
      record.kind === RecordKinds.BranchRegion ||
      record.kind === RecordKinds.ExceptionBoundary ||
      record.kind === RecordKinds.CatchClause ||
      record.kind === RecordKinds.FinallyClause
    );
  }

  #isBehaviorMember(record: SirRecord): record is BehaviorMember {
    return (
      this.#isRegion(record) ||
      record.kind === RecordKinds.CallSite ||
      record.kind === RecordKinds.Assignment ||
      record.kind === RecordKinds.Evaluation ||
      record.kind === RecordKinds.Return ||
      record.kind === RecordKinds.Throw ||
      record.kind === RecordKinds.Break ||
      record.kind === RecordKinds.Continue ||
      record.kind === RecordKinds.Await
    );
  }

  static #registeredRole(value: string): value is Record_SemanticRoleClaim['roleIri'] {
    return BindingAttempt.#semanticRoles.has(value);
  }
}
