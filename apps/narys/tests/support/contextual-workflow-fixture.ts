import { WorkHandoffFixture } from './work-handoff-fixture';

const { path } = WorkHandoffFixture;
const anchor = (startLine: number, endLine = startLine) => ({
  path,
  range: { kind: 'lines' as const, startLine, endLine },
});

/** Supplies pinned source and authored assertions for the contextual workflow regression. */
export class ContextualWorkflowFixture {
  static source(): string {
    return [
      'interface Storage { save(): string; }',
      'class Disk implements Storage { save() { return "disk"; } }',
      'class Memory implements Storage { save() { return "memory"; } }',
      'class Command {',
      '  constructor(private readonly deps: { readonly storage: Storage }) {}',
      '  run() { return this.persist(); }',
      '  private persist() { return this.deps.storage.save(); }',
      '}',
      'async function diskServices() {',
      '  const writer = new Disk();',
      '  return { command: new Command({ storage: writer }) };',
      '}',
      'async function memoryServices() { return { command: new Command({ storage: new Memory() }) }; }',
      'export async function write() {',
      '  const services = await diskServices();',
      '  return services.command.run();',
      '}',
      'export async function simulate() {',
      '  const services = await memoryServices();',
      '  return services.command.run();',
      '}',
    ].join('\n');
  }

  static step = (id: string, name: string, line: number) => ({
    id,
    name,
    participant: {
      kind: 'source',
      anchor: { ...anchor(line), kind: 'callable', qualifiedSymbol: name },
    },
    occurrence: anchor(line),
  });

  static findings(implementation: string, line: number) {
    const { step } = ContextualWorkflowFixture;
    return [
      {
        kind: 'system-purpose',
        id: 'system',
        name: 'Storage commands',
        purpose: 'Write or simulate a value through the entry factory.',
        basis: 'inferred',
        evidence: [anchor(14, 21)],
      },
      {
        kind: 'workflow',
        id: 'save',
        name: 'Write',
        objective: 'Persist a value.',
        basis: 'inferred',
        evidence: [anchor(14), anchor(7), anchor(line)],
        entries: ['write'],
        steps: [
          step('write', 'write', 14),
          step('persist', 'Command.persist', 7),
          step('save', implementation, line),
        ],
        transitions: [
          {
            from: 'write',
            to: 'persist',
            basis: 'source-supported',
            evidence: [anchor(16)],
            progression: { kind: 'invocation', witness: { ...anchor(16), kind: 'invocation' } },
          },
          {
            from: 'persist',
            to: 'save',
            basis: 'source-supported',
            evidence: [anchor(7)],
            progression: { kind: 'invocation', witness: { ...anchor(7), kind: 'invocation' } },
          },
        ],
      },
    ];
  }
}
