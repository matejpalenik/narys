import { Fingerprint } from './fingerprint';
import {
  type CaseManifest,
  Classification,
  type ExecutionIdentity,
  type Limits,
  limitsSchema,
  Profile,
  type ProfileName,
  type QualityPolicy,
  qualityPolicy,
} from './model';

interface ProfileDefinition {
  readonly limits: Limits;
  readonly policy: QualityPolicy;
}

const minute = 60_000;
const policy = qualityPolicy.parse({});
export const profiles: Readonly<Record<ProfileName, ProfileDefinition>> = {
  [Profile.Smoke]: {
    limits: {
      repetitions: 1,
      concurrency: 1,
      executionMs: 10 * minute,
      runMs: 20 * minute,
      maxExecutions: 8,
      maxSessions: 8,
    },
    policy,
  },
  [Profile.Regression]: {
    limits: {
      repetitions: 3,
      concurrency: 2,
      executionMs: 20 * minute,
      runMs: 60 * minute,
      maxExecutions: 60,
      maxSessions: 60,
    },
    policy,
  },
  [Profile.Full]: {
    limits: {
      repetitions: 5,
      concurrency: 2,
      executionMs: 30 * minute,
      runMs: 120 * minute,
      maxExecutions: 200,
      maxSessions: 200,
    },
    policy,
  },
  [Profile.Benchmark]: {
    limits: {
      repetitions: 5,
      concurrency: 1,
      executionMs: 60 * minute,
      runMs: 300 * minute,
      maxExecutions: 50,
      maxSessions: 50,
    },
    policy,
  },
};

type Selectable = Pick<CaseManifest, 'id' | 'classification' | 'tier'> & {
  readonly profiles: readonly ProfileName[];
  readonly capabilities: readonly string[];
};
export interface Selection {
  readonly profile?: ProfileName;
  readonly id?: string;
  readonly tier?: number;
  readonly capability?: string;
  readonly classification?: Selectable['classification'];
}

export interface VariantIdentity {
  readonly id: string;
  readonly mode: string;
  readonly sessionLimit: number;
  readonly modelCentsLimit?: number;
}

/** Selects metadata and binds every independent call to a case, variant, mode and repetition. */
export class ExecutionPlan {
  public static select<Case extends Selectable>(
    cases: readonly Case[],
    selection: Selection,
  ): Case[] {
    const classifications =
      selection.classification === undefined
        ? [
            Classification.Development,
            Classification.Regression,
            ...(selection.id === undefined ? [] : [Classification.Validation]),
          ]
        : [selection.classification];
    return cases.filter(
      (entry) =>
        classifications.includes(entry.classification) &&
        (selection.profile === undefined || entry.profiles.includes(selection.profile)) &&
        (selection.id === undefined || entry.id === selection.id) &&
        (selection.tier === undefined || entry.tier === selection.tier) &&
        (selection.capability === undefined || entry.capabilities.includes(selection.capability)),
    );
  }

  public static limits(
    profile: ProfileName,
    overrides: { readonly [Key in keyof Limits]?: Limits[Key] | undefined },
  ): Limits {
    return limitsSchema.parse({ ...profiles[profile].limits, ...overrides });
  }

  public static create(
    cases: readonly Pick<CaseManifest, 'id' | 'requirements'>[],
    variants: readonly VariantIdentity[],
    limits: Limits,
    reserveRemote: boolean,
  ): ExecutionIdentity[] {
    if (cases.length === 0) throw new Error('No cases were selected.');
    if (variants.length === 0 || new Set(variants.map(({ id }) => id)).size !== variants.length)
      throw new Error('Select one or more distinct variants.');
    const perVariant = cases.length * limits.repetitions;
    if (perVariant * variants.length > limits.maxExecutions)
      throw new Error('Plan exceeds the logical execution limit.');
    if (reserveRemote) ExecutionPlan.#reserve(cases.length * limits.repetitions, variants, limits);
    const plan: ExecutionIdentity[] = [];
    for (const entry of cases) {
      for (const variant of variants) {
        if (!entry.requirements.modes.includes(variant.mode))
          throw new Error(`Case ${entry.id} does not support mode ${variant.mode}.`);
        for (let repetition = 1; repetition <= limits.repetitions; repetition++) {
          const coordinates = {
            caseId: entry.id,
            variantId: variant.id,
            repetition,
            mode: variant.mode,
          };
          plan.push({
            id: Fingerprint.json(coordinates),
            ...coordinates,
          });
        }
      }
    }
    return plan;
  }

  static #reserve(perVariant: number, variants: readonly VariantIdentity[], limits: Limits): void {
    const sessions = variants.reduce(
      (total, variant) => total + variant.sessionLimit * perVariant,
      0,
    );
    if (sessions > limits.maxSessions) throw new Error('Plan exceeds the managed session limit.');
    if (limits.maxModelCents === undefined) return;
    let cents = 0;
    for (const variant of variants) {
      if (variant.modelCentsLimit === undefined)
        throw new Error(`Variant ${variant.id} has no model spend limit for budget reservation.`);
      cents += variant.modelCentsLimit * perVariant;
    }
    if (cents > limits.maxModelCents) throw new Error('Plan exceeds the model spend reservation.');
  }
}
