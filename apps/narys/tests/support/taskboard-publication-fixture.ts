import { readFileSync } from 'node:fs';
import type { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import type { RecordId, RecordKind, SirRecord, Snapshot } from '@narys/semantic-model';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import { SemanticBindingService } from '../../../worker/src/feature/semantic-model/application/semantic-binding';
import { SEMANTIC_FINDINGS_VERSION } from '../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';

/** Supplies checked findings over the independent TaskBoard source for protected browser publication. */
export class TaskBoardPublicationFixture {
  static readonly #sourceRoot: URL = new URL(
    '../../../storybook/fixtures/taskboard/',
    import.meta.url,
  );
  public static readonly handler: string = 'src/app/api/projects/[projectId]/tasks/route.ts';
  static readonly #paths: readonly string[] = [
    this.handler,
    'src/app/projects/[projectId]/page.tsx',
    'src/auth.ts',
    'src/database.ts',
    'src/TaskBoard.tsx',
    'src/tasks.ts',
  ];

  public static read(path: string): Uint8Array | undefined {
    return this.#paths.includes(path) ? readFileSync(new URL(path, this.#sourceRoot)) : undefined;
  }

  public static files(): readonly { readonly path: string; readonly bytes: Uint8Array }[] {
    return this.#paths.map((path) => ({
      path,
      bytes: readFileSync(new URL(path, this.#sourceRoot)),
    }));
  }

  public static journeyRecords(snapshot: Snapshot): {
    readonly handlerAssignment: RecordId;
    readonly handlerAwait: RecordId;
    readonly handlerCall: RecordId;
    readonly loop: RecordId;
    readonly loopBody: RecordId;
    readonly continued: RecordId;
    readonly switchId: RecordId;
    readonly join: RecordId;
    readonly persist: RecordId;
    readonly guarded: RecordId;
    readonly saveAwait: RecordId;
    readonly saveCall: RecordId;
  } {
    const records = new Map<string, SirRecord>(
      snapshot.records.map((record) => [record.id, record]),
    );
    const occurrence = (kind: RecordKind, path: string, prefix: string) => {
      const source = this.read(path);
      const matches = snapshot.records.filter(
        (record) =>
          record.kind === kind &&
          record.evidenceIds.some((id) => {
            const span = records.get(id);
            return (
              span?.kind === RecordKinds.SourceSpan &&
              span.path === path &&
              source !== undefined &&
              new TextDecoder()
                .decode(source.subarray(span.startByte, span.endByteExclusive))
                .startsWith(prefix)
            );
          }),
      );
      if (matches.length !== 1 || matches[0] === undefined)
        throw new Error(`Missing unique TaskBoard ${kind} for ${prefix}.`);
      return matches[0].id;
    };
    const service = 'src/tasks.ts';
    const switchId = occurrence(RecordKinds.MultiWaySelection, service, 'switch (operation.type)');
    const persist = occurrence(RecordKinds.Decision, service, 'if (processed > 0');
    const owner = snapshot.records.find(
      (row) => row.kind === RecordKinds.Callable && row.callableName === 'execute',
    );
    const caseTargets = snapshot.records.flatMap((row) =>
      row.kind === RecordKinds.ControlFlowTransition &&
      row.ownerId === owner?.id &&
      row.transitionKind === 'break'
        ? [row.targetId]
        : [],
    );
    const join = caseTargets[0];
    const guarded = snapshot.records.find(
      (row) =>
        row.kind === RecordKinds.BranchRegion &&
        row.placement.kind === 'child' &&
        row.placement.parentId === persist,
    );
    if (
      join === undefined ||
      caseTargets.length !== 2 ||
      join !== caseTargets[1] ||
      guarded === undefined
    )
      throw new Error('Missing TaskBoard switch join or persistence branch.');
    return {
      handlerAssignment: occurrence(
        RecordKinds.Assignment,
        this.handler,
        'result = await apply.execute',
      ),
      handlerAwait: occurrence(RecordKinds.Await, this.handler, 'await apply.execute'),
      handlerCall: occurrence(RecordKinds.CallSite, this.handler, 'apply.execute'),
      loop: occurrence(RecordKinds.CollectionIteration, service, 'for (const operation'),
      loopBody: occurrence(RecordKinds.Sequence, service, '{\n      const task:'),
      continued: occurrence(RecordKinds.Continue, service, 'continue'),
      switchId,
      join,
      persist,
      guarded: guarded.id,
      saveAwait: occurrence(RecordKinds.Await, service, 'await this.repository.saveAll'),
      saveCall: occurrence(RecordKinds.CallSite, service, 'this.repository.saveAll'),
    };
  }

  public static bind(draft: SirDraft, origin: SourceOrigin): SirDraft {
    const structure = draft.candidate();
    const byId = new Map(structure.records.map((record) => [record.id, record]));
    const span = (path: string, callableName: string) => {
      const spans = structure.records.flatMap((record) =>
        record.kind === RecordKinds.Callable && record.callableName === callableName
          ? record.evidenceIds.flatMap((id) => {
              const evidence = byId.get(id);
              return evidence?.kind === RecordKinds.SourceSpan && evidence.path === path
                ? [evidence]
                : [];
            })
          : [],
      );
      const evidence = spans[0];
      if (evidence === undefined || spans.length !== 1)
        throw new Error(`Missing unique TaskBoard callable evidence for ${callableName}.`);
      return {
        path,
        range: {
          kind: 'columns' as const,
          startLine: evidence.startLine,
          startColumn: evidence.startColumn ?? 1,
          endLine: evidence.endLine,
          endColumn: evidence.endColumn ?? 1,
        },
      };
    };
    const patch = span(this.handler, 'PATCH');
    const system = { kind: 'finding', id: 'taskboard' } as const;
    const areas = [
      {
        id: 'frontend',
        name: 'Frontend',
        purpose: 'Show tasks and submit changes from the browser.',
        evidence: span('src/TaskBoard.tsx', 'TaskBoard'),
      },
      {
        id: 'backend',
        name: 'Backend',
        purpose: 'Validate and apply task operations.',
        evidence: patch,
      },
      {
        id: 'authentication',
        name: 'Authentication',
        purpose: 'Resolve a request session.',
        evidence: span('src/auth.ts', 'resolveSession'),
      },
      {
        id: 'database',
        name: 'Database',
        purpose: 'Store project task state.',
        evidence: span('src/database.ts', 'saveAll'),
      },
    ] as const;
    const digest = CanonicalIdentity.sha256(
      CanonicalIdentity.serialize(
        this.files().map(({ path, bytes }) => [path, CanonicalIdentity.sha256(bytes)]),
      ),
    );
    const result = new SemanticBindingService({
      origin,
      structure,
      source: { read: (_origin, path) => this.read(path) },
      producer: {
        id: 'taskboard-checked-findings',
        producer: 'codex',
        producerVersion: 'controlled-taskboard',
        inputSha256: digest,
        startedAt: '2026-12-05T00:00:00Z',
      },
    }).bind({
      runId: 'taskboard-checked-findings',
      version: SEMANTIC_FINDINGS_VERSION,
      federationSha256: structure.ontology.federationSha256,
      ontologySelection: [{ module: 'software', applicability: 'applicable', evidence: [patch] }],
      findings: [
        {
          id: 'taskboard',
          kind: 'system-purpose',
          name: 'TaskBoard',
          purpose: 'Manage project tasks.',
          basis: 'inferred',
          evidence: [patch, areas[0].evidence],
        },
        ...areas.map(({ evidence, ...area }) => ({
          ...area,
          kind: 'responsibility' as const,
          scope: system,
          basis: 'inferred' as const,
          evidence: [evidence],
          members: [
            { role: 'participant' as const, anchor: { ...evidence, kind: 'callable' as const } },
          ],
        })),
        {
          id: 'apply-operations',
          kind: 'capability',
          name: 'Apply task operations',
          purpose: 'Check the request and apply supported operations to project tasks.',
          basis: 'source-supported',
          evidence: [patch, areas[0].evidence],
          exposedBy: { kind: 'finding', id: 'backend' },
          entries: [{ kind: 'callable', ...patch }],
          implementations: [
            { kind: 'callable', ...patch },
            { kind: 'callable', ...areas[0].evidence },
          ],
        },
      ],
    });
    const bound = result.draft.candidate().records;
    for (const name of [...areas.map(({ name }) => name), 'Apply task operations']) {
      if (!bound.some(({ descriptiveName }) => descriptiveName === name))
        throw new Error(`TaskBoard finding was withheld for ${name}.`);
    }
    return result.draft;
  }
}
