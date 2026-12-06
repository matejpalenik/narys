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
