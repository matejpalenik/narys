import { createHash } from 'node:crypto';
import { CanonicalIdentity } from '@narys/workspace/semantic-model/domain/canonical-identity';
import type { OntologyModule } from '../../../semantic-model/domain/ontology-selection';
import { PinnedEvidence } from '@narys/workspace/semantic-model/domain/source-evidence';
import {
  SEMANTIC_FINDINGS_ARTIFACT,
  SEMANTIC_FINDINGS_VERSION,
  SEMANTIC_INVESTIGATION_ROOT,
  SemanticFindingsContract,
} from '../../../semantic-model/contract/semantic-findings-contract';
import type { AnalysisRunReference } from '@narys/workspace/architecture/application/repository-analysis-contract';
import type {
  InvestigationPreparation,
  InvestigationScope,
} from '../../application/repository-investigation';
import { GitTreePath } from '@narys/workspace/architecture/domain/git-tree-path';
import type { TrackedRepositoryEntry } from '@narys/workspace/architecture/domain/repository-analysis';
import {
  RepositoryAnalysisPolicyKind,
  type RepositoryAnalysisPolicyResult,
} from './repository-analysis-policy';

/** Supplies trusted instructions and explicitly scoped ontology references. */
interface InvestigationGuidance {
  readonly federationSha256: string;
  readonly investigableModules: readonly OntologyModule[];
  readonly ontologyNotes: ReadonlyMap<string, Uint8Array>;
  readonly skill: ReadonlyMap<string, Uint8Array>;
}

/** Source acquisition inputs for the already authorized repository revision. */
interface InvestigationInputs {
  readonly run: AnalysisRunReference;
  readonly entries: readonly TrackedRepositoryEntry[];
  readonly policy: RepositoryAnalysisPolicyResult;
  readonly trusted: InvestigationGuidance;
  readonly read: (entry: TrackedRepositoryEntry) => Promise<Uint8Array | undefined>;
}

/** Materialized source entry that was admitted by the pinned scope policy. */
/** Builds the whole authorized source workspace independently of deterministic extraction. */
export class SemanticInvestigationPackage {
  private constructor() {}

  static async prepare(input: InvestigationInputs): Promise<InvestigationPreparation> {
    const { policy, run, trusted, read } = input;
    if (policy.kind === RepositoryAnalysisPolicyKind.Failed)
      return { kind: 'unavailable', reason: 'repository-policy-invalid' };
    const projects =
      policy.kind === RepositoryAnalysisPolicyKind.Configured ? policy.directories : null;
    if (projects?.length === 0) return { kind: 'unavailable', reason: 'empty-configured-scope' };

    const entries = new Map(input.entries.map((entry) => [entry.path, entry]));
    const source = new Map<string, Uint8Array>();
    const included: InvestigationScope['included'][number][] = [];
    const excluded: InvestigationScope['excluded'][number][] = [];
    if (entries.size !== input.entries.length)
      throw new TypeError('Duplicate pinned inventory entry');

    for (const inventoryPath of [...entries.keys()].sort()) {
      const entry = entries.get(inventoryPath);
      if (entry === undefined) throw new Error('Missing pinned inventory entry');
      const path = GitTreePath.toText(inventoryPath);
      const reason = this.exclusion(entry, path, policy, projects);
      if (reason !== undefined || path === undefined) {
        excluded.push({ inventoryPath, reason: reason ?? 'unsupported-path' });
        continue;
      }
      if (source.has(path)) throw new TypeError('Duplicate authorized source path');
      const bytes = await read(entry);
      if (bytes === undefined || this.gitBlobId(bytes) !== entry.objectId)
        throw new Error('Authorized source does not match the pinned blob');
      const content = Buffer.from(bytes);
      source.set(path, content);
      included.push({
        path,
        objectId: entry.objectId,
        sha256: CanonicalIdentity.sha256(content),
        bytes: content.byteLength,
      });
    }
    const scope = {
      included,
      excluded,
      planned: projects ?? ['.'],
      configurationBlob: policy.configurationBlob,
      ignoreBlob: policy.ignoreBlob,
    };
    if (
      included.length === 0 ||
      (projects !== null && included.every(({ path }) => !path.includes('/')))
    )
      return { kind: 'unavailable', reason: 'no-eligible-source', scope };

    const identity = { runId: run.runId, federationSha256: trusted.federationSha256 };
    const files = new Map<string, Uint8Array>();
    for (const [path, content] of source) files.set(`source/${path}`, content);
    this.addGuidance(files, trusted);
    files.set(
      'inputs/semantic-findings.schema.json',
      this.json(SemanticFindingsContract.jsonSchema()),
    );
    files.set('inputs/repository-inventory.json', this.json(included));
    files.set(
      'inputs/run.json',
      this.json({
        ...identity,
        version: SEMANTIC_FINDINGS_VERSION,
        repository: run.source.sourceCodeRepository.id,
        revision: run.source.commit,
        scope: {
          projects,
          configurationBlob: policy.configurationBlob,
          ignoreBlob: policy.ignoreBlob,
        },
        sourceDirectory: `${SEMANTIC_INVESTIGATION_ROOT}/source`,
        inventory: `${SEMANTIC_INVESTIGATION_ROOT}/inputs/repository-inventory.json`,
        ontologyGuidance: `${SEMANTIC_INVESTIGATION_ROOT}/inputs/ontology-guidance/index.json`,
        findingsSchema: `${SEMANTIC_INVESTIGATION_ROOT}/inputs/semantic-findings.schema.json`,
        output: `/workspace/outputs/${SEMANTIC_FINDINGS_ARTIFACT}`,
      }),
    );
    return { kind: 'ready', identity, files, source, scope };
  }

  private static exclusion(
    entry: TrackedRepositoryEntry,
    path: string | undefined,
    policy: { ignores(path: string): boolean },
    projects: readonly string[] | null,
  ): InvestigationScope['excluded'][number]['reason'] | undefined {
    if (entry.mode !== '100644' && entry.mode !== '100755') return 'non-regular-entry';
    if (path === undefined) return 'unsupported-path';
    try {
      PinnedEvidence.assertPath(path);
    } catch {
      return 'unsupported-path';
    }
    if (policy.ignores(path)) return 'ignored';
    if (
      projects !== null &&
      path.includes('/') &&
      !projects.some((project) => path.startsWith(`${project}/`))
    )
      return 'outside-projects';
    return undefined;
  }

  private static addGuidance(
    files: Map<string, Uint8Array>,
    guidance: InvestigationGuidance,
  ): void {
    if (!guidance.skill.has('SKILL.md') || !guidance.investigableModules.includes('software'))
      throw new TypeError('Missing source investigation guidance');
    const modules: ReadonlySet<string> = new Set(guidance.investigableModules);
    const references = [...guidance.ontologyNotes.keys()].sort();
    files.set(
      'inputs/ontology-guidance/index.json',
      this.json({
        modules: [...modules].sort(),
        references,
      }),
    );
    for (const [path, bytes] of guidance.ontologyNotes) {
      PinnedEvidence.assertPath(path);
      const [module, name, extra] = path.split('/');
      if (
        module === undefined ||
        !modules.has(module) ||
        extra !== undefined ||
        (name !== 'glossary.md' &&
          name !== 'relationships.md' &&
          name !== 'constraints.md' &&
          name !== 'ontology.ttl')
      )
        throw new TypeError('Invalid source investigation ontology reference');
      files.set(`inputs/ontology-guidance/${path}`, Buffer.from(bytes));
    }
    for (const [path, bytes] of guidance.skill) {
      PinnedEvidence.assertPath(path);
      if (path !== 'SKILL.md' && !(path.startsWith('references/') && path.endsWith('.md')))
        throw new TypeError('Invalid source investigation skill reference');
      files.set(`capabilities/skills/extract-semantic-model/${path}`, Buffer.from(bytes));
    }
  }

  private static gitBlobId(bytes: Uint8Array): string {
    return createHash('sha1').update(`blob ${bytes.byteLength}\0`).update(bytes).digest('hex');
  }

  private static json(value: unknown): Uint8Array {
    return Buffer.from(JSON.stringify(value));
  }
}
