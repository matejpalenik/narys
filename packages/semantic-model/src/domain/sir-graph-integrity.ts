import type { RecordId, SirRecord, Snapshot } from '@narys/semantic-model';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';
import { CanonicalIdentity } from './canonical-identity';
import mapping from './generated/admission-mapping.json';
import { SirIntegrityError } from './sir-integrity-error';
import { SirControlFlow } from './sir-control-flow';
import { type AssertionGroup, type AssertionPlan, SirRdfStatements } from './sir-rdf-statements';
import { WorkflowWitnesses } from './workflow-witnesses';

/** A structural producer checks its fact sequence against this same complete reference pass. */
interface StructuralCheck {
  get(record: SirRecord): AssertionPlan | undefined;
  inspect(group: AssertionGroup): void;
}

type GraphLink = readonly [from: RecordId, to: RecordId];

/** Enforces registered reference types, containment and coverage across the candidate graph. */
export class SirGraphIntegrity {
  readonly #classifications: Map<string, ReadonlySet<string>> = new Map<
    string,
    ReadonlySet<string>
  >();
  readonly #registry: ReadonlyMap<string, (typeof mapping.classes)[keyof typeof mapping.classes]> =
    new Map(Object.entries(mapping.classes));
  readonly #dependencies: Map<string, string[]> = new Map(Object.entries(mapping.dependencies));
  readonly #records: ReadonlyMap<RecordId, SirRecord>;

  public constructor(records: ReadonlyMap<RecordId, SirRecord>) {
    this.#records = records;
  }

  /** Checks effective ontology types and graph-wide conditions not expressible in JSON Schema. */
  public verify(snapshot: Snapshot, structural?: StructuralCheck): void {
    const active: ReadonlySet<string> = new Set(snapshot.ontology.modules);
    if (
      !active.has('software') ||
      active.size !== snapshot.ontology.modules.length ||
      [...active].some(
        (module) =>
          module !== 'software' &&
          !this.#dependencies.get(module)?.every((dependency) => active.has(dependency)),
      )
    ) {
      throw new SirIntegrityError(
        snapshot.snapshotId,
        'Ontology selection is not dependency-closed',
      );
    }
    this.#verifyTopology(snapshot);
    this.#verifyCoverage(snapshot);
    for (const record of this.#records.values())
      this.#classify(record, active, snapshot.analysisMode);
    this.#verifyReferences(snapshot, active, structural);
    this.#verifyWorkflows(snapshot);
  }

  #verifyWorkflows(snapshot: Snapshot): void {
    const witnesses = new WorkflowWitnesses(
      this.#records,
      snapshot.associations,
      snapshot.provenance,
      undefined,
      snapshot.contexts,
    );
    const structural = this.#registry.get('StructuralElement')?.iri ?? '';
    for (const record of this.#records.values()) {
      if (record.kind === RecordKinds.WorkflowDefinition) {
        const scope = this.#records.get(record.scopeId);
        if (
          scope === undefined ||
          (scope.kind !== RecordKinds.SourceRevision &&
            !this.#classifications.get(scope.id)?.has(structural)) ||
          record.evidenceIds.length === 0 ||
          record.entryStepIds.some((id) => {
            const step = this.#records.get(id);
            return step?.kind !== RecordKinds.WorkflowStep || step.workflowId !== record.id;
          })
        )
          throw new SirIntegrityError(record.id, 'Invalid workflow scope or entry');
      }
      if (record.kind === RecordKinds.WorkflowStep) {
        const participant = this.#records.get(record.participantId);
        if (
          participant === undefined ||
          !WorkflowWitnesses.participant(participant) ||
          !record.evidenceIds.includes(record.occurrenceSpanId) ||
          (record.outcomeSpanId !== undefined && !record.evidenceIds.includes(record.outcomeSpanId))
        )
          throw new SirIntegrityError(record.id, 'Invalid workflow participation');
      }
      if (
        record.kind === RecordKinds.WorkflowTransition &&
        (record.evidenceIds.length === 0 ||
          record.conditionEvidenceIds.some((id) => !record.evidenceIds.includes(id)) ||
          !witnesses.accepts(record))
      )
        throw new SirIntegrityError(record.id, 'Invalid workflow transition witness');
    }
  }

  #classify(record: SirRecord, active: ReadonlySet<string>, mode: Snapshot['analysisMode']): void {
    const registered = this.#registry.get(record.kind);
    if (
      registered === undefined ||
      !active.has(registered.module) ||
      (mode === 'repository-static' &&
        registered.sourceMode === 'source-described-scenario-or-external-observation-only')
    ) {
      throw new SirIntegrityError(
        record.id,
        'Record classification is not available in this snapshot',
      );
    }
    if (record.kind === RecordKinds.EffectClaim) {
      throw new SirIntegrityError(
        record.id,
        'Generic effects have no approved ontology vocabulary',
      );
    }
    const classification = new Set<string>(registered.ancestors);
    const facets = 'facets' in record ? (record.facets ?? []) : [];
    const seen = new Set<string>();
    const permitted: readonly string[] = registered.permittedFacets;
    for (const facet of facets) {
      const rule = this.#registry.get(facet.kind);
      if (
        rule === undefined ||
        !active.has(rule.module) ||
        !permitted.includes(facet.kind) ||
        seen.has(facet.kind) ||
        registered.ancestors.some((ancestor) => ancestor === rule.iri)
      ) {
        throw new SirIntegrityError(
          record.id,
          'Incompatible, inactive or duplicate specialist facet',
        );
      }
      seen.add(facet.kind);
      for (const ancestor of rule.ancestors) classification.add(ancestor);
      this.#verifyEvidenceIds(record.id, facet.evidenceIds);
    }
    this.#classifications.set(record.id, classification);
  }

  #verifyReferences(
    snapshot: Snapshot,
    active: ReadonlySet<string>,
    structural?: StructuralCheck,
  ): void {
    const fields = new Map(mapping.fields.map((field) => [field.predicate, field]));
    const extensions = new Map(mapping.extensions.map((field) => [field.predicate, field]));
    const associations = new Map(
      mapping.associations.map((association) => [association.kind, association]),
    );
    const contexts = new Set(snapshot.contexts.map((context) => context.id));
    for (const context of snapshot.contexts) {
      if (
        (context.kind === 'compiler-configuration' && context.configurationSha256 === undefined) ||
        (context.kind === 'scenario' && snapshot.analysisMode === 'repository-static')
      ) {
        throw new SirIntegrityError(
          context.id,
          'Analysis context is incomplete or conflicts with the snapshot mode',
        );
      }
      this.#verifyEvidenceIds(context.id, context.evidenceIds);
    }
    for (const record of this.#records.values()) {
      if (record.contextId !== undefined && !contexts.has(record.contextId)) {
        throw new SirIntegrityError(
          record.id,
          'Source record references an unknown analysis context',
        );
      }
      this.#verifyEvidenceIds(record.id, record.evidenceIds);
    }
    for (const group of SirRdfStatements.bySubject(snapshot, structural)) {
      structural?.inspect(group);
      for (const assertion of group.statements) {
        const { subject, object, predicate } = assertion;
        const field = fields.get(predicate);
        if (field !== undefined && object.kind === 'iri' && !field.vocabulary) {
          this.#verifyEndpoint(subject, field.inverse ? subject : object.value, field.targets);
        }
        const extension = extensions.get(predicate);
        if (extension === undefined) continue;
        if (!active.has(extension.module))
          throw new SirIntegrityError(subject, 'Inactive specialist predicate');
        this.#verifyEndpoint(subject, subject, extension.sources);
        if (object.kind === 'iri') this.#verifyEndpoint(subject, object.value, extension.targets);
      }
    }
    for (const association of snapshot.associations) {
      const rule = associations.get(association.kind);
      if (rule === undefined || !active.has(rule.module)) {
        throw new SirIntegrityError(
          association.id,
          'Association kind is not available in this snapshot',
        );
      }
      this.#verifyEndpoint(association.id, association.sourceId, rule.sourceIris);
      this.#verifyEndpoint(association.id, association.targetId, rule.targetIris);
    }
  }

  #verifyEndpoint(subject: string, endpoint: string, allowed: readonly string[]): void {
    const effective = this.#classifications.get(endpoint);
    if (
      effective === undefined ||
      (allowed.length > 0 && !allowed.some((iri) => effective.has(iri)))
    ) {
      throw new SirIntegrityError(subject, 'Missing or incorrectly classified reference endpoint');
    }
  }

  #verifyTopology(snapshot: Snapshot): void {
    const structural: GraphLink[] = [];
    const behavioural: GraphLink[] = [];
    const paths: GraphLink[] = [];
    const modules: GraphLink[] = [];
    for (const relation of snapshot.associations) {
      if (relation.kind === AssociationKinds.StructuralPart)
        structural.push([relation.sourceId, relation.targetId]);
    }
    for (const record of this.#records.values()) {
      if ('placement' in record && record.placement?.kind === 'child') {
        behavioural.push([record.id, record.placement.parentId]);
      }
      if (record.kind === RecordKinds.BehaviorPath && record.nextPathId !== undefined)
        paths.push([record.id, record.nextPathId]);
      if (
        record.kind === RecordKinds.ModuleReferenceResolution &&
        record.nextResolutionId !== undefined
      )
        modules.push([record.id, record.nextResolutionId]);
    }
    this.#verifyAcyclic(structural, 'Structural containment');
    this.#verifyAcyclic(behavioural, 'Behavioural containment');
    for (const record of this.#records.values()) {
      if (
        record.kind === RecordKinds.BehaviorGroup &&
        !record.memberIds.every((id) => SirControlFlow.contains(this.#records, record.regionId, id))
      )
        throw new SirIntegrityError(record.id, 'Behaviour group has a member outside its region');
    }
    this.#verifyAcyclic(paths, 'Behaviour path continuation');
    this.#verifyAcyclic(modules, 'Module reference resolution');
  }

  #verifyAcyclic(links: readonly GraphLink[], meaning: string): void {
    const incoming = new Map<RecordId, number>();
    const outgoing = new Map<RecordId, RecordId[]>();
    for (const [source, target] of links) {
      if (!incoming.has(source)) incoming.set(source, 0);
      incoming.set(target, (incoming.get(target) ?? 0) + 1);
      const targets = outgoing.get(source) ?? [];
      targets.push(target);
      outgoing.set(source, targets);
    }
    const roots = [...incoming].filter(([, count]) => count === 0).map(([id]) => id);
    for (const root of roots) {
      incoming.delete(root);
      for (const target of outgoing.get(root) ?? []) {
        const remaining = (incoming.get(target) ?? 0) - 1;
        incoming.set(target, remaining);
        if (remaining === 0) roots.push(target);
      }
    }
    const cyclic = incoming.keys().next();
    if (!cyclic.done) throw new SirIntegrityError(cyclic.value, `${meaning} cycle`);
  }

  #verifyCoverage(snapshot: Snapshot): void {
    const scopes = new Set<string>();
    const gaps = new Set<RecordId>();
    for (const entry of snapshot.coverage) {
      const scope = CanonicalIdentity.tuple([entry.subjectId, entry.analysis]);
      if (
        scopes.has(scope) ||
        !this.#records.has(entry.subjectId) ||
        (entry.status === 'complete' && entry.gapIds.length > 0) ||
        (entry.status === 'partial' && entry.gapIds.length === 0)
      ) {
        throw new SirIntegrityError(
          entry.subjectId,
          'Coverage does not agree with the recorded knowledge and gaps',
        );
      }
      scopes.add(scope);
      for (const id of entry.gapIds) {
        const gap = this.#records.get(id);
        if (gap?.kind !== RecordKinds.AnalysisGap || gap.subjectId !== entry.subjectId) {
          throw new SirIntegrityError(id, 'Coverage refers to a gap in a different scope');
        }
        gaps.add(id);
      }
    }
    for (const record of this.#records.values()) {
      if (record.kind === RecordKinds.AnalysisGap && !gaps.has(record.id)) {
        throw new SirIntegrityError(record.id, 'Analysis gap is missing from coverage');
      }
    }
  }

  #verifyEvidenceIds(
    subject: string,
    evidenceIds: readonly RecordId<typeof RecordKinds.SourceSpan>[],
  ): void {
    for (const id of evidenceIds) {
      if (this.#records.get(id)?.kind !== RecordKinds.SourceSpan) {
        throw new SirIntegrityError(subject, 'Source evidence reference is absent or not a span');
      }
    }
  }
}
