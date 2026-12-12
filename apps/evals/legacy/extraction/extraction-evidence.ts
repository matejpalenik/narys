import type {
  Association,
  Record_WorkflowTransition,
  RecordId,
  RecordKind,
  SirRecord,
} from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import mapping from '@narys/semantic-model/admission-mapping.json';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import {
  AdmissionFields,
  AssociationKinds,
  ExtensionFields,
  RecordKinds,
} from '@narys/semantic-model/vocabulary';

interface TextSupport {
  readonly label: Set<RecordId<typeof RecordKinds.SourceSpan>>;
  readonly description: Set<RecordId<typeof RecordKinds.SourceSpan>>;
}

interface CitedSpan {
  readonly id: RecordId<typeof RecordKinds.SourceSpan>;
  readonly path: string;
  readonly from: number;
  readonly to: number;
}

interface CallableEvidence {
  readonly name: string | null;
  readonly source: readonly CitedSpan[];
}

interface OccurrenceEvidence {
  readonly id: RecordId;
  readonly kind: RecordKind;
  readonly written: string | null;
  readonly source: readonly CitedSpan[];
}

interface ImplementationEvidence {
  readonly behaviorGroups: readonly {
    readonly id: RecordId;
    readonly label: string | null;
    readonly purpose: string | null;
    readonly scope: readonly CallableEvidence[];
    readonly members: readonly OccurrenceEvidence[];
    readonly support: readonly CitedSpan[];
  }[];
  readonly interpretations: readonly {
    readonly occurrence: OccurrenceEvidence;
    readonly description: string;
    readonly scope: readonly CallableEvidence[];
    readonly support: readonly CitedSpan[];
  }[];
}

/** Evidence retained by the offline grader for one admitted snapshot. */
export interface SnapshotExtractionEvidence extends ImplementationEvidence {
  readonly architecture: readonly {
    readonly id: RecordId;
    readonly kind:
      | typeof RecordKinds.System
      | typeof RecordKinds.Application
      | typeof RecordKinds.Component
      | typeof RecordKinds.DataResource;
    readonly label: string | null;
    readonly description: string | null;
    readonly source: readonly CitedSpan[];
    readonly members: readonly {
      readonly kind:
        typeof AssociationKinds.StructuralPart | typeof AssociationKinds.ComponentParticipation;
      readonly id: RecordId;
      readonly source: readonly CitedSpan[];
    }[];
  }[];
  readonly capabilities: readonly {
    readonly id: RecordId<typeof RecordKinds.Operation>;
    readonly label: string | null;
    readonly meaning: string | null;
    readonly source: readonly CitedSpan[];
    readonly implementations: readonly CallableEvidence[];
  }[];
  readonly exposures: readonly {
    readonly owner: RecordId;
    readonly operation: RecordId<typeof RecordKinds.Operation>;
    readonly callables: readonly CallableEvidence[];
  }[];
  readonly workflows: readonly {
    readonly id: RecordId<typeof RecordKinds.WorkflowDefinition>;
    readonly name: string | null;
    readonly objective: string;
    readonly entries: readonly RecordId<typeof RecordKinds.WorkflowStep>[];
    readonly source: readonly CitedSpan[];
  }[];
  readonly steps: readonly {
    readonly id: RecordId<typeof RecordKinds.WorkflowStep>;
    readonly workflow: RecordId<typeof RecordKinds.WorkflowDefinition>;
    readonly participant: RecordId;
    readonly source: readonly CitedSpan[];
    readonly callable: readonly CallableEvidence[];
    readonly outcomes: readonly CitedSpan[];
  }[];
  readonly transitions: readonly {
    readonly id: RecordId<typeof RecordKinds.WorkflowTransition>;
    readonly workflow: RecordId<typeof RecordKinds.WorkflowDefinition>;
    readonly from: RecordId<typeof RecordKinds.WorkflowStep>;
    readonly to: RecordId<typeof RecordKinds.WorkflowStep>;
    readonly mechanism: Record_WorkflowTransition['progressionKind'];
    readonly basis: Record_WorkflowTransition['basis'];
    readonly witness: RecordKind | null;
    readonly evidence: readonly CitedSpan[];
    readonly conditions: readonly CitedSpan[];
    readonly handoff?: {
      readonly id: RecordId<typeof RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff>;
      readonly keys: readonly string[];
      readonly admittedAt: readonly CitedSpan[];
      readonly claimedAt: readonly CitedSpan[];
      readonly dispatchedAt: readonly CitedSpan[];
      readonly correlation: readonly CitedSpan[];
    };
  }[];
  readonly invocations: readonly {
    readonly id: RecordId<typeof RecordKinds.CallSite>;
    readonly written: string;
    readonly source: readonly CitedSpan[];
    readonly caller: readonly CallableEvidence[];
    readonly targets: readonly CallableEvidence[];
  }[];
  readonly controlTransfers: Readonly<Record<string, number>>;
}

/** Reads qualified evidence from an admitted snapshot without sending its source to a judge. */
export class ExtractionEvidence {
  static readonly #labelPredicate = mapping.fields.find(
    ({ path }) => path === AdmissionFields.DescriptiveName,
  )?.predicate;
  static readonly #descriptionPredicate = mapping.fields.find(
    ({ path }) => path === AdmissionFields.SemanticDescription,
  )?.predicate;
  readonly #records: ReadonlyMap<RecordId, SirRecord>;
  readonly #outgoing = new Map<RecordId, Association[]>();
  readonly #owner = new Map<RecordId, RecordId>();

  readonly #snapshot: ReadableSirSnapshot;
  readonly #hostedSubmission: string | undefined;

  public constructor(snapshot: ReadableSirSnapshot, hostedSubmission?: string) {
    this.#snapshot = snapshot;
    this.#hostedSubmission = hostedSubmission;
    this.#records = new Map(snapshot.records.map((record) => [record.id, record]));
    for (const link of snapshot.associations) {
      const links = this.#outgoing.get(link.sourceId) ?? [];
      links.push(link);
      this.#outgoing.set(link.sourceId, links);
      if (link.kind === AssociationKinds.StructuralPart)
        this.#owner.set(link.targetId, link.sourceId);
    }
  }

  public describe(): SnapshotExtractionEvidence {
    const architecture = [];
    const capabilities = [];
    const workflows = [];
    const steps = [];
    const transitions = [];
    const invocations = [];
    const controlTransfers = new Map<string, number>();
    for (const record of this.#snapshot.records) {
      if (
        record.kind === RecordKinds.System ||
        record.kind === RecordKinds.Application ||
        record.kind === RecordKinds.Component ||
        record.kind === RecordKinds.DataResource
      ) {
        architecture.push({
          id: record.id,
          kind: record.kind,
          label: record.descriptiveName ?? null,
          description: record.semanticDescription ?? null,
          source: this.#spans(record.evidenceIds),
          members: (this.#outgoing.get(record.id) ?? []).flatMap((link) =>
            link.kind === AssociationKinds.StructuralPart ||
            link.kind === AssociationKinds.ComponentParticipation
              ? [
                  {
                    kind: link.kind,
                    id: link.targetId,
                    source: this.#spans(this.#records.get(link.targetId)?.evidenceIds ?? []),
                  },
                ]
              : [],
          ),
        });
      } else if (record.kind === RecordKinds.Operation) {
        capabilities.push({
          id: record.id,
          label: record.descriptiveName ?? null,
          meaning: record.semanticDescription ?? null,
          source: this.#spans(record.evidenceIds),
          implementations: this.#callables(record.id),
        });
      } else if (record.kind === RecordKinds.WorkflowDefinition) {
        workflows.push({
          id: record.id,
          name: record.descriptiveName ?? null,
          objective: record.semanticDescription,
          entries: [...record.entryStepIds],
          source: this.#spans(record.evidenceIds),
        });
      } else if (record.kind === RecordKinds.WorkflowStep) {
        steps.push({
          id: record.id,
          workflow: record.workflowId,
          participant: record.participantId,
          source: this.#spans([record.occurrenceSpanId]),
          callable: this.#callables(record.participantId),
          outcomes: this.#spans(record.outcomeSpanId === undefined ? [] : [record.outcomeSpanId]),
        });
      } else if (record.kind === RecordKinds.WorkflowTransition) {
        const witness = this.#records.get(record.witnessId);
        transitions.push({
          id: record.id,
          workflow: record.workflowId,
          from: record.fromStepId,
          to: record.toStepId,
          mechanism: record.progressionKind,
          basis: record.basis,
          witness: witness?.kind ?? null,
          evidence: this.#spans(record.evidenceIds),
          conditions: this.#spans(record.conditionEvidenceIds),
          ...(witness?.kind === RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff
            ? {
                handoff: {
                  id: witness.id,
                  keys: [
                    ...(witness.extensions?.[
                      ExtensionFields.BackgroundWorkAndEvents.HandoffCorrelationKey
                    ] ?? []),
                  ],
                  admittedAt: (
                    witness.extensions?.[
                      ExtensionFields.BackgroundWorkAndEvents.HandoffAdmission
                    ] ?? []
                  ).flatMap((id) => this.#spans(this.#records.get(id)?.evidenceIds ?? [])),
                  claimedAt: (
                    witness.extensions?.[
                      ExtensionFields.BackgroundWorkAndEvents.HandoffClaimSite
                    ] ?? []
                  ).flatMap((id) => this.#spans(this.#records.get(id)?.evidenceIds ?? [])),
                  dispatchedAt: (
                    witness.extensions?.[
                      ExtensionFields.BackgroundWorkAndEvents.HandoffDispatchSite
                    ] ?? []
                  ).flatMap((id) => this.#spans(this.#records.get(id)?.evidenceIds ?? [])),
                  correlation: this.#spans(
                    witness.extensions?.[
                      ExtensionFields.BackgroundWorkAndEvents.HandoffCorrelationEvidence
                    ] ?? [],
                  ),
                },
              }
            : {}),
        });
      } else if (record.kind === RecordKinds.CallSite) {
        const reference = this.#records.get(record.targetReferenceId);
        if (reference?.kind === RecordKinds.WrittenCallTargetReference) {
          invocations.push({
            id: record.id,
            written: reference.writtenReferenceText,
            source: this.#spans(record.evidenceIds),
            caller: record.callerId === undefined ? [] : this.#callables(record.callerId),
            targets: this.#callables(record.id),
          });
        }
      } else if (record.kind === RecordKinds.ControlFlowTransition) {
        controlTransfers.set(
          record.transitionKind,
          (controlTransfers.get(record.transitionKind) ?? 0) + 1,
        );
      }
    }
    return CanonicalIdentity.freeze({
      architecture,
      capabilities,
      exposures: this.#snapshot.associations.flatMap((link) =>
        link.kind === AssociationKinds.ExposesOperation
          ? [
              {
                owner: link.sourceId,
                operation: link.targetId,
                callables: this.#callables(link.sourceId),
              },
            ]
          : [],
      ),
      workflows,
      steps,
      transitions,
      invocations,
      controlTransfers: Object.fromEntries(controlTransfers),
      ...this.#implementationMeaning(),
    });
  }

  #implementationMeaning(): ImplementationEvidence {
    const behaviorGroups = [];
    const interpretations = [];
    for (const [id, text] of this.#hostedTextSupport()) {
      const record = this.#records.get(id);
      if (record?.kind === RecordKinds.BehaviorGroup) {
        behaviorGroups.push({
          id,
          label: text.label.size > 0 ? (record.descriptiveName ?? null) : null,
          purpose: text.description.size > 0 ? (record.semanticDescription ?? null) : null,
          scope: this.#owningCallable(this.#records.get(record.regionId)),
          members: record.memberIds.flatMap((member) =>
            this.#occurrences(this.#records.get(member)),
          ),
          support: this.#spans(
            [...new Set([...text.label, ...text.description])],
            this.#snapshot.sourceRevisionId,
          ),
        });
      } else if (record?.semanticDescription !== undefined && text.description.size > 0) {
        const subject =
          record.kind === RecordKinds.SemanticRoleClaim
            ? this.#records.get(record.subjectId)
            : record;
        const [occurrence] = this.#occurrences(subject);
        if (occurrence !== undefined) {
          interpretations.push({
            occurrence,
            description: record.semanticDescription,
            scope: this.#owningCallable(subject),
            support: this.#spans([...text.description], this.#snapshot.sourceRevisionId),
          });
        }
      }
    }
    return { behaviorGroups, interpretations };
  }

  #hostedTextSupport(): ReadonlyMap<RecordId, TextSupport> {
    const result = new Map<RecordId, TextSupport>();
    if (this.#hostedSubmission === undefined) return result;
    const inputDigest = CanonicalIdentity.sha256(this.#hostedSubmission);
    const runIds = new Set(
      this.#snapshot.provenance.runs
        .filter(({ producer, inputSha256 }) => producer === 'codex' && inputSha256 === inputDigest)
        .map(({ id }) => id),
    );
    if (runIds.size === 0) return result;
    for (const { subjectId, predicateIri, object, supports } of this.#snapshot.provenance.facts) {
      const field =
        predicateIri === ExtractionEvidence.#labelPredicate
          ? 'label'
          : predicateIri === ExtractionEvidence.#descriptionPredicate
            ? 'description'
            : undefined;
      if (field === undefined || object.kind !== 'literal') continue;
      const record = this.#records.get(subjectId);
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

  #occurrences(record: SirRecord | undefined): readonly OccurrenceEvidence[] {
    if (record === undefined || !('placement' in record || record.kind === RecordKinds.CallSite))
      return [];
    const reference =
      record.kind === RecordKinds.CallSite
        ? this.#records.get(record.targetReferenceId)
        : undefined;
    const source = this.#spans(record.evidenceIds, this.#snapshot.sourceRevisionId);
    return source.length === 0
      ? []
      : [
          {
            id: record.id,
            kind: record.kind,
            written:
              reference?.kind === RecordKinds.WrittenCallTargetReference
                ? reference.writtenReferenceText
                : (record.writtenExpression ?? null),
            source,
          },
        ];
  }

  #owningCallable(record: SirRecord | undefined): readonly CallableEvidence[] {
    const owner =
      record?.kind === RecordKinds.CallSite && record.callerId !== undefined
        ? record.callerId
        : record !== undefined && 'ownerId' in record
          ? record.ownerId
          : undefined;
    return owner === undefined ? [] : this.#callables(owner);
  }

  #callables(id: RecordId): readonly CallableEvidence[] {
    const record = this.#records.get(id);
    if (record?.kind === RecordKinds.Callable) {
      const parentId = this.#owner.get(id);
      const parent = parentId === undefined ? undefined : this.#records.get(parentId);
      const name =
        parent?.kind === RecordKinds.ClassDeclaration &&
        record.callableName !== undefined &&
        parent.descriptiveName !== undefined
          ? `${parent.descriptiveName}.${record.callableName}`
          : (record.callableName ?? null);
      return [{ name, source: this.#spans(record.evidenceIds) }];
    }
    if (record?.kind === RecordKinds.Operation) {
      return (this.#outgoing.get(id) ?? []).flatMap((link) =>
        link.kind === AssociationKinds.ImplementedBy ? this.#callables(link.targetId) : [],
      );
    }
    if (record?.kind === RecordKinds.CallSite) {
      return record.applicableBindingIds.flatMap((bindingId) => {
        const binding = this.#records.get(bindingId);
        return binding?.kind === RecordKinds.TargetBinding
          ? this.#callables(binding.callableId)
          : [];
      });
    }
    return [];
  }

  #spans(
    ids: readonly RecordId<typeof RecordKinds.SourceSpan>[],
    revisionId?: RecordId<typeof RecordKinds.SourceRevision>,
  ): readonly CitedSpan[] {
    return ids.flatMap((id) => {
      const span = this.#records.get(id);
      return span?.kind === RecordKinds.SourceSpan &&
        (revisionId === undefined || span.revisionId === revisionId)
        ? [{ id, path: span.path, from: span.startLine, to: span.endLine }]
        : [];
    });
  }
}
