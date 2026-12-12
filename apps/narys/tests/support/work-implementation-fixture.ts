import type { PinnedSourceFixture } from './pinned-source-fixture';
import { strict as assert } from 'node:assert';
import type { Association, AssociationId, RecordId } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';
import { SourceCoordinates } from '../../../../packages/semantic-model/executable/src/identity';
import { SemanticContributions } from '../../../worker/src/feature/semantic-model/domain/semantic-contributions';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

type AssociationEndpoints<A = Association> = A extends Association ? Omit<A, 'id'> : never;
const repository = 'fixture/work-implementation';
const origin = { repository, revision: '6'.repeat(40) };
const file = 'src/rebuild.ts';
const bytes = Buffer.from(
  [
    'export function rebuild() { return "rebuilt"; }',
    'export const rebuildIndex = { operation: "rebuild index", handler: rebuild };',
  ].join('\n'),
);

interface WorkImplementationEvidence extends PinnedSourceFixture {
  readonly registration: RecordId<typeof RecordKinds.SourceSpan>;
  readonly linkEvidence: RecordId<typeof RecordKinds.SourceSpan>;
  readonly define: RecordId<typeof RecordKinds.BackgroundWorkAndEvents.WorkDefinition>;
  readonly handler: RecordId<typeof RecordKinds.BackgroundWorkAndEvents.WorkHandler>;
  readonly operation: RecordId<typeof RecordKinds.Operation>;
  readonly callable: RecordId<typeof RecordKinds.Callable>;
  readonly callableLink: AssociationId;
  readonly operationLink: AssociationId;
}

/** Supplies a configured work declaration and the exact callable named by its handler. */
export class WorkImplementationFixture {
  public static open(
    linked: boolean,
    context?: {
      readonly id: string;
      readonly scope: 'handler' | 'association-source' | 'alternate-association-source';
    },
  ): WorkImplementationEvidence {
    const source = {
      read: (requested: typeof origin, path: string) =>
        requested.repository === repository &&
        requested.revision === origin.revision &&
        path === file
          ? bytes
          : undefined,
    };
    const snapshot = new TypeScriptSirAnalysis()
      .extract({
        origin,
        files: [{ path: file, bytes }],
        startedAt: '2026-12-05T00:00:00.000Z',
      })
      .candidate();
    const target = snapshot.records.find(
      (row) => row.kind === RecordKinds.Callable && row.callableName === 'rebuild',
    );
    assert(target?.kind === RecordKinds.Callable);
    const producer = {
      id: 'checked-work-implementation',
      producer: 'checked-work-implementation',
      producerVersion: '1',
      inputSha256: CanonicalIdentity.sha256(bytes),
      startedAt: '2026-12-05T00:00:00.000Z',
    };
    const writer = new SemanticContributions(snapshot, origin, producer);
    const registration = writer.evidence({
      path: file,
      startLine: 2,
      endLine: 2,
      ...SourceCoordinates.range(bytes, 2, 2),
    });
    const linkEvidence =
      context !== undefined && context.scope !== 'handler'
        ? writer.evidence({
            path: file,
            startLine: 2,
            endLine: 2,
            startColumn: 59,
            endColumn: 75,
            ...SourceCoordinates.range(bytes, 2, 2, 59, 75),
          })
        : registration;
    const basis = <
      K extends
        | typeof RecordKinds.BackgroundWorkAndEvents.WorkDefinition
        | typeof RecordKinds.BackgroundWorkAndEvents.WorkHandler
        | 'Operation',
    >(
      kind: K,
      descriptiveName: string,
    ) => {
      const identity = {
        policy: 'contextual-finding',
        key: CanonicalIdentity.tuple([kind, descriptiveName, registration]),
      } as const;
      return {
        kind,
        id: CanonicalIdentity.recordId<K>(origin, identity),
        identity,
        descriptiveName,
        evidenceIds: [registration],
      };
    };
    const definition = basis(
      RecordKinds.BackgroundWorkAndEvents.WorkDefinition,
      'Rebuild index definition',
    );
    const configuredHandler = basis(
      RecordKinds.BackgroundWorkAndEvents.WorkHandler,
      'Rebuild index handler',
    );
    const configuredOperation = basis(RecordKinds.Operation, 'Rebuild index operation');
    for (const record of [definition, configuredHandler, configuredOperation])
      writer.record(record, { basis: 'source-supported', evidenceIds: [registration] });
    const { id: define } = definition;
    const { id: handler } = configuredHandler;
    const { id: operation } = configuredOperation;
    const relate = (link: AssociationEndpoints) => {
      const id = CanonicalIdentity.associationId(link.kind, link.sourceId, link.targetId);
      if (linked) {
        writer.associate(
          { ...link, id },
          { basis: 'source-supported', evidenceIds: [linkEvidence] },
        );
      }
      return id;
    };
    const callableLink = relate({
      kind: AssociationKinds.BackgroundWorkAndEvents.HasHandlerCallable,
      sourceId: handler,
      targetId: target.id,
    });
    const operationLink = relate({
      kind: AssociationKinds.BackgroundWorkAndEvents.HasWorkOperation,
      sourceId: define,
      targetId: operation,
    });
    let draft = writer.finish({
      ...snapshot.ontology,
      modules: [
        ...new Set([...snapshot.ontology.modules, 'background_work_and_events'] as const),
      ].sort(),
    });
    if (context !== undefined) {
      const { snapshotId: previous, ...body } = draft.candidate();
      const alternate = { ...producer, id: 'global-work-implementation' };
      const scoped = {
        ...body,
        contexts: [{ kind: 'application-resolution', id: context.id, evidenceIds: [registration] }],
        records: body.records.map((record) =>
          record.id === (context.scope === 'handler' ? handler : linkEvidence)
            ? { ...record, contextId: context.id }
            : record,
        ),
        ...(linked && context.scope === 'alternate-association-source'
          ? {
              provenance: {
                ...body.provenance,
                runs: [...body.provenance.runs, alternate],
                associations: body.provenance.associations.map((assertion) =>
                  assertion.associationId !== callableLink
                    ? assertion
                    : {
                        ...assertion,
                        supports: [
                          ...assertion.supports,
                          {
                            runId: alternate.id,
                            basis: 'source-supported',
                            evidenceIds: [registration],
                          },
                        ],
                      },
                ),
              },
            }
          : {}),
      };
      const snapshotId = CanonicalIdentity.snapshotId(scoped);
      assert.notEqual(snapshotId, previous);
      draft = SirDraft.reconstruct(new SirSnapshotSchema().payload({ ...scoped, snapshotId }));
    }
    draft.verifyEvidence(source, origin, []);
    return {
      draft,
      source,
      primary: origin,
      registration,
      linkEvidence,
      define,
      handler,
      operation,
      callable: target.id,
      callableLink,
      operationLink,
    };
  }
}
