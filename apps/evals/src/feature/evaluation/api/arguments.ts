import { parseArgs } from 'node:util';
import { z } from 'zod';
import { classification, identifier, limitsSchema, profileName, tier } from '../domain/model';
import type { Selection } from '../domain/planning';

const commands = z.enum(['run', 'list', 'validate', 'replay', 'compare', 'self-test', 'view']);
const options = {
  help: { type: 'boolean', short: 'h' },
  feature: { type: 'string' },
  profile: { type: 'string' },
  case: { type: 'string' },
  tier: { type: 'string' },
  capability: { type: 'string' },
  classification: { type: 'string' },
  variant: { type: 'string', multiple: true },
  variants: { type: 'string' },
  profiles: { type: 'string' },
  mode: { type: 'string' },
  repetitions: { type: 'string' },
  concurrency: { type: 'string' },
  'execution-ms': { type: 'string' },
  'run-ms': { type: 'string' },
  'max-executions': { type: 'string' },
  'max-sessions': { type: 'string' },
  'max-model-cents': { type: 'string' },
  'dry-run': { type: 'boolean' },
  live: { type: 'boolean' },
  run: { type: 'string' },
  baseline: { type: 'string' },
  candidate: { type: 'string' },
  'baseline-variant': { type: 'string' },
  'candidate-variant': { type: 'string' },
  port: { type: 'string' },
  'no-open': { type: 'boolean' },
} as const;

const filterOptions = ['feature', 'profile', 'case', 'tier', 'capability', 'classification'];
const supported = {
  run: [
    ...filterOptions,
    'variant',
    'variants',
    'profiles',
    'mode',
    'repetitions',
    'concurrency',
    'execution-ms',
    'run-ms',
    'max-executions',
    'max-sessions',
    'max-model-cents',
    'dry-run',
    'live',
  ],
  list: filterOptions,
  validate: ['feature', 'variants', 'profiles'],
  replay: ['feature', 'run', 'profiles'],
  compare: ['baseline', 'candidate', 'baseline-variant', 'candidate-variant'],
  'self-test': [],
  view: ['port', 'no-open'],
} satisfies Record<z.output<typeof commands>, readonly string[]>;

const optionalLimits = limitsSchema.partial();

export type EvaluationArguments = {
  readonly command: z.output<typeof commands>;
  readonly selection: Selection;
  readonly limits: z.output<typeof optionalLimits>;
  readonly help: boolean;
  readonly feature: string;
  readonly variants: readonly string[];
  readonly variantFile: string | undefined;
  readonly profileFile: string | undefined;
  readonly mode: string | undefined;
  readonly dryRun: boolean;
  readonly live: boolean;
  readonly run: string | undefined;
  readonly baseline: string | undefined;
  readonly candidate: string | undefined;
  readonly baselineVariant: string | undefined;
  readonly candidateVariant: string | undefined;
  readonly port: number | undefined;
  readonly noOpen: boolean;
};

export class Arguments {
  public static read(args: readonly string[]): EvaluationArguments {
    const { values, positionals } = parseArgs({
      args: args.filter((argument, index) => argument !== '--' || index > 1),
      options,
      allowPositionals: true,
      strict: true,
    });
    const parsed = commands.safeParse(positionals[0] ?? 'run');
    if (!parsed.success || positionals.length > 1)
      throw new Error('Unknown evaluation command. Use pnpm eval --help.');
    const command = parsed.data;
    const allowed = new Set(supported[command]);
    for (const key of Object.keys(values)) {
      if (key !== 'help' && !allowed.has(key))
        throw new Error(`--${key} is unavailable for ${command}.`);
    }
    const selection: Selection = {
      ...(values.profile === undefined ? {} : { profile: profileName.parse(values.profile) }),
      ...(values.case === undefined ? {} : { id: identifier.parse(values.case) }),
      ...(values.tier === undefined ? {} : { tier: tier.parse(Arguments.#integer(values.tier)) }),
      ...(values.capability === undefined
        ? {}
        : { capability: identifier.parse(values.capability) }),
      ...(values.classification === undefined
        ? {}
        : { classification: classification.parse(values.classification) }),
    };
    const limits = optionalLimits.parse(
      Object.fromEntries(
        [
          ['repetitions', values.repetitions],
          ['concurrency', values.concurrency],
          ['executionMs', values['execution-ms']],
          ['runMs', values['run-ms']],
          ['maxExecutions', values['max-executions']],
          ['maxSessions', values['max-sessions']],
          ['maxModelCents', values['max-model-cents']],
        ].flatMap(([key, value]) =>
          key === undefined || value === undefined ? [] : [[key, Arguments.#integer(value)]],
        ),
      ),
    );
    const port =
      values.port === undefined
        ? undefined
        : z.int().min(1).max(65_535).parse(Arguments.#integer(values.port));
    return {
      command,
      selection,
      limits,
      help: values.help === true,
      feature: identifier.parse(values.feature ?? 'extraction'),
      variants: (values.variant ?? []).map((name) => identifier.parse(name)),
      variantFile: values.variants,
      profileFile: values.profiles,
      mode: values.mode,
      dryRun: values['dry-run'] === true,
      live: values.live === true,
      run: values.run,
      baseline: values.baseline,
      candidate: values.candidate,
      baselineVariant: values['baseline-variant'],
      candidateVariant: values['candidate-variant'],
      port,
      noOpen: values['no-open'] === true,
    };
  }

  static #integer(text: string): number {
    if (!/^\d+$/u.test(text))
      throw new Error('Expected a positive whole number for an evaluation limit or tier.');
    return Number(text);
  }
}

export const help = `Narys evaluation harness

pnpm eval [--profile smoke|regression|full|benchmark] [--dry-run | --live]
pnpm eval:smoke | eval:regression | eval:full | eval:benchmark [run options]
pnpm eval:list [filters]
pnpm eval:validate [--variants FILE] [--profiles FILE]
pnpm eval:replay --run RUN_ID [--profiles FILE]
pnpm eval:compare --baseline RUN_ID --candidate RUN_ID
                  [--baseline-variant ID] [--candidate-variant ID]
pnpm eval:self-test
pnpm eval:view [--port PORT] [--no-open]

Filters
  --feature ID   --case ID   --tier 1..7   --capability ID
  --classification ${classification.options.join('|')}
  --profile smoke|regression|full|benchmark

Run options
  --variant ID (repeatable)   --variants FILE   --profiles FILE
  --mode discovery|production
  --repetitions N   --concurrency N   --execution-ms N   --run-ms N
  --max-executions N   --max-sessions N   --max-model-cents N

Default profile is regression. Holdout requires --classification holdout.
Validation requires --classification validation or an exact --case ID.
Local configuration paths are relative to apps/evals. Use --live to authorize hosted execution.
Exit codes 0 success, 1 quality failure, 2 configuration or execution failure, 130 cancelled.`;
