import { createHash } from 'node:crypto';
import type { AssignedSourceSpan, CrossProjectEvidence } from '../../application/extraction-ports';
import type { AnalysisRunReference } from '../../application/repository-analysis';
import type {
  ArchitectureElement,
  ArchitectureRelationship,
  Observation,
  StartingMap,
} from '../../domain/observations';
import { OntologyEvidenceChecker, type ScopedCompilerImport } from './ontology-evidence-checker';

/** Local evidence loaded from a single checked project assignment. */
export interface LocalProjectEvidence {
  readonly scope: string;
  readonly label: string;
  readonly imports: readonly ScopedCompilerImport[];
  readonly sources: ReadonlyMap<string, string>;
  readonly evidence: readonly CrossProjectEvidence[];
}

const idFor = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 24);

/** Resolves direct first-party calls only when both endpoint proofs and the compiler link agree. */
export function crossProjectCallMap(
  run: AnalysisRunReference,
  sides: readonly LocalProjectEvidence[],
): StartingMap | null {
  const declarations = sides.flatMap((side) =>
    side.evidence.flatMap((item) =>
      item.kind === 'declaration' ? [{ side, span: item.declaration }] : [],
    ),
  );
  const targets = Map.groupBy(declarations, ({ span }) => span.path);
  const scopes = new Map<string, { id: string; label: string; parentId: 'root' }>();
  const elements = new Map<string, ArchitectureElement>();
  const relationships = new Map<string, ArchitectureRelationship>();
  const observations = new Map<string, Observation>();
  const compilers = new Map<string, OntologyEvidenceChecker>();
  const add = (
    side: LocalProjectEvidence,
    span: AssignedSourceSpan,
    offset: number,
    name: string,
    kind: NonNullable<ArchitectureElement['kind']>,
  ) => {
    scopes.set(side.scope, { id: side.scope, label: side.label, parentId: 'root' });
    const id = `element-${idFor(`${kind}:${span.path}:${offset}:${name}`)}`;
    const claimId = `claim-${id}`;
    elements.set(id, {
      id,
      scopeId: side.scope,
      name,
      kind,
      responsibility: name,
      evidenceClaimId: claimId,
    });
    observations.set(claimId, {
      id: claimId,
      scopeId: side.scope,
      title: name.slice(0, 120),
      description: name,
      status: 'supported',
      evidence: { ...span, claimId, scopeId: side.scope },
    });
    return id;
  };

  for (const side of sides) {
    const byOrigin = Map.groupBy(side.imports, ({ from }) => from);
    for (const candidate of side.evidence) {
      if (candidate.kind !== 'invocation') continue;
      const { call, reference, written } = candidate;
      const code = side.sources.get(call.path);
      const links = byOrigin.get(call.path) ?? [];
      if (code === undefined) continue;
      const matches = new Map<
        string,
        {
          target: LocalProjectEvidence;
          span: AssignedSourceSpan;
          binding: NonNullable<ReturnType<OntologyEvidenceChecker['binding']>>;
        }
      >();
      for (const path of new Set(links.map(({ to }) => to))) {
        for (const { side: target, span } of targets.get(path) ?? []) {
          const declaration = target.sources.get(path);
          if (side.scope === target.scope || declaration === undefined || call.path === path)
            continue;
          const key = JSON.stringify([side.scope, call.path, target.scope, path]);
          let compiler = compilers.get(key);
          if (!compiler) {
            compiler = new OntologyEvidenceChecker(
              new Map([
                [call.path, code],
                [path, declaration],
              ]),
              links,
            );
            compilers.set(key, compiler);
          }
          const binding = compiler.binding(call, span, reference, written);
          if (binding)
            matches.set(JSON.stringify([target.scope, path, binding.declarationStart]), {
              target,
              span,
              binding,
            });
        }
      }
      const match = matches.values().next().value;
      if (!match || matches.size !== 1) continue;
      const { target, span, binding } = match;
      const from = add(side, call, binding.invocationStart, binding.caller, 'call');
      const to = add(
        target,
        span,
        binding.declarationStart,
        binding.callee,
        binding.callee.includes('.') ? 'method' : 'function',
      );
      const id = `call-${idFor(`root:${from}:${to}`)}`;
      relationships.set(id, {
        id,
        scopeId: 'root',
        kind: 'Calls',
        evidenceClaimId: id,
        sourceElementId: from,
        targetElementId: to,
        sourceGroupElementId: `group-${side.scope}`,
        targetGroupElementId: `group-${target.scope}`,
      });
      const stamp = (value: AssignedSourceSpan, role: string) => ({
        ...value,
        scopeId: 'root',
        claimId: id,
        role,
      });
      observations.set(id, {
        id,
        scopeId: 'root',
        title: `${binding.caller} calls ${binding.callee}`.slice(0, 120),
        description:
          'The compiler link resolves the checked invocation to the declaration in the other project.',
        status: 'supported',
        evidence: stamp(call, 'Invocation'),
        targetEvidence: stamp(span, 'Target declaration'),
        additionalEvidence: [stamp(reference, 'Written reference')],
      });
    }
  }
  return relationships.size
    ? {
        workspaceId: run.workspaceId,
        repositoryId: run.source.sourceCodeRepository.id,
        commit: run.source.commit,
        path: '.',
        scopes: [...scopes.values()],
        elements: [...elements.values()],
        relationships: [...relationships.values()],
        observations: [...observations.values()],
      }
    : null;
}
