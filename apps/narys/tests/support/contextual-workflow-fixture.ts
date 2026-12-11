import type {
  FindingEvidenceAnchor,
  SemanticFinding,
} from '../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';
import { WorkHandoffFixture } from './work-handoff-fixture';

const { path } = WorkHandoffFixture;
type WorkflowFinding = Extract<SemanticFinding, { kind: 'workflow' }>;

/** Supplies pinned source and authored assertions for the contextual workflow regression. */
export class ContextualWorkflowFixture {
  private constructor() {}

  public static source(): string {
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

  public static step(
    this: void,
    id: string,
    name: string,
    line: number,
  ): WorkflowFinding['steps'][number] {
    return {
      id,
      name,
      participant: {
        kind: 'source',
        anchor: {
          ...ContextualWorkflowFixture.#anchor(line),
          kind: 'callable',
          qualifiedSymbol: name,
        },
      },
      occurrence: ContextualWorkflowFixture.#anchor(line),
    };
  }

  public static findings(
    implementation: string,
    line: number,
  ): readonly Extract<SemanticFinding, { kind: 'system-purpose' | 'workflow' }>[] {
    const { step } = ContextualWorkflowFixture;
    return [
      {
        kind: 'system-purpose',
        id: 'system',
        name: 'Storage commands',
        purpose: 'Write or simulate a value through the entry factory.',
        basis: 'inferred',
        evidence: [this.#anchor(14, 21)],
      },
      {
        kind: 'workflow',
        id: 'save',
        name: 'Write',
        objective: 'Persist a value.',
        basis: 'inferred',
        evidence: [this.#anchor(14), this.#anchor(7), this.#anchor(line)],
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
            evidence: [this.#anchor(16)],
            progression: {
              kind: 'invocation',
              witness: { ...this.#anchor(16), kind: 'invocation' },
            },
          },
          {
            from: 'persist',
            to: 'save',
            basis: 'source-supported',
            evidence: [this.#anchor(7)],
            progression: {
              kind: 'invocation',
              witness: { ...this.#anchor(7), kind: 'invocation' },
            },
          },
        ],
      },
    ];
  }
  static #anchor(startLine: number, endLine = startLine): FindingEvidenceAnchor {
    return { path, range: { kind: 'lines', startLine, endLine } };
  }
}
