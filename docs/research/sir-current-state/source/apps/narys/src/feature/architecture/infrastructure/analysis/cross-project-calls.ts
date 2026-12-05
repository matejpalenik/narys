import { createHash } from 'node:crypto';
import ts from 'typescript';
import type {
  AssignedSourceSpan,
  CrossProjectEvidence,
  ResolvedBinding,
} from '../../application/extraction-ports';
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
  readonly byteOffsets?: ReadonlyMap<string, number>;
  readonly evidence: readonly CrossProjectEvidence[];
}

const idFor = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 24);

/** Keys an invocation to its original compiler assignment and actual written reference. */
export function checkedBindingKey(
  run: AnalysisRunReference,
  scope: string,
  manifest: string | undefined,
  path: string,
  start: number,
  written: string,
): string {
  return idFor(
    JSON.stringify([
      run.runId,
      run.workspaceId,
      run.source.sourceCodeRepository.id,
      run.source.commit,
      scope,
      manifest,
      path,
      start,
      written,
    ]),
  );
}

function valueImports(path: string, text: string): readonly string[] | undefined {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const imports = file.statements.flatMap((statement) => {
    if (
      (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) ||
      !statement.moduleSpecifier ||
      !ts.isStringLiteral(statement.moduleSpecifier)
    )
      return [];
    if (ts.isExportDeclaration(statement)) {
      if (
        statement.isTypeOnly ||
        (statement.exportClause &&
          ts.isNamedExports(statement.exportClause) &&
          statement.exportClause.elements.length > 0 &&
          statement.exportClause.elements.every(({ isTypeOnly }) => isTypeOnly))
      )
        return [];
    } else if (statement.importClause) {
      const { name, namedBindings, isTypeOnly } = statement.importClause;
      if (
        isTypeOnly ||
        (!name &&
          namedBindings &&
          ts.isNamedImports(namedBindings) &&
          namedBindings.elements.length > 0 &&
          namedBindings.elements.every((item) => item.isTypeOnly))
      )
        return [];
    }
    return [statement.moduleSpecifier.text];
  });
  let unknown = false;
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    ) {
      const [source] = node.arguments;
      if (source && ts.isStringLiteral(source)) imports.push(source.text);
      else unknown = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return unknown ? undefined : imports;
}

/** Joins only the needed import closure of the two independently bounded assignments. */
function checkedContext(
  caller: LocalProjectEvidence,
  target: LocalProjectEvidence,
  call: string,
  declaration: string,
) {
  const files = new Map<string, string>();
  const offsets = new Map<string, number>();
  const imports = new Map<string, ScopedCompilerImport>();
  const visit = (side: LocalProjectEvidence, path: string): boolean => {
    const text = side.sources.get(path);
    if (text === undefined) return false;
    const offset = side.byteOffsets?.get(path) ?? 0;
    if (files.has(path)) return files.get(path) === text && offsets.get(path) === offset;
    files.set(path, text);
    offsets.set(path, offset);
    const outgoing = side.imports.filter(({ from }) => from === path);
    const required = valueImports(path, text);
    if (!required) return false;
    for (const specifier of required) {
      const targets = new Set(
        outgoing.filter((item) => item.specifier === specifier).map(({ to }) => to),
      );
      const [to] = targets;
      if (targets.size !== 1 || !to) return false;
      imports.set(JSON.stringify([path, specifier]), { from: path, to, specifier });
      const owner =
        to === declaration || (!side.sources.has(to) && target.sources.has(to)) ? target : side;
      if (!visit(owner, to)) return false;
    }
    return true;
  };
  return visit(caller, call) && visit(target, declaration)
    ? new OntologyEvidenceChecker(files, [...imports.values()], offsets)
    : undefined;
}

/** Associates each independently joined binding with the edge that substantiates it. */
export interface JoinedProjectCalls {
  readonly map: StartingMap | null;
  readonly resolvedBindings: readonly (ResolvedBinding & { readonly relationshipId: string })[];
}

/** Resolves direct first-party calls only when both endpoint proofs and the compiler link agree. */
export function crossProjectCallMap(
  run: AnalysisRunReference,
  sides: readonly LocalProjectEvidence[],
): JoinedProjectCalls {
  const declarations = sides.flatMap((side) =>
    side.evidence.flatMap((item) =>
      item.kind === 'declaration' ? [{ side, span: item.declaration }] : [],
    ),
  );
  const targets = Map.groupBy(declarations, ({ span }) => span.path);
  const availableByPath = new Map<string, Set<LocalProjectEvidence>>();
  for (const side of sides) {
    for (const path of side.sources.keys()) {
      const available = availableByPath.get(path) ?? new Set<LocalProjectEvidence>();
      available.add(side);
      availableByPath.set(path, available);
    }
  }
  const scopes = new Map<string, { id: string; label: string; parentId: 'root' }>();
  const elements = new Map<string, ArchitectureElement>();
  const relationships = new Map<string, ArchitectureRelationship>();
  const observations = new Map<string, Observation>();
  const compilers = new Map<string, OntologyEvidenceChecker>();
  const resolvedBindings = new Map<string, JoinedProjectCalls['resolvedBindings'][number]>();
  const add = (
    side: LocalProjectEvidence,
    span: AssignedSourceSpan,
    offset: number,
    name: string,
    kind: NonNullable<ArchitectureElement['kind']>,
  ) => {
    const id = `element-${idFor(`${kind}:${span.path}:${offset}:${name}`)}`;
    if (elements.has(id)) return id;
    scopes.set(side.scope, { id: side.scope, label: side.label, parentId: 'root' });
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

  for (const side of [...sides].sort((a, b) => a.scope.localeCompare(b.scope))) {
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
      const reached = new Set(links.map(({ to }) => to));
      for (const path of reached) {
        for (const available of availableByPath.get(path) ?? []) {
          for (const link of available.imports) {
            if (link.from === path) reached.add(link.to);
          }
        }
        for (const { side: target, span } of targets.get(path) ?? []) {
          const declaration = target.sources.get(path);
          if (side.scope === target.scope || declaration === undefined || call.path === path)
            continue;
          const key = JSON.stringify([side.scope, call.path, target.scope, path]);
          let compiler = compilers.get(key);
          if (!compiler) {
            compiler = checkedContext(side, target, call.path, path);
            if (!compiler) continue;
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
      const id = `call-${idFor(`root:${candidate.key}:${from}:${to}`)}`;
      relationships.set(id, {
        id,
        scopeId: 'root',
        kind: 'Calls',
        evidenceClaimId: id,
        sourceElementId: from,
        targetElementId: to,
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
        description: `The checked invocation in ${side.label} resolves to the declaration in ${target.label}.`,
        status: 'supported',
        evidence: stamp(call, 'Invocation'),
        targetEvidence: stamp(span, 'Target declaration'),
        additionalEvidence: [stamp(reference, 'Written reference')],
      });
      resolvedBindings.set(candidate.key, {
        key: candidate.key,
        projectScopeId: side.scope,
        path: call.path,
        relationshipId: id,
      });
    }
  }
  const map = relationships.size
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
  return { map, resolvedBindings: [...resolvedBindings.values()] };
}
