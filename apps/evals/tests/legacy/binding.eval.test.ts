import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@narys/semantic-model';
import { SemanticBindingService } from '../../../worker/src/feature/semantic-model/application/semantic-binding';
import { SemanticFindingsContract } from '../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SourceAnchorResolver } from '../../../worker/src/feature/semantic-model/domain/source-anchor-resolver';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

const origin = { repository: 'fixture:service', revision: 'fixed-source' };
const startedAt = '2026-12-05T00:00:00Z';

function extract(sources: Readonly<Record<string, string>>) {
  const files = Object.entries(sources).map(([path, text]) => ({
    path,
    bytes: Buffer.from(text),
  }));
  const source = {
    read: (requested: typeof origin, path: string) =>
      requested.repository === origin.repository && requested.revision === origin.revision
        ? files.find((file) => file.path === path)?.bytes
        : undefined,
  };
  const structure = new TypeScriptSirAnalysis().extract({ origin, files, startedAt }).candidate();
  return { origin, source, structure };
}

function lines(path: string, line: number) {
  return { path, range: { kind: 'lines' as const, startLine: line, endLine: line } };
}

function configuredProject() {
  return JSON.stringify({
    compilerOptions: { baseUrl: '.', paths: { '@service': ['./service.ts'] } },
    files: ['../shared/entry.ts'],
  });
}

function runTargets(snapshot: Snapshot) {
  const records = new Map(snapshot.records.map((record) => [record.id, record]));
  return [
    ...new Set(
      snapshot.records.flatMap((record) => {
        if (record.kind !== 'CallSite') return [];
        const owner = record.callerId === undefined ? undefined : records.get(record.callerId);
        if (owner?.kind !== 'Callable' || owner.callableName !== 'run') return [];
        return record.applicableBindingIds.flatMap((id) => {
          const binding = records.get(id);
          if (binding?.kind !== 'TargetBinding') return [];
          const target = records.get(binding.callableId);
          return target?.kind === 'Callable' ? [target.callableName] : [];
        });
      }),
    ),
  ].sort();
}

describe('capability implementation evidence', () => {
  const source = extract({
    'entry.ts':
      'import { selected } from "./helpers.js";\nexport function route() { return selected(); }\n',
    'helpers.ts':
      'export function selected() { return 1; }\nexport function unrelated() { return 2; }\n',
  });
  const entry = { ...lines('entry.ts', 2), kind: 'callable', qualifiedSymbol: 'route' };
  const selected = { ...lines('helpers.ts', 1), kind: 'callable', qualifiedSymbol: 'selected' };
  const unrelated = { ...lines('helpers.ts', 2), kind: 'callable', qualifiedSymbol: 'unrelated' };
  const attempt = {
    runId: 'offline/capability',
    federationSha256: source.structure.ontology.federationSha256,
  };
  const artifact = SemanticFindingsContract.decode(
    Buffer.from(
      JSON.stringify({
        ...attempt,
        version: 'narys-semantic-findings/v1',
        ontologySelection: [
          { module: 'software', applicability: 'applicable', evidence: [lines('entry.ts', 2)] },
        ],
        findings: [
          {
            id: 'read-selection',
            kind: 'capability',
            basis: 'source-supported',
            name: 'Read the selected value',
            purpose: 'Return the selected value.',
            exposedBy: { kind: 'source', anchor: entry },
            entries: [entry],
            implementations: [selected, unrelated],
            evidence: [lines('entry.ts', 2), lines('helpers.ts', 1), lines('helpers.ts', 2)],
          },
        ],
      }),
    ),
    attempt,
  );
  const bound = new SemanticBindingService({
    ...source,
    producer: {
      id: 'capability-eval',
      producer: 'local-eval',
      producerVersion: '1',
      startedAt,
      inputSha256: CanonicalIdentity.sha256('capability evidence eval'),
    },
  }).bind(artifact);
  const snapshot = bound.draft.candidate();
  const implementations = snapshot.associations.flatMap((link) => {
    if (link.kind !== 'ImplementedBy') return [];
    const target = snapshot.records.find((record) => record.id === link.targetId);
    return target?.kind === 'Callable' ? [target.callableName] : [];
  });

  it('keeps the implementation that the entry actually calls', () => {
    expect(bound.dispositions).toMatchObject([{ id: 'read-selection', status: 'bound' }]);
    expect(implementations).toContain('selected');
  });

  it('withholds an existing function unrelated to the capability', () => {
    expect(implementations).not.toContain('unrelated');
  });
});

describe('target binding for a file compiled in two projects', () => {
  const shared = {
    'shared/entry.ts':
      'import { service } from "@service";\nexport function run() { return service(); }\n',
  };
  const projectA = {
    'app-a/tsconfig.json': configuredProject(),
    'app-a/service.ts': 'function serviceA() { return "a"; }\nexport { serviceA as service };\n',
  };
  const projectB = {
    'app-b/tsconfig.json': configuredProject(),
    'app-b/service.ts': 'function serviceB() { return "b"; }\nexport { serviceB as service };\n',
  };
  const combined = extract({ ...shared, ...projectA, ...projectB });
  const target = { ...lines('shared/entry.ts', 2), kind: 'target-binding' as const };

  it('resolves each target when compiled by itself', () => {
    expect(runTargets(extract({ ...shared, ...projectA }).structure)).toEqual(['serviceA']);
    expect(runTargets(extract({ ...shared, ...projectB }).structure)).toEqual(['serviceB']);
  });

  it('retains both targets when both projects compile the same call', () => {
    expect(runTargets(combined.structure)).toEqual(['serviceA', 'serviceB']);
    expect(runTargets(extract({ ...projectB, ...projectA, ...shared }).structure)).toEqual([
      'serviceA',
      'serviceB',
    ]);
  });

  it('requires a project to distinguish different targets at the same occurrence', () => {
    const resolver = new SourceAnchorResolver(combined);
    expect(resolver.resolve(target)).toMatchObject({ kind: 'ambiguous' });
    for (const [projectPath, name] of [
      ['app-a/tsconfig.json', 'serviceA'],
      ['app-b/tsconfig.json', 'serviceB'],
    ] as const) {
      const resolution = resolver.resolve({ ...target, projectPath });
      expect(resolution).toMatchObject({ kind: 'resolved', record: { kind: 'TargetBinding' } });
      if (resolution.kind !== 'resolved' || resolution.record.kind !== 'TargetBinding') continue;
      const id = resolution.record.callableId;
      expect(combined.structure.records.find((record) => record.id === id)).toMatchObject({
        kind: 'Callable',
        callableName: name,
      });
    }
  });
});
