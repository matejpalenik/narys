import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sirPins } from '@narys/workspace/semantic-model/domain/generated/sir-pins';
import type { PinnedOntologyRelease } from '../../../semantic-model/infrastructure/ontology/pinned-ontology-release';
import type { PinnedSourceCodeRepositorySource } from '@narys/workspace/architecture/application/pinned-repository-source';
import type { RepositoryInvestigation } from '../../application/repository-investigation';
import {
  RepositoryAnalysisPolicy,
  RepositoryAnalysisPolicyKind,
} from './repository-analysis-policy';
import { SemanticInvestigationPackage } from './semantic-investigation-package';

/** Applies the pinned repository policy and packages exact authorized source for discovery. */
export class PinnedRepositoryInvestigation implements RepositoryInvestigation {
  constructor(
    private readonly root: string,
    private readonly source: PinnedSourceCodeRepositorySource,
    private readonly release: PinnedOntologyRelease,
  ) {}

  async prepare({
    run,
    inventory,
    entries,
    signal,
  }: Parameters<RepositoryInvestigation['prepare']>[0]) {
    const policy = await RepositoryAnalysisPolicy.read({
      run,
      inventory,
      entries,
      signal,
      readFile: this.source.readFile.bind(this.source),
    });
    if (policy.kind === RepositoryAnalysisPolicyKind.Failed)
      return { kind: 'unavailable' as const, reason: 'repository-policy-invalid' as const };
    const [ontologyNotes, skill] = await Promise.all([this.notes(), this.skill()]);
    return SemanticInvestigationPackage.prepare({
      run,
      entries,
      policy,
      trusted: {
        ontologyNotes,
        skill,
        federationSha256: sirPins.federationSha256,
        investigableModules: this.release.investigation,
      },
      read: (entry) =>
        this.source.readFile({
          run,
          inventory,
          signal,
          path: { kind: 'inventory', value: entry.path },
        }),
    });
  }

  private async notes(): Promise<ReadonlyMap<string, Uint8Array>> {
    const release = await this.release.inputs();
    return new Map([...release].filter(([name]) => name.endsWith('/ontology.ttl')));
  }

  private async skill(): Promise<ReadonlyMap<string, Uint8Array>> {
    const names = ['SKILL.md', 'references/runtime.md', 'references/semantics.md'];
    const entries = await Promise.all(
      names.map(
        async (name) =>
          [
            name,
            await readFile(join(this.root, '.agents/skills/extract-semantic-model', name)),
          ] as const,
      ),
    );
    return new Map(entries);
  }
}
