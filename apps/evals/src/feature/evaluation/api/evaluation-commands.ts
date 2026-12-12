import { z } from 'zod';
import { RunEvaluation } from '../application/run-evaluation';
import type {
  EvaluationEngine,
  EvaluationFeature,
  ResolvedVariant,
} from '../application/contracts';
import type { RunStore } from '../application/run-store';
import { Fingerprint } from '../domain/fingerprint';
import { limitsSchema, Profile, profileName, qualityPolicy } from '../domain/model';
import { ExecutionPlan, profiles } from '../domain/planning';
import type { DatasetRegistry } from '../infrastructure/dataset-registry';
import type { Provenance } from '../infrastructure/provenance';
import { SafeFiles } from '../../../infrastructure/safe-files';
import type { EvaluationArguments } from './arguments';

const profileConfiguration = z.strictObject({
  version: z.literal(1),
  profiles: z.partialRecord(
    profileName,
    z.strictObject({
      limits: limitsSchema.partial().optional(),
      policy: qualityPolicy.optional(),
    }),
  ),
});

interface Variants<Settings> {
  load(
    config: string | undefined,
    names: readonly string[],
    mode?: string,
  ): Promise<ResolvedVariant<Settings>[]>;
  validate(config: string | undefined): Promise<void>;
}

type EvaluationCommandDependencies<Input, Truth, Settings, Output> = {
  readonly appRoot: string;
  readonly artifacts: string;
  readonly engine: EvaluationEngine;
  readonly registry: DatasetRegistry<Input, Truth>;
  readonly store: RunStore;
  readonly feature: EvaluationFeature<Input, Truth, Settings, Output>;
  readonly variants: Variants<Settings>;
  readonly provenance: Provenance;
  readonly allowLive: boolean;
  readonly beforeLive: (variants: readonly ResolvedVariant<Settings>[]) => void;
  readonly log: (message: string) => void;
};

/** Applies one command to whichever feature the composition root registered. */
export class EvaluationCommands<Input, Truth, Settings, Output> {
  readonly #deps: EvaluationCommandDependencies<Input, Truth, Settings, Output>;

  public constructor(deps: EvaluationCommandDependencies<Input, Truth, Settings, Output>) {
    this.#deps = deps;
  }

  public async execute(args: EvaluationArguments, signal: AbortSignal): Promise<number> {
    const deps = this.#deps;
    const entries = await deps.registry.discover();
    if (
      args.selection.capability !== undefined &&
      !deps.feature.capabilities.has(args.selection.capability)
    )
      throw new Error(`Unknown capability ${args.selection.capability}.`);
    const configured =
      args.profileFile === undefined
        ? {}
        : profileConfiguration.parse(await SafeFiles.json(deps.appRoot, args.profileFile)).profiles;
    const profile = args.selection.profile ?? Profile.Regression;
    if (args.command === 'validate') {
      await deps.variants.validate(args.variantFile);
      for (const definition of Object.values(configured)) {
        if (definition?.policy === undefined) continue;
        for (const entry of entries)
          deps.registry.validatePolicy(definition.policy, entry.manifest.assertions);
      }
      deps.log(
        `Validated ${entries.length} ${deps.feature.id} case(s).${entries.length === 0 ? ' The registry is empty.' : ''}`,
      );
      return 0;
    }
    if (args.command === 'list') {
      const selected = ExecutionPlan.select(
        entries.map(({ manifest }) => manifest),
        args.selection,
      );
      deps.log(
        selected.length === 0
          ? 'No cases were selected.'
          : JSON.stringify(
              selected.map(({ id, tier, classification, capabilities, profiles }) => ({
                id,
                tier,
                classification,
                capabilities,
                profiles,
              })),
              null,
              2,
            ),
      );
      return 0;
    }

    const evaluate = new RunEvaluation(deps.engine, deps.store, deps.feature);
    if (args.command === 'replay') {
      if (args.run === undefined) throw new Error('Replay requires --run RUN_ID.');
      const original = await deps.store.load(args.run);
      const selectedProfile = original.manifest.profile;
      const policy = configured[selectedProfile]?.policy ?? original.manifest.policy;
      const run = await evaluate.replay(
        original,
        entries,
        await deps.provenance.capture(),
        policy,
        signal,
      );
      this.#report(run);
      return RunEvaluation.exitCode(run.manifest, run.results);
    }
    if (args.command !== 'run') throw new Error('Unknown feature command.');

    const selected = ExecutionPlan.select(
      entries.map((entry) => ({ ...entry.manifest, entry })),
      {
        ...args.selection,
        profile,
      },
    ).map(({ entry }) => entry);
    if (selected.length === 0) throw new Error('No cases were selected.');
    const limits = ExecutionPlan.limits(profile, {
      ...configured[profile]?.limits,
      ...args.limits,
    });
    const policy = configured[profile]?.policy ?? profiles[profile].policy;
    for (const entry of selected) deps.registry.validatePolicy(policy, entry.manifest.assertions);
    const variants = await deps.variants.load(args.variantFile, args.variants, args.mode);
    const executions = ExecutionPlan.create(
      selected.map(({ manifest }) => manifest),
      variants,
      limits,
      true,
    );
    const cases = selected.map((entry) => RunEvaluation.caseProvenance(entry));
    deps.log(
      JSON.stringify(
        {
          feature: deps.feature.id,
          profile,
          cases: cases.map(({ id }) => id),
          variants: variants.map(({ id, mode }) => ({ id, mode })),
          plannedExecutions: executions.length,
          limits,
        },
        null,
        2,
      ),
    );
    if (args.dryRun) return 0;
    if (!args.live && !deps.allowLive)
      throw new Error('Live execution requires --live or NARYS_EVAL_ALLOW_LIVE=1.');
    deps.beforeLive(variants);
    const byVariant = new Map(variants.map((variant) => [variant.id, variant]));
    const run = await evaluate.execute({
      descriptor: {
        ...(await deps.provenance.capture()),
        feature: deps.feature.id,
        profile,
        kind: 'live',
        scoringVersion: deps.feature.scoringVersion,
        contract: deps.feature.contract,
        datasetDigest: Fingerprint.json(cases),
        cases,
        policy,
        engine: deps.engine.version,
        variants: variants.map(({ id, mode, provenance }) => ({ id, mode, provenance })),
        executions,
        limits,
      },
      cases: selected,
      policy,
      signal,
      dispatch: (entry, identity, runId, trialSignal) => {
        const variant = byVariant.get(identity.variantId);
        if (variant === undefined) throw new Error('Unknown planned variant.');
        return deps.feature.execute(entry.input, variant.settings, identity, runId, trialSignal);
      },
    });
    this.#report(run);
    return RunEvaluation.exitCode(run.manifest, run.results);
  }

  #report(
    run: Awaited<ReturnType<RunEvaluation<Input, Truth, Settings, Output>['execute']>>,
  ): void {
    this.#deps.log(
      JSON.stringify(
        {
          run: run.manifest.id,
          status: run.manifest.status,
          ...run.summary,
          artifacts: `${this.#deps.artifacts}/runs/${run.manifest.id}`,
          ...(run.manifest.failure === undefined ? {} : { failure: run.manifest.failure }),
        },
        null,
        2,
      ),
    );
  }
}
