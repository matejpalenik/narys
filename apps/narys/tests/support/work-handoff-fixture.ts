import type { Snapshot } from '@narys/semantic-model';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import { SemanticBindingService } from '../../../worker/src/feature/semantic-model/application/semantic-binding';
import { SemanticFindingsContract } from '../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';
import { TypeScriptSqlHandoffs } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sql-handoffs';

const path = 'queue.ts';
const anchor = (startLine: number, endLine = startLine) => ({
  path,
  range: { kind: 'lines' as const, startLine, endLine },
});
const source = (kind: 'invocation' | 'callable', first: number, last = first) => ({
  kind: 'source',
  anchor: { ...anchor(first, last), kind },
});

export class WorkHandoffFixture {
  static readonly path = path;
  static readonly claim =
    "UPDATE jobs SET status = 'running' WHERE id = (SELECT id FROM jobs WHERE kind = 'index' AND status = 'queued') RETURNING id";

  /** Reconciles authored findings through the same source-first binding service as the worker. */
  static bind(input: {
    readonly origin: SourceOrigin;
    readonly structure: Snapshot;
    readonly bytes: Uint8Array;
    readonly findings: readonly unknown[];
    readonly background: boolean;
    readonly startedAt: string;
  }) {
    const { origin, structure, bytes, findings, background, startedAt } = input;
    const identity = {
      runId: 'offline/workflow',
      federationSha256: structure.ontology.federationSha256,
    };
    const raw = Buffer.from(
      JSON.stringify({
        ...identity,
        version: 'narys-semantic-findings/v1',
        ontologySelection: [
          { module: 'software', applicability: 'applicable', evidence: [anchor(1)] },
          ...(background
            ? [
                {
                  module: 'background_work_and_events',
                  applicability: 'applicable',
                  evidence: [anchor(2)],
                },
              ]
            : []),
        ],
        findings,
      }),
    );
    const pinned = {
      read: (_origin: SourceOrigin, name: string) => (name === path ? bytes : undefined),
    };
    return new SemanticBindingService({
      origin,
      structure,
      source: pinned,
      workflowEvidence: new TypeScriptSqlHandoffs(origin, pinned),
      producer: {
        id: 'offline-workflow',
        producer: 'codex',
        producerVersion: 'fixture',
        startedAt,
        inputSha256: CanonicalIdentity.sha256(raw),
      },
    }).bind(SemanticFindingsContract.decode(raw, identity));
  }

  static source(query = this.claim, argument = 'claimed.id'): string {
    return [
      'const schema = "CREATE TABLE jobs (id TEXT PRIMARY KEY, kind TEXT, status TEXT)";',
      "function enqueue(db: { run(sql: string, id: string): void }, id: string) { db.run(\"INSERT INTO jobs (id, kind, status) VALUES (?, 'index', 'queued')\", id); }",
      'function consume(db: { get(sql: string): {id: string} | undefined }) {',
      `  const claimed = db.get(${JSON.stringify(query)});`,
      `  if (claimed) dispatch(${argument});`,
      '}',
      'function dispatch(id: string) { return id; }',
    ].join('\n');
  }

  static findings() {
    const evidence = [anchor(2), anchor(4), anchor(5)];
    return [
      {
        kind: 'qualified-relationship',
        id: 'handoff',
        basis: 'inferred',
        evidence,
        relationship: {
          kind: 'static-work-handoff',
          producer: source('callable', 2),
          consumer: source('callable', 3, 6),
          work: anchor(2),
          mediator: anchor(1),
          write: anchor(2),
          claim: anchor(4),
          dispatch: anchor(5),
          correlation: [{ producer: anchor(2), consumer: anchor(4) }],
          eligibility: [anchor(4)],
        },
      },
      {
        kind: 'workflow',
        id: 'work',
        name: 'Run a queued job',
        objective: 'Dispatch eligible work.',
        basis: 'inferred',
        evidence,
        entries: ['queue'],
        steps: [
          { id: 'queue', name: 'Queue', participant: source('callable', 2), occurrence: anchor(2) },
          {
            id: 'claim',
            name: 'Claim',
            participant: source('invocation', 4),
            occurrence: anchor(4),
          },
        ],
        transitions: [
          {
            from: 'queue',
            to: 'claim',
            progression: { kind: 'handoff', witness: { kind: 'finding', id: 'handoff' } },
            basis: 'inferred',
            evidence,
            conditions: [anchor(4), anchor(5)],
          },
        ],
      },
    ];
  }
}
