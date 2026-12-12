import type { PinnedSourceFixture } from './pinned-source-fixture';
import type { PinnedSourceReader } from '@narys/semantic-model/domain/source-evidence';
import { strict as assert } from 'node:assert';
import type { Association, RecordId, RecordKind, SirRecord } from '@narys/semantic-model';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import type { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { AssociationKinds, ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';
import { SourceCoordinates } from '../../../../packages/semantic-model/executable/src/identity';
import { SemanticContributions } from '../../../worker/src/feature/semantic-model/domain/semantic-contributions';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

type AssociationEndpoints<A = Association> = A extends Association ? Omit<A, 'id'> : never;
const path = 'src/app/api/setup/route.ts';
const bytes = Buffer.from(
  [
    'function authorize(role: string) {',
    '  if (role === "administrator") return "allow";',
    '  return "deny";',
    '}',
    'export function POST(request: Request) {',
    '  const role = request.headers.get("x-sample-role") ?? "viewer";',
    '  const verdict = authorize(role);',
    '  return Response.json(verdict);',
    '}',
  ].join('\n'),
);

interface AuthorizationWitnesses {
  readonly draft: SirDraft;
  readonly operation: RecordId<typeof RecordKinds.Operation>;
  readonly call: RecordId<typeof RecordKinds.CallSite>;
  readonly sourceSpan: RecordId<typeof RecordKinds.SourceSpan>;
  readonly claim: RecordId<typeof RecordKinds.AuthBackendBridge.AuthHandoffAssessment>;
  readonly binding: RecordId<typeof RecordKinds.TargetBinding> | undefined;
  readonly target: RecordId<typeof RecordKinds.Callable>;
  readonly gates: readonly RecordId<typeof RecordKinds.Auth.AuthorizationGate>[];
}

/** Checks authored authorization assertions against the small compiled route and its source. */
export class AuthHandoffFixture {
  public static readonly origin: SourceOrigin = {
    repository: 'fixture/authorization-handoff',
    revision: '4'.repeat(40),
  };
  public static readonly files: Map<string, Buffer<ArrayBuffer>> = new Map([
    ['package.json', Buffer.from('{"dependencies":{"next":"16.0.0"}}')],
    [path, bytes],
  ]);
  public static readonly source: PinnedSourceReader = {
    read: (origin: typeof this.origin, path: string) =>
      origin.repository === this.origin.repository && origin.revision === this.origin.revision
        ? this.files.get(path)
        : undefined,
  };

  public static open(resolved: boolean): PinnedSourceFixture & AuthorizationWitnesses {
    const structure = new TypeScriptSirAnalysis().extract({
      origin: this.origin,
      files: [...this.files].map(([path, bytes]) => ({ path, bytes })),
      startedAt: '2026-12-05T00:00:00.000Z',
    });
    const result = this.attach(structure, this.origin, resolved);
    result.draft.verifyEvidence(this.source, this.origin, []);
    return { ...result, primary: this.origin, source: this.source };
  }

  public static attach(
    structure: SirDraft,
    origin: SourceOrigin,
    resolved: boolean,
  ): AuthorizationWitnesses {
    const snapshot = structure.candidate();
    const writer = new SemanticContributions(snapshot, origin, {
      id: 'checked-authorization-case',
      producer: 'checked-authorization-case',
      producerVersion: '1',
      inputSha256: CanonicalIdentity.sha256(bytes),
      startedAt: '2026-12-05T00:00:00.000Z',
    });
    const span = (line: number) =>
      writer.evidence({
        path,
        startLine: line,
        endLine: line,
        ...SourceCoordinates.range(bytes, line, line),
      });
    const decision = span(2);
    const dispatch = span(7);
    const operation = snapshot.records.find(({ kind }) => kind === RecordKinds.Operation);
    const handler = snapshot.records.find(
      (row) => row.kind === RecordKinds.Callable && row.callableName === 'POST',
    );
    const target = snapshot.records.find(
      (row) => row.kind === RecordKinds.Callable && row.callableName === 'authorize',
    );
    assert(
      operation?.kind === RecordKinds.Operation &&
        handler?.kind === RecordKinds.Callable &&
        target?.kind === RecordKinds.Callable,
    );
    const anchor = target.evidenceIds[0];
    assert(anchor !== undefined);
    const records = new Map<string, SirRecord>(
      snapshot.records.map((record) => [record.id, record]),
    );
    const exposure = snapshot.associations.find(
      (link) =>
        link.kind === AssociationKinds.Backend.ExposesHttpOperation &&
        link.targetId === operation.id,
    );
    const registration =
      exposure === undefined ? undefined : records.get(exposure.sourceId)?.evidenceIds[0];
    assert(registration !== undefined);
    const call = snapshot.records.find((row) => {
      if (row.kind !== RecordKinds.CallSite || row.callerId !== handler.id) return false;
      const written = records.get(row.targetReferenceId);
      return (
        written?.kind === RecordKinds.WrittenCallTargetReference &&
        written.writtenReferenceText === 'authorize'
      );
    });
    assert(call?.kind === RecordKinds.CallSite);
    const [callSpan] = call.evidenceIds;
    assert(callSpan !== undefined);
    const basis = <K extends RecordKind>(
      kind: K,
      name: string,
      evidenceIds: readonly RecordId<typeof RecordKinds.SourceSpan>[],
    ) => {
      const identity = {
        policy: 'contextual-finding',
        key: CanonicalIdentity.tuple([kind, name, ...evidenceIds]),
      } as const;
      return {
        kind,
        id: CanonicalIdentity.recordId<K>(origin, identity),
        identity,
        descriptiveName: name,
        evidenceIds,
      };
    };
    const add = <K extends RecordKind>(
      record: SirRecord & { readonly kind: K; readonly id: RecordId<K> },
    ): RecordId<K> => {
      writer.record(record, { basis: 'source-supported', evidenceIds: record.evidenceIds });
      return record.id;
    };
    const relate = (
      link: AssociationEndpoints,
      evidenceIds: readonly RecordId<typeof RecordKinds.SourceSpan>[],
    ) =>
      writer.associate(
        { ...link, id: CanonicalIdentity.associationId(link.kind, link.sourceId, link.targetId) },
        { basis: 'source-supported', evidenceIds },
      );
    const binding = resolved
      ? add({
          ...basis(RecordKinds.TargetBinding, 'Concrete authorization check', [callSpan, anchor]),
          referenceId: call.targetReferenceId,
          callableId: target.id,
          bindingLevel: 'implementation',
        })
      : undefined;
    const root = add({
      ...basis(RecordKinds.BehaviorPath, 'Call the workspace check', [dispatch, callSpan]),
      callableId: handler.id,
      requiredTrueGuardIds: [],
      requiredFalseGuardIds: [],
      leadingCallSiteId: call.id,
      selectedBindingIds: binding === undefined ? [] : [binding],
    });
    relate(
      { kind: AssociationKinds.Backend.HasBehaviorPath, sourceId: operation.id, targetId: root },
      [registration, callSpan],
    );
    const gates: RecordId<typeof RecordKinds.Auth.AuthorizationGate>[] = [];
    if (resolved) {
      const protectedOperation = add(
        basis(RecordKinds.Auth.ProtectedOperation, 'Configure workspace', [callSpan]),
      );
      const protectedResource = add(
        basis(RecordKinds.Auth.ProtectedResource, 'Workspace', [callSpan]),
      );
      for (const [outcome, condition] of [
        ['allow', 'The role is administrator'],
        ['deny', 'The role is not administrator'],
      ] as const) {
        const conditionEvidence = outcome === 'allow' ? [decision] : [decision, span(3)];
        const conditionId = add({
          ...basis(RecordKinds.Auth.AuthorizationCondition, condition, conditionEvidence),
          extensions: { [ExtensionFields.Auth.ConditionDescription]: [condition] },
        });
        const gate = add({
          ...basis(RecordKinds.Auth.AuthorizationGate, outcome, [anchor, ...conditionEvidence]),
          extensions: {
            [ExtensionFields.Auth.RequestedPermission]: ['configure'],
            [ExtensionFields.Auth.AuthorizationOutcome]: [outcome],
          },
        });
        relate(
          {
            kind: AssociationKinds.Auth.GuardsOperation,
            sourceId: gate,
            targetId: protectedOperation,
          },
          [anchor, callSpan],
        );
        relate(
          {
            kind: AssociationKinds.Auth.GuardsResource,
            sourceId: gate,
            targetId: protectedResource,
          },
          [anchor, callSpan],
        );
        relate(
          { kind: AssociationKinds.Auth.EvaluatesCondition, sourceId: gate, targetId: conditionId },
          conditionEvidence,
        );
        gates.push(gate);
      }
    }
    const claim = add({
      ...basis(RecordKinds.AuthBackendBridge.AuthHandoffAssessment, 'Authorization for setup', [
        callSpan,
      ]),
      extensions: {
        [ExtensionFields.AuthBackendBridge.AssessedHttpOperation]: [operation.id],
        [ExtensionFields.AuthBackendBridge.SelectedBackendPath]: [root],
        [ExtensionFields.AuthBackendBridge.AssessedAuthCallSite]: [call.id],
        [ExtensionFields.AuthBackendBridge.AssessedAuthUse]: ['permission-check'],
        [ExtensionFields.AuthBackendBridge.AuthHandoffResolution]: [
          resolved ? 'resolved' : 'unresolved',
        ],
        [ExtensionFields.AuthBackendBridge.HttpRegistrationEvidence]: [registration],
        [ExtensionFields.AuthBackendBridge.AuthPathEvidence]: [callSpan],
        ...(resolved
          ? {
              [ExtensionFields.AuthBackendBridge.SelectedAuthorizationGate]: gates,
              [ExtensionFields.AuthBackendBridge.AuthTargetEvidence]: [anchor],
            }
          : {
              [ExtensionFields.AuthBackendBridge.AuthHandoffGap]: [
                'The assessed implementation is withheld.',
              ],
            }),
      },
    });
    return {
      draft: writer.finish({
        ...snapshot.ontology,
        modules: [
          ...new Set([...snapshot.ontology.modules, 'auth', 'auth_backend_bridge'] as const),
        ].sort(),
      }),
      operation: operation.id,
      call: call.id,
      sourceSpan: callSpan,
      claim,
      binding,
      target: target.id,
      gates,
    };
  }
}
