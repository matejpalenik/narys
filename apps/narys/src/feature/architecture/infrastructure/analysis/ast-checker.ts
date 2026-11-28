import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Language, Parser, type Node, type Tree } from 'web-tree-sitter';
import { RepositoryPath } from '../../domain/identity';
import {
  SourceElementKind,
  type ArchitectureElement,
  type Observation,
} from '../../domain/observations';
import type { RepositoryReadFile } from '../../application/repository-reader';
import type { SourceCheckResult, SourceChecks } from '../../application/analysis-worker';
import { CandidateSchema, type Candidate } from '../../application/candidate-contract';
import { ObservationViewSchema, SourceEvidenceSchema } from '../../view-contract';

const maxFiles = 80;
const maxFileBytes = 256_000;
const maxTotalBytes = 1_500_000;

const pythonWasm = fileURLToPath(import.meta.resolve('tree-sitter-python/tree-sitter-python.wasm'));
const typescriptWasm = fileURLToPath(
  import.meta.resolve('tree-sitter-typescript/tree-sitter-typescript.wasm'),
);
const tsxWasm = fileURLToPath(import.meta.resolve('tree-sitter-typescript/tree-sitter-tsx.wasm'));
let languages:
  | Promise<{ readonly python: Language; readonly typescript: Language; readonly tsx: Language }>
  | undefined;

function loadLanguages() {
  languages ??= (async () => {
    await Parser.init();
    const [python, typescript, tsx] = await Promise.all([
      Language.load(pythonWasm),
      Language.load(typescriptWasm),
      Language.load(tsxWasm),
    ]);
    return { python, typescript, tsx };
  })();
  return languages;
}

const pythonBoundaries = new Set(['function_definition', 'lambda', 'class_definition']);
const typeScriptBoundaries = new Set([
  'function_declaration',
  'generator_function_declaration',
  'method_definition',
  'function_expression',
  'generator_function',
  'arrow_function',
  'class_declaration',
  'class',
]);

/** Finds the closest callable or class body that owns the syntax of a call. */
function callOwner(call: Node, boundaries: ReadonlySet<string>): Node | null {
  for (let parent = call.parent; parent !== null; parent = parent.parent) {
    if (boundaries.has(parent.type)) return parent;
  }
  return null;
}

/** Checks a direct syntactic call without treating nested callable bodies as their parent's code. */
function findExpectedCallOwner(
  root: Node,
  language: 'python' | 'typescript',
  functionName: string,
  calleeName: string,
  line: number,
): Node | undefined {
  const python = language === 'python';
  const boundaries = python ? pythonBoundaries : typeScriptBoundaries;
  const callType = python ? 'call' : 'call_expression';
  for (const call of root.descendantsOfType(callType)) {
    if (
      call.startPosition.row + 1 !== line ||
      call.childForFieldName('function')?.text !== calleeName
    )
      continue;
    const owner = callOwner(call, boundaries);
    const declaredFunction = python
      ? owner?.type === 'function_definition'
      : owner?.type === 'function_declaration' || owner?.type === 'method_definition';
    if (!declaredFunction || owner?.childForFieldName('name')?.text !== functionName) continue;
    const body = owner.childForFieldName('body');
    if (body && call.startIndex >= body.startIndex && call.endIndex <= body.endIndex) return owner;
  }
  return undefined;
}

function unconfirmed(candidate: Candidate, reason: string): SourceCheckResult {
  const parsed = ObservationViewSchema.parse({
    id: candidate.id,
    scopeId: candidate.scopeId,
    title: candidate.title,
    description: candidate.description,
    status: 'unconfirmed',
    uncertainty: reason,
  });
  const observation: Observation = {
    id: parsed.id,
    scopeId: parsed.scopeId,
    title: parsed.title,
    description: parsed.description,
    status: 'unconfirmed',
    ...(parsed.uncertainty === undefined ? {} : { uncertainty: parsed.uncertainty }),
  };
  return { observation, elements: [], relationships: [] };
}

/** Applies bounded Python and TypeScript syntax-tree checks and derives supported facts from known patterns. */
export class AstSourceChecker implements SourceChecks {
  async check(input: {
    readonly repository: {
      readonly id: string;
      readonly owner: string;
      readonly name: string;
      readonly url: string;
    };
    readonly workspaceId: string;
    readonly revision: string;
    readonly selectedPath: string;
    readonly candidate: Candidate;
    readonly files: readonly RepositoryReadFile[];
  }): Promise<SourceCheckResult> {
    const candidate = CandidateSchema.parse(input.candidate);
    if (candidate.uncertainty !== null || candidate.source === null) {
      return unconfirmed(candidate, candidate.uncertainty ?? 'No decisive source was provided.');
    }

    const totalBytes = input.files.reduce(
      (total, file) => total + Buffer.byteLength(file.content),
      0,
    );
    const file = input.files.find((item) => item.path === candidate.source?.path);
    const source = candidate.source;
    const sourcePath = RepositoryPath.decode(source.path);
    const lines = file?.content.split('\n');
    const validSource =
      input.files.length <= maxFiles &&
      totalBytes <= maxTotalBytes &&
      file !== undefined &&
      Buffer.byteLength(file.content) <= maxFileBytes &&
      sourcePath !== undefined &&
      RepositoryPath.decode(input.selectedPath)?.contains(sourcePath.value) === true &&
      source.startLine <= source.endLine &&
      source.endLine - source.startLine < 40 &&
      lines !== undefined &&
      source.endLine <= lines.length &&
      source.expectedCalls.length > 0 &&
      source.expectedCalls.every(
        (expected) => expected.line >= source.startLine && expected.line <= source.endLine,
      );
    if (!validSource || file === undefined || lines === undefined || sourcePath === undefined) {
      return unconfirmed(
        candidate,
        'The candidate source is outside the selected area or exceeds the bounded check.',
      );
    }

    const language = source.path.endsWith('.py')
      ? 'python'
      : source.path.endsWith('.tsx')
        ? 'tsx'
        : 'typescript';
    if (!['.py', '.ts', '.tsx'].some((extension) => source.path.endsWith(extension))) {
      return unconfirmed(
        candidate,
        'The source language is not supported by the bounded syntax checks.',
      );
    }

    const loaded = await loadLanguages();
    const parser = new Parser();
    const grammar =
      language === 'python' ? loaded.python : language === 'tsx' ? loaded.tsx : loaded.typescript;
    parser.setLanguage(grammar);
    let tree: Tree | null = null;
    try {
      const parsedTree = parser.parse(file.content);
      tree = parsedTree;
      if (parsedTree === null || parsedTree.rootNode.hasError) {
        return unconfirmed(candidate, 'The source file did not parse within the selected grammar.');
      }
      const checkedCalls = [];
      for (const call of source.expectedCalls) {
        const owner = findExpectedCallOwner(
          parsedTree.rootNode,
          language === 'python' ? 'python' : 'typescript',
          call.functionName,
          call.callee,
          call.line,
        );
        if (owner === undefined) {
          return unconfirmed(
            candidate,
            'The bounded syntax checks did not establish the proposed source relationship.',
          );
        }
        const isMethod =
          owner.type === 'method_definition' ||
          (language === 'python' &&
            callOwner(owner, pythonBoundaries)?.type === 'class_definition');
        checkedCalls.push({
          call,
          owner: owner.startIndex,
          kind: isMethod ? SourceElementKind.method : SourceElementKind.function,
        });
      }

      const excerpt = lines.slice(source.startLine - 1, source.endLine).join('\n');
      const checkedEvidence = SourceEvidenceSchema.safeParse({
        workspaceId: input.workspaceId,
        scopeId: 'root',
        claimId: candidate.id,
        revision: input.revision,
        path: source.path,
        startLine: source.startLine,
        endLine: source.endLine,
        excerpt,
        url: sourcePath.linkToGitHub({
          repositoryUrl: input.repository.url,
          revision: input.revision,
          startLine: source.startLine,
          endLine: source.endLine,
        }),
      });
      if (!checkedEvidence.success) {
        return unconfirmed(candidate, 'The exact source excerpt exceeds the evidence contract.');
      }
      const evidence = checkedEvidence.data;
      const names = checkedCalls.map(
        ({ call }) => `${call.functionName}() calls ${call.callee} at line ${call.line}`,
      );
      const detailedDescription = `The pinned syntax tree confirms ${names.join('; ')}.`;
      const description = ObservationViewSchema.shape.description.safeParse(detailedDescription)
        .success
        ? detailedDescription
        : `The pinned syntax tree confirms ${checkedCalls.length} calls. Inspect the source for the checked call sites.`;
      const parsedObservation = ObservationViewSchema.parse({
        id: candidate.id,
        scopeId: 'root',
        title: 'Source relationships',
        description,
        status: 'supported',
        evidence,
      });
      const observation: Observation = {
        id: parsedObservation.id,
        scopeId: parsedObservation.scopeId,
        title: parsedObservation.title,
        description: parsedObservation.description,
        status: 'supported',
        evidence,
      };
      const elements = new Map<string, ArchitectureElement>();
      const relationships = [] as {
        id: string;
        scopeId: string;
        sourceElementId: string;
        targetElementId: string;
        kind: string;
        evidenceClaimId: string;
      }[];
      for (const { call, owner, kind } of checkedCalls) {
        const scopeKey = createHash('sha256')
          .update(JSON.stringify([source.path, owner, call.functionName]))
          .digest('hex')
          .slice(0, 24);
        const calleeKey = createHash('sha256').update(call.callee).digest('hex').slice(0, 24);
        const functionElementId = `function-${scopeKey}`;
        const calleeElementId = `symbol-${scopeKey}-${calleeKey}`;
        elements.set(functionElementId, {
          id: functionElementId,
          scopeId: 'root',
          name: `${call.functionName}()`,
          kind,
          responsibility: `Contains the checked ${call.functionName} function.`,
          evidenceClaimId: observation.id,
        });
        elements.set(calleeElementId, {
          id: calleeElementId,
          scopeId: 'root',
          name: call.callee,
          kind: SourceElementKind.call,
          responsibility: 'Is the called symbol in the pinned source.',
          evidenceClaimId: observation.id,
        });
        relationships.push({
          id: `call-${functionElementId}-${calleeElementId}`,
          scopeId: 'root',
          sourceElementId: functionElementId,
          targetElementId: calleeElementId,
          kind: 'calls',
          evidenceClaimId: observation.id,
        });
      }
      return { observation, elements: [...elements.values()], relationships };
    } finally {
      tree?.delete();
      parser.delete();
    }
  }
}
