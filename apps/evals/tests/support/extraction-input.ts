import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  SEMANTIC_FINDINGS_VERSION,
  type SemanticFinding,
  type FindingSourceAnchor,
  type SemanticFindingsArtifact,
} from '@narys/worker/findings';
import { sirPins } from '@narys/workspace/semantic-model/domain/generated/sir-pins';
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

export function responsibility(id: string): Extract<SemanticFinding, { kind: 'responsibility' }> {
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

export function purpose(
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

export function artifact(
  findings: SemanticFinding[],
  identity: Pick<SemanticFindingsArtifact, 'runId' | 'federationSha256' | 'version'> = envelope,
): SemanticFindingsArtifact {
  return {
    ...identity,
    ontologySelection: [{ module: 'software', applicability: 'applicable', evidence: [evidence] }],
    findings,
  };
}

export function manifest(id: string, extra: object = {}) {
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

export async function temporaryCase(root: string, name: string, extra: object = {}) {
  const directory = join(root, name);
  await mkdir(join(directory, 'repository', 'src'), { recursive: true });
  const entry = manifest(name, extra);
  const truth = {
    version: 1,
    completeness: 'partial',
    scope: { paths: ['src'] },
    ontology: { required: ['software'], forbidden: ['auth'] },
    expectations: [
      {
        id: 'expected',
        category: 'required',
        finding: responsibility('expected'),
        reviewedEvidence: [evidence],
      },
    ],
  };
  await Promise.all([
    writeFile(join(directory, 'manifest.json'), JSON.stringify(entry)),
    writeFile(join(directory, 'ground-truth.json'), JSON.stringify(truth)),
    writeFile(join(directory, 'repository', 'src', 'input.ts'), 'export const probe = 1;\n'),
    writeFile(join(directory, 'repository', 'src', 'omit.ts'), 'export const unselected = true;\n'),
    writeFile(join(directory, 'repository', '.narysignore'), '/src/omit.ts\n'),
    writeFile(join(directory, 'repository', 'narys.toml'), 'projects = ["src"]\n'),
  ]);
  return { directory, entry, truth };
}
