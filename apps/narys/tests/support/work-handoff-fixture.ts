import type { Snapshot } from '@narys/semantic-model';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import {
  type SemanticBindingResult,
  SemanticBindingService,
} from '../../../worker/src/feature/semantic-model/application/semantic-binding';
import {
  type FindingEvidenceAnchor,
  type FindingReference,
  type SemanticFinding,
  SemanticFindingsContract,
} from '../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';
import { TypeScriptSqlHandoffs } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sql-handoffs';

const path = 'queue.ts';
export class WorkHandoffFixture {
  public static readonly path: typeof path = path;
  public static readonly claim =
    "UPDATE jobs SET status = 'running' WHERE id = (SELECT id FROM jobs WHERE kind = 'index' AND status = 'queued') RETURNING id" as const;

  private constructor() {}

  /** Reconciles authored findings through the same source-first binding service as the worker. */
  public static bind(input: {
    readonly origin: SourceOrigin;
    readonly structure: Snapshot;
    readonly bytes: Uint8Array;
    readonly findings: readonly unknown[];
    readonly background: boolean;
    readonly startedAt: string;
  }): SemanticBindingResult {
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
          { module: 'software', applicability: 'applicable', evidence: [this.#anchor(1)] },
          ...(background
            ? [
                {
                  module: 'background_work_and_events',
                  applicability: 'applicable',
                  evidence: [this.#anchor(2)],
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

  public static source(query: string = this.claim, argument: string = 'claimed.id'): string {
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

  public static findings(): readonly Extract<
    SemanticFinding,
    { kind: 'qualified-relationship' | 'workflow' }
  >[] {
    const evidence = [this.#anchor(2), this.#anchor(4), this.#anchor(5)];
    return [
      {
        kind: 'qualified-relationship',
        id: 'handoff',
        basis: 'inferred',
        evidence,
        relationship: {
          kind: 'static-work-handoff',
          producer: this.#reference('callable', 2),
          consumer: this.#reference('callable', 3, 6),
          work: this.#anchor(2),
          mediator: this.#anchor(1),
          write: this.#anchor(2),
          claim: this.#anchor(4),
          dispatch: this.#anchor(5),
          correlation: [{ producer: this.#anchor(2), consumer: this.#anchor(4) }],
          eligibility: [this.#anchor(4)],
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
          {
            id: 'queue',
            name: 'Queue',
            participant: this.#reference('callable', 2),
            occurrence: this.#anchor(2),
          },
          {
            id: 'claim',
            name: 'Claim',
            participant: this.#reference('invocation', 4),
            occurrence: this.#anchor(4),
          },
        ],
        transitions: [
          {
            from: 'queue',
            to: 'claim',
            progression: { kind: 'handoff', witness: { kind: 'finding', id: 'handoff' } },
            basis: 'inferred',
            evidence,
            conditions: [this.#anchor(4), this.#anchor(5)],
          },
        ],
      },
    ];
  }
  static #anchor(startLine: number, endLine = startLine): FindingEvidenceAnchor {
    return { path, range: { kind: 'lines', startLine, endLine } };
  }

  static #reference(
    kind: 'invocation' | 'callable',
    first: number,
    last = first,
  ): FindingReference {
    return { kind: 'source', anchor: { ...this.#anchor(first, last), kind } };
  }
}
