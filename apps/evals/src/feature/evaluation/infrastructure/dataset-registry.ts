import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { Fingerprint } from '../domain/fingerprint';
import type { EvaluationCase, EvaluationFeature } from '../application/contracts';
import { caseManifest, runMetrics, type CaseManifest, type QualityPolicy } from '../domain/model';
import { SafeFiles } from '../../../infrastructure/safe-files';

/** Discovers explicit manifests in path order without walking registered fixture trees. */
export class DatasetRegistry<Input, GroundTruth> {
  readonly #root: string;
  readonly #feature: Pick<
    EvaluationFeature<Input, GroundTruth, never, never>,
    'id' | 'capabilities' | 'assertions' | 'metrics' | 'modes' | 'loadCase'
  >;

  public constructor(
    root: string,
    feature: Pick<
      EvaluationFeature<Input, GroundTruth, never, never>,
      'id' | 'capabilities' | 'assertions' | 'metrics' | 'modes' | 'loadCase'
    >,
  ) {
    this.#root = root;
    this.#feature = feature;
  }

  public async discover(): Promise<readonly EvaluationCase<Input, GroundTruth>[]> {
    if (!(await lstat(this.#root)).isDirectory())
      throw new Error('Dataset root must be a real directory.');
    const paths = await this.#manifests(this.#root, '');
    const found = new Map<string, EvaluationCase<Input, GroundTruth>>();
    for (const path of paths) {
      const label = path === '' ? 'manifest.json' : `${path}/manifest.json`;
      const directory = path === '' ? this.#root : await SafeFiles.directory(this.#root, path);
      try {
        const manifest = caseManifest.parse(await SafeFiles.json(directory, 'manifest.json'));
        this.#validate(manifest);
        if (found.has(manifest.id)) throw new Error(`Duplicate case ${manifest.id}.`);
        const truth = await SafeFiles.json(directory, manifest.groundTruth);
        const { scoringInputsDigest, ...loaded } = await this.#feature.loadCase(
          manifest,
          directory,
          truth,
        );
        const truthDigest = Fingerprint.json(truth);
        const fingerprint = Fingerprint.json({
          manifest,
          fixture: loaded.fixture,
          truthDigest,
          ...(scoringInputsDigest === undefined ? {} : { scoringInputsDigest }),
        });
        found.set(manifest.id, { manifest, ...loaded, fingerprint, truthDigest });
      } catch (error) {
        throw new Error(
          `Invalid case at ${label}. ${error instanceof Error ? error.message : 'Invalid input'}`,
          { cause: error },
        );
      }
    }
    return [...found.values()];
  }

  async #manifests(root: string, prefix: string): Promise<string[]> {
    const files = await SafeFiles.entries(root);
    for (const entry of files) {
      if (entry.isSymbolicLink())
        throw new Error(`Symbolic link in dataset: ${prefix}${entry.name}.`);
    }
    if (files.some(({ name }) => name === 'manifest.json')) return [prefix];
    const found: string[] = [];
    for (const entry of files) {
      if (!entry.isDirectory()) continue;
      const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      SafeFiles.segments(path);
      found.push(...(await this.#manifests(join(root, entry.name), path)));
    }
    return found;
  }

  #validate(manifest: CaseManifest): void {
    if (manifest.feature !== this.#feature.id)
      throw new Error(`Expected feature ${this.#feature.id}.`);
    this.#members(manifest.capabilities, this.#feature.capabilities, 'capability');
    this.#members(manifest.assertions, this.#feature.assertions, 'assertion');
    this.#members(manifest.requirements.modes, this.#feature.modes, 'mode');
    this.#members(manifest.critical, new Set(manifest.assertions), 'critical assertion');
    if (new Set(manifest.profiles).size !== manifest.profiles.length)
      throw new Error('Duplicate case profile.');
    if (manifest.policy !== undefined) this.validatePolicy(manifest.policy, manifest.assertions);
  }

  public validatePolicy(policy: QualityPolicy, assertions: readonly string[]): void {
    this.#members(policy.requireConclusive, new Set(assertions), 'required conclusive assertion');
    this.#members(
      Object.keys(policy.minimumMetrics),
      new Set([...this.#feature.metrics, ...runMetrics]),
      'quality metric',
    );
  }

  #members(values: readonly string[], allowed: ReadonlySet<string>, label: string): void {
    if (new Set(values).size !== values.length) throw new Error(`Duplicate ${label}.`);
    for (const value of values) {
      if (!allowed.has(value)) throw new Error(`Unknown or inapplicable ${label} ${value}.`);
    }
  }
}
