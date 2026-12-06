import { z } from 'zod';
import {
  ExtractionMode,
  managedReasoningEfforts,
  PinnedRepositoryInvestigation,
} from '@narys/worker/extraction';
import { SEMANTIC_FINDINGS_VERSION, SemanticFindingsContract } from '@narys/worker/findings';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { sirPins, sirSchemaVersion } from '@narys/semantic-model/domain/generated/sir-pins';
import type { EvaluationFeature, ResolvedVariant } from '../../evaluation/application/contracts';
import { Fingerprint } from '../../evaluation/domain/fingerprint';
import { identifier, digest, type CaseManifest } from '../../evaluation/domain/model';
import { SafeFiles } from '../../evaluation/infrastructure/safe-files';
import type { Secrets } from '../../evaluation/infrastructure/secrets';
import { GroundTruthContract, type GroundTruth } from '../domain/ground-truth';
import { REVIEWED_EQUIVALENTS_FILE } from '../domain/reviewed-equivalents';
import {
  ExtractionAssertion,
  ExtractionScorer,
  extractionMetrics,
} from '../domain/extraction-scorer';
import { extractionOutput, type ExtractionOutput } from '../domain/extraction-output';
import type { ExtractionProvider, ExtractionSettings } from './extraction-provider';
import { SourceFixture } from './source-fixture';

const modelName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/u);
const variant = z.strictObject({
  id: identifier,
  mode: z.enum(ExtractionMode).default(ExtractionMode.Discovery),
  model: modelName.optional(),
  reasoningEffort: z.enum(managedReasoningEfforts).optional(),
  spendLimitCents: z.int().positive().optional(),
  skill: identifier.optional(),
  federationSha256: digest.optional(),
});
const configuration = z.strictObject({ version: z.literal(1), variants: z.array(variant).min(1) });
type ExtractionVariant = z.output<typeof variant>;

/** Registers only extraction-specific input, provider, assertion and variant behavior. */
export class ExtractionFeature implements EvaluationFeature<
  SourceFixture,
  GroundTruth,
  ExtractionSettings,
  ExtractionOutput
> {
  readonly id = 'extraction';
  readonly modes = new Set<string>(Object.values(ExtractionMode));
  readonly assertions = new Set<string>(Object.values(ExtractionAssertion));
  readonly capabilities = new Set([
    ...this.assertions,
    'grounding',
    'atomic-semantics',
    'behavior',
    'relationships',
    'framework-semantics',
    'workflows',
    'repository-understanding',
  ]);
  readonly metrics = extractionMetrics;
  readonly scoringVersion = '2';
  readonly contract = [
    SEMANTIC_FINDINGS_VERSION,
    CanonicalIdentity.sha256(CanonicalIdentity.jsonBytes(SemanticFindingsContract.jsonSchema())),
    sirSchemaVersion,
    sirPins.federationSha256,
    sirPins.coreMappingSha256,
    sirPins.extensionRegistrySha256,
  ].join('/');

  constructor(
    private readonly provider: ExtractionProvider,
    private readonly secrets: Secrets,
  ) {}

  async loadCase(manifest: CaseManifest, directory: string, value: unknown) {
    if (!manifest.assertions.includes(ExtractionAssertion.Contract))
      throw new Error('Every extraction case must assess the production contract.');
    const entries = await SafeFiles.entries(directory);
    const [input, reviewed] = await Promise.all([
      SourceFixture.load(directory, manifest.input, this.secrets),
      entries.some(({ name }) => name === REVIEWED_EQUIVALENTS_FILE)
        ? SafeFiles.json(directory, REVIEWED_EQUIVALENTS_FILE)
        : undefined,
    ]);
    const truth = GroundTruthContract.parse(value, reviewed);
    truth.reviewedEquivalents?.verifyIdentity(input.digest, Fingerprint.json(value));
    return {
      input,
      truth,
      fixture: input.digest,
      truthVersion: truth.version,
      ...(reviewed === undefined ? {} : { scoringInputsDigest: Fingerprint.json(reviewed) }),
    };
  }

  execute(...args: Parameters<ExtractionProvider['execute']>) {
    return this.provider.execute(...args);
  }

  readOutput(value: unknown): ExtractionOutput {
    return extractionOutput.parse(value);
  }

  assess(
    entry: { readonly manifest: CaseManifest; readonly truth: GroundTruth },
    _mode: string,
    output: ExtractionOutput,
  ) {
    return new ExtractionScorer().assess(entry.manifest, entry.truth, output);
  }
}

/** Resolves declarative variants against the pinned worker release and configured model. */
export class ExtractionVariants {
  constructor(
    private readonly appRoot: string,
    private readonly workerRoot: string,
    private readonly workerDefaults: { readonly model?: string; readonly spendLimitCents?: number },
    private readonly secrets: Secrets,
  ) {}

  async load(
    config: string | undefined,
    names: readonly string[],
    mode?: string,
  ): Promise<ResolvedVariant<ExtractionSettings>[]> {
    const byId = await this.definitions(config);
    return Promise.all(
      (names.length === 0 ? ['baseline'] : names).map(async (name) => {
        const entry = byId.get(name);
        if (entry === undefined) throw new Error(`Unknown extraction variant ${name}.`);
        return this.resolve(entry, mode);
      }),
    );
  }

  async validate(config: string | undefined): Promise<void> {
    await this.definitions(config);
  }

  private async definitions(config: string | undefined) {
    const variants =
      config === undefined
        ? [variant.parse({ id: 'baseline' })]
        : configuration.parse(await SafeFiles.json(this.appRoot, config)).variants;
    const byId = new Map(variants.map((entry) => [entry.id, entry]));
    if (byId.size !== variants.length) throw new Error('Duplicate extraction variant identifier.');
    for (const entry of variants) this.checkRelease(entry);
    return byId;
  }

  private checkRelease(entry: ExtractionVariant): void {
    if (entry.federationSha256 !== undefined && entry.federationSha256 !== sirPins.federationSha256)
      throw new Error(`Variant ${entry.id} requests a different pinned federation.`);
  }

  private async resolve(
    entry: ExtractionVariant,
    modeOverride?: string,
  ): Promise<ResolvedVariant<ExtractionSettings>> {
    const model = modelName.safeParse(entry.model ?? this.workerDefaults.model);
    const spend = z
      .int()
      .positive()
      .safeParse(entry.spendLimitCents ?? this.workerDefaults.spendLimitCents);
    if (!model.success || !spend.success)
      throw new Error(`Variant ${entry.id} needs a worker model and per-session spend limit.`);
    const spendLimitCents = spend.data;
    const mode = z.enum(ExtractionMode).parse(modeOverride ?? entry.mode);
    const directory =
      entry.skill === undefined
        ? await SafeFiles.directory(this.workerRoot, '.agents/skills/extract-semantic-model')
        : await SafeFiles.directory(this.appRoot, `skills/${entry.skill}`);
    const skill = new Map(
      await Promise.all(
        PinnedRepositoryInvestigation.skillFiles.map(
          async (path) => [path, await SafeFiles.read(directory, path)] as const,
        ),
      ),
    );
    for (const bytes of skill.values()) {
      if (this.secrets.text(bytes.toString('utf8')) !== bytes.toString('utf8'))
        throw new Error('Extraction skill resources contain recognizable credential material.');
    }
    const skillDigest = CanonicalIdentity.sha256(
      CanonicalIdentity.serialize(
        [...skill].map(([path, bytes]) => [path, CanonicalIdentity.sha256(bytes)]),
        'preserve',
      ),
    );
    const settings = {
      model: model.data,
      spendLimitCents,
      skill,
      ...(entry.reasoningEffort === undefined ? {} : { reasoningEffort: entry.reasoningEffort }),
    };
    return {
      id: entry.id,
      mode,
      sessionLimit: 1,
      modelCentsLimit: spendLimitCents,
      settings,
      provenance: {
        model: settings.model,
        reasoningEffort: settings.reasoningEffort ?? null,
        spendLimitCents,
        skillDigest,
        ontology: sirPins,
        sirSchemaVersion,
        findingsVersion: SEMANTIC_FINDINGS_VERSION,
        agent: { environment: 'openai_hosted', network: 'disabled', multiAgent: false },
      },
    };
  }
}
