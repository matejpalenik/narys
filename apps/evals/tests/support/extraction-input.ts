import type { CaseManifest } from '../../src/feature/evaluation/domain/model';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  SEMANTIC_FINDINGS_VERSION,
  type SemanticFinding,
  type FindingSourceAnchor,
  type SemanticFindingsArtifact,
} from '@narys/worker/findings';
import { sirPins } from '@narys/semantic-model/domain/generated/sir-pins';
import { caseManifest } from '../../src/feature/evaluation/domain/model';

export const anchor: FindingSourceAnchor = {
  kind: 'module',
  path: 'src/input.ts',
  range: { kind: 'lines', startLine: 1, endLine: 1 },
};
export const evidence = { path: anchor.path, range: anchor.range };
export const envelope = {
  runId: 'offline-run',
  federationSha256: sirPins.federationSha256,
  version: SEMANTIC_FINDINGS_VERSION,
} as const;

class ExtractionCaseFixture {
  private constructor() {}

  public static responsibility(
    this: void,
    id: string,
  ): Extract<SemanticFinding, { kind: 'responsibility' }> {
    return {
      kind: 'responsibility',
      id,
      name: 'Offline component',
      purpose: 'Demonstrate the harness boundary.',
      basis: 'inferred',
      evidence: [evidence],
      members: [{ role: 'owner', anchor }],
    };
  }

  public static purpose(
    this: void,
    id: string,
    value: string,
  ): Extract<SemanticFinding, { kind: 'system-purpose' }> {
    return {
      id,
      kind: 'system-purpose',
      name: id,
      purpose: value,
      basis: 'inferred',
      evidence: [evidence],
    };
  }

  public static artifact(
    this: void,
    findings: SemanticFinding[],
    identity: Pick<SemanticFindingsArtifact, 'runId' | 'federationSha256' | 'version'> = envelope,
  ): SemanticFindingsArtifact {
    return {
      ...identity,
      ontologySelection: [
        { module: 'software', applicability: 'applicable', evidence: [evidence] },
      ],
      findings,
    };
  }

  public static manifest(this: void, id: string, extra: object = {}): CaseManifest {
    return caseManifest.parse({
      version: 1,
      id,
      feature: 'extraction',
      description: 'Infrastructure test',
      intent: 'Review marker is evaluator-only.',
      tier: 3,
      classification: 'development',
      capabilities: ['contract', 'atomic-semantics'],
      profiles: ['smoke', 'regression'],
      input: { kind: 'local', path: 'repository' },
      groundTruth: 'ground-truth.json',
      requirements: { modes: ['discovery', 'production'] },
      assertions: [
        'contract',
        'required-findings',
        'forbidden-findings',
        'semantic-correctness',
        'unresolved-findings',
        'evidence-references',
        'source-anchors',
        'evidence-support',
        'ontology-selection',
        'admission',
        'admitted-findings',
      ],
      critical: ['contract'],
      ...extra,
    });
  }

  public static async temporaryCase(
    this: void,
    root: string,
    name: string,
    extra: object = {},
  ): Promise<{
    readonly directory: string;
    readonly entry: CaseManifest;
    readonly truth: {
      readonly version: number;
      readonly completeness: string;
      readonly scope: { readonly paths: readonly string[] };
      readonly ontology: {
        readonly required: readonly string[];
        readonly forbidden: readonly string[];
      };
      readonly expectations: readonly {
        readonly id: string;
        readonly category: string;
        readonly finding: Extract<SemanticFinding, { kind: 'responsibility' }>;
        readonly reviewedEvidence: readonly (typeof evidence)[];
      }[];
    };
  }> {
    const directory = join(root, name);
    await mkdir(join(directory, 'repository', 'src'), { recursive: true });
    const entry = ExtractionCaseFixture.manifest(name, extra);
    const truth = {
      version: 1,
      completeness: 'partial',
      scope: { paths: ['src'] },
      ontology: { required: ['software'], forbidden: ['auth'] },
      expectations: [
        {
          id: 'expected',
          category: 'required',
          finding: ExtractionCaseFixture.responsibility('expected'),
          reviewedEvidence: [evidence],
        },
      ],
    };
    await Promise.all([
      writeFile(join(directory, 'manifest.json'), JSON.stringify(entry)),
      writeFile(join(directory, 'ground-truth.json'), JSON.stringify(truth)),
      writeFile(join(directory, 'repository', 'src', 'input.ts'), 'export const probe = 1;\n'),
      writeFile(
        join(directory, 'repository', 'src', 'omit.ts'),
        'export const unselected = true;\n',
      ),
      writeFile(join(directory, 'repository', '.narysignore'), '/src/omit.ts\n'),
      writeFile(join(directory, 'repository', 'narys.toml'), 'projects = ["src"]\n'),
    ]);
    return { directory, entry, truth };
  }
}

export const responsibility = ExtractionCaseFixture.responsibility;
export const purpose = ExtractionCaseFixture.purpose;
export const artifact = ExtractionCaseFixture.artifact;
export const manifest = ExtractionCaseFixture.manifest;
export const temporaryCase = ExtractionCaseFixture.temporaryCase;
