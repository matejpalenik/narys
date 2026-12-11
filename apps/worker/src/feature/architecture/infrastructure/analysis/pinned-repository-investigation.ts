import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sirPins } from '@narys/semantic-model/domain/generated/sir-pins';
import type { InvestigationOntology } from '../../../semantic-model/index';
import type { PinnedSourceCodeRepositorySource } from '@narys/shared/architecture';
import type {
  InvestigationPreparation,
  RepositoryInvestigation,
} from '../../application/repository-investigation';
import {
  RepositoryAnalysisPolicy,
  RepositoryAnalysisPolicyKind,
} from './repository-analysis-policy';
import { SemanticInvestigationPackage } from './semantic-investigation-package';

/** Applies the pinned repository policy and packages exact authorized source for discovery. */
export class PinnedRepositoryInvestigation implements RepositoryInvestigation {
  readonly #root: string;
  readonly #source: PinnedSourceCodeRepositorySource;
  readonly #release: InvestigationOntology;
  readonly #skillOverride: ReadonlyMap<string, Uint8Array> | undefined;

  public constructor(
    root: string,
    source: PinnedSourceCodeRepositorySource,
    release: InvestigationOntology,
    skillOverride?: ReadonlyMap<string, Uint8Array>,
  ) {
    this.#root = root;
    this.#source = source;
    this.#release = release;
    this.#skillOverride = skillOverride;
  }

  public async prepare({
    run,
    inventory,
    entries,
    signal,
  }: Parameters<RepositoryInvestigation['prepare']>[0]): Promise<InvestigationPreparation> {
    const policy = await RepositoryAnalysisPolicy.read({
      run,
      inventory,
      entries,
      signal,
      readFile: this.#source.readFile.bind(this.#source),
    });
    if (policy.kind === RepositoryAnalysisPolicyKind.Failed)
      return { kind: 'unavailable' as const, reason: 'repository-policy-invalid' as const };
    const [ontologyNotes, skill] = await Promise.all([
      this.#notes(),
      this.#skillOverride ??
        PinnedRepositoryInvestigation.readSkill(
          join(this.#root, '.agents/skills/extract-semantic-model'),
        ),
    ]);
    return SemanticInvestigationPackage.prepare({
      run,
      entries,
      policy,
      trusted: {
        ontologyNotes,
        skill,
        federationSha256: sirPins.federationSha256,
        investigableModules: this.#release.investigation,
      },
      read: (entry) =>
        this.#source.readFile({
          run,
          inventory,
          signal,
          path: { kind: 'inventory', value: entry.path },
        }),
    });
  }

  async #notes(): Promise<ReadonlyMap<string, Uint8Array>> {
    const release = await this.#release.inputs();
    return new Map([...release].filter(([name]) => name.endsWith('/ontology.ttl')));
  }

  /** The trusted resources used by the production extraction skill. */
  public static readonly skillFiles = [
    'SKILL.md',
    'references/runtime.md',
    'references/semantics.md',
  ] as const;

  public static async readSkill(directory: string): Promise<ReadonlyMap<string, Uint8Array>> {
    const names = PinnedRepositoryInvestigation.skillFiles;
    const entries = await Promise.all(
      names.map(async (name) => [name, await readFile(join(directory, name))] as const),
    );
    return new Map(entries);
  }
}
