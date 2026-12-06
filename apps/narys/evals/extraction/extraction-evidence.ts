import type { Association, RecordId, SirRecord } from '@narys/sir';
import { CanonicalIdentity } from '@narys/workspace/semantic-model/domain/canonical-identity';
import mapping from '@narys/workspace/semantic-model/admission-mapping.json';
import type { ReadableSirSnapshot } from '@narys/workspace/semantic-model/domain/sir-snapshot';

interface TextSupport {
  readonly label: Set<RecordId<'SourceSpan'>>;
  readonly description: Set<RecordId<'SourceSpan'>>;
}

/** Reads qualified evidence from an admitted snapshot without sending its source to a judge. */
export class ExtractionEvidence {
  private static readonly labelPredicate = mapping.fields.find(
    ({ path }) => path === 'descriptiveName',
  )?.predicate;
  private static readonly descriptionPredicate = mapping.fields.find(
    ({ path }) => path === 'semanticDescription',
  )?.predicate;
  private readonly records: ReadonlyMap<RecordId, SirRecord>;
  private readonly outgoing = new Map<RecordId, Association[]>();
  private readonly owner = new Map<RecordId, RecordId>();

  constructor(
    private readonly snapshot: ReadableSirSnapshot,
    private readonly hostedSubmission?: string,
  ) {
    this.records = new Map(snapshot.records.map((record) => [record.id, record]));
    for (const link of snapshot.associations) {
      const links = this.outgoing.get(link.sourceId) ?? [];
      links.push(link);
      this.outgoing.set(link.sourceId, links);
      if (link.kind === 'StructuralPart') this.owner.set(link.targetId, link.sourceId);
    }
  }

  describe() {
    const architecture = [];
    const capabilities = [];
    const workflows = [];
    const steps = [];
    const transitions = [];
    const invocations = [];
    const controlTransfers = new Map<string, number>();
    for (const record of this.snapshot.records) {
      if (
        record.kind === 'System' ||
        record.kind === 'Application' ||
        record.kind === 'Component' ||
        record.kind === 'DataResource'
      ) {
        architecture.push({
          id: record.id,
          kind: record.kind,
          label: record.descriptiveName ?? null,
          description: record.semanticDescription ?? null,
          source: this.spans(record.evidenceIds),
          members: (this.outgoing.get(record.id) ?? []).flatMap((link) =>
            link.kind === 'StructuralPart' || link.kind === 'ComponentParticipation'
              ? [
                  {
                    kind: link.kind,
                    id: link.targetId,
                    source: this.spans(this.records.get(link.targetId)?.evidenceIds ?? []),
                  },
                ]
              : [],
          ),
        });
      } else if (record.kind === 'Operation') {
        capabilities.push({
          id: record.id,
          label: record.descriptiveName ?? null,
          meaning: record.semanticDescription ?? null,
          source: this.spans(record.evidenceIds),
          implementations: this.callables(record.id),
        });
      } else if (record.kind === 'WorkflowDefinition') {
        workflows.push({
          id: record.id,
          name: record.descriptiveName ?? null,
          objective: record.semanticDescription,
          entries: record.entryStepIds,
          source: this.spans(record.evidenceIds),
        });
      } else if (record.kind === 'WorkflowStep') {
        steps.push({
          id: record.id,
          workflow: record.workflowId,
          participant: record.participantId,
          source: this.spans([record.occurrenceSpanId]),
          callable: this.callables(record.participantId),
          outcomes: this.spans(record.outcomeSpanId === undefined ? [] : [record.outcomeSpanId]),
        });
      } else if (record.kind === 'WorkflowTransition') {
        const witness = this.records.get(record.witnessId);
        transitions.push({
          id: record.id,
          workflow: record.workflowId,
          from: record.fromStepId,
          to: record.toStepId,
          mechanism: record.progressionKind,
          basis: record.basis,
          witness: witness?.kind ?? null,
          evidence: this.spans(record.evidenceIds),
          conditions: this.spans(record.conditionEvidenceIds),
          ...(witness?.kind === 'background_work_and_events.StaticWorkHandoff'
            ? {
                handoff: {
                  id: witness.id,
                  keys:
                    witness.extensions?.['background_work_and_events.handoffCorrelationKey'] ?? [],
                  admittedAt: (
                    witness.extensions?.['background_work_and_events.handoffAdmission'] ?? []
                  ).flatMap((id) => this.spans(this.records.get(id)?.evidenceIds ?? [])),
                  claimedAt: (
                    witness.extensions?.['background_work_and_events.handoffClaimSite'] ?? []
                  ).flatMap((id) => this.spans(this.records.get(id)?.evidenceIds ?? [])),
                  dispatchedAt: (
                    witness.extensions?.['background_work_and_events.handoffDispatchSite'] ?? []
                  ).flatMap((id) => this.spans(this.records.get(id)?.evidenceIds ?? [])),
                  correlation: this.spans(
                    witness.extensions?.['background_work_and_events.handoffCorrelationEvidence'] ??
                      [],
                  ),
                },
              }
            : {}),
        });
      } else if (record.kind === 'CallSite') {
        const reference = this.records.get(record.targetReferenceId);
        if (reference?.kind === 'WrittenCallTargetReference') {
          invocations.push({
            id: record.id,
            written: reference.writtenReferenceText,
            source: this.spans(record.evidenceIds),
            caller: record.callerId === undefined ? [] : this.callables(record.callerId),
            targets: this.callables(record.id),
          });
        }
      } else if (record.kind === 'ControlFlowTransition') {
        controlTransfers.set(
          record.transitionKind,
          (controlTransfers.get(record.transitionKind) ?? 0) + 1,
        );
      }
    }
    return {
      architecture,
      capabilities,
      exposures: this.snapshot.associations.flatMap((link) =>
        link.kind === 'ExposesOperation'
          ? [
              {
                owner: link.sourceId,
                operation: link.targetId,
                callables: this.callables(link.sourceId),
              },
            ]
          : [],
      ),
      workflows,
      steps,
      transitions,
      invocations,
      controlTransfers: Object.fromEntries(controlTransfers),
      ...this.implementationMeaning(),
    };
  }

  private implementationMeaning() {
    const behaviorGroups = [];
    const interpretations = [];
    for (const [id, text] of this.hostedTextSupport()) {
      const record = this.records.get(id);
      if (record?.kind === 'BehaviorGroup') {
        behaviorGroups.push({
          id,
          label: text.label.size > 0 ? (record.descriptiveName ?? null) : null,
          purpose: text.description.size > 0 ? (record.semanticDescription ?? null) : null,
          scope: this.owningCallable(this.records.get(record.regionId)),
          members: record.memberIds.flatMap((member) => this.occurrences(this.records.get(member))),
          support: this.spans(
            [...new Set([...text.label, ...text.description])],
            this.snapshot.sourceRevisionId,
          ),
        });
      } else if (record?.semanticDescription !== undefined && text.description.size > 0) {
        const subject =
          record.kind === 'SemanticRoleClaim' ? this.records.get(record.subjectId) : record;
        const [occurrence] = this.occurrences(subject);
        if (occurrence !== undefined) {
          interpretations.push({
            occurrence,
            description: record.semanticDescription,
            scope: this.owningCallable(subject),
            support: this.spans([...text.description], this.snapshot.sourceRevisionId),
          });
        }
      }
    }
    return { behaviorGroups, interpretations };
  }

  private hostedTextSupport(): ReadonlyMap<RecordId, TextSupport> {
    const result = new Map<RecordId, TextSupport>();
    if (this.hostedSubmission === undefined) return result;
    const inputDigest = CanonicalIdentity.sha256(this.hostedSubmission);
    const runIds = new Set(
      this.snapshot.provenance.runs
        .filter(({ producer, inputSha256 }) => producer === 'codex' && inputSha256 === inputDigest)
        .map(({ id }) => id),
    );
    if (runIds.size === 0) return result;
    for (const { subjectId, predicateIri, object, supports } of this.snapshot.provenance.facts) {
      const field =
        predicateIri === ExtractionEvidence.labelPredicate
          ? 'label'
          : predicateIri === ExtractionEvidence.descriptionPredicate
            ? 'description'
            : undefined;
      if (field === undefined || object.kind !== 'literal') continue;
      const record = this.records.get(subjectId);
      const value = field === 'label' ? record?.descriptiveName : record?.semanticDescription;
      if (!value?.trim() || object.value !== value) continue;
      const evidence = supports.flatMap(({ runId, basis, evidenceIds }) =>
        runIds.has(runId) && (basis === 'source-supported' || basis === 'inferred')
          ? evidenceIds
          : [],
      );
      if (evidence.length === 0) continue;
      const retained = result.get(subjectId) ?? { label: new Set(), description: new Set() };
      for (const id of evidence) retained[field].add(id);
      result.set(subjectId, retained);
    }
    return result;
  }

  private occurrences(record: SirRecord | undefined) {
    if (record === undefined || !('placement' in record || record.kind === 'CallSite')) return [];
    const reference =
      record.kind === 'CallSite' ? this.records.get(record.targetReferenceId) : undefined;
    const source = this.spans(record.evidenceIds, this.snapshot.sourceRevisionId);
    return source.length === 0
      ? []
      : [
          {
            id: record.id,
            kind: record.kind,
            written:
              reference?.kind === 'WrittenCallTargetReference'
                ? reference.writtenReferenceText
                : (record.writtenExpression ?? null),
            source,
          },
        ];
  }

  private owningCallable(record: SirRecord | undefined) {
    const owner =
      record?.kind === 'CallSite' && record.callerId !== undefined
        ? record.callerId
        : record !== undefined && 'ownerId' in record
          ? record.ownerId
          : undefined;
    return owner === undefined ? [] : this.callables(owner);
  }

  private callables(id: RecordId): readonly {
    readonly name: string | null;
    readonly source: ReturnType<ExtractionEvidence['spans']>;
  }[] {
    const record = this.records.get(id);
    if (record?.kind === 'Callable') {
      const parentId = this.owner.get(id);
      const parent = parentId === undefined ? undefined : this.records.get(parentId);
      const name =
        parent?.kind === 'ClassDeclaration' &&
        record.callableName !== undefined &&
        parent.descriptiveName !== undefined
          ? `${parent.descriptiveName}.${record.callableName}`
          : (record.callableName ?? null);
      return [{ name, source: this.spans(record.evidenceIds) }];
    }
    if (record?.kind === 'Operation') {
      return (this.outgoing.get(id) ?? []).flatMap((link) =>
        link.kind === 'ImplementedBy' ? this.callables(link.targetId) : [],
      );
    }
    if (record?.kind === 'CallSite') {
      return record.applicableBindingIds.flatMap((bindingId) => {
        const binding = this.records.get(bindingId);
        return binding?.kind === 'TargetBinding' ? this.callables(binding.callableId) : [];
      });
    }
    return [];
  }

  private spans(ids: readonly RecordId<'SourceSpan'>[], revisionId?: RecordId<'SourceRevision'>) {
    return ids.flatMap((id) => {
      const span = this.records.get(id);
      return span?.kind === 'SourceSpan' &&
        (revisionId === undefined || span.revisionId === revisionId)
        ? [{ id, path: span.path, from: span.startLine, to: span.endLine }]
        : [];
    });
  }
}
