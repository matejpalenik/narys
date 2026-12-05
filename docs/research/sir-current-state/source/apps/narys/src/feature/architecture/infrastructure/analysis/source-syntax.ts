import { fileURLToPath } from 'node:url';
import { Language, Parser, type Node } from 'web-tree-sitter';
import type { RepositoryReadFile } from '../../application/repository-reader';

/** The code grammars supported by the bounded source checks. */
export const SourceLanguage = Object.freeze({
  python: 'python',
  typescript: 'typescript',
  tsx: 'tsx',
} as const);
export type SourceLanguage = (typeof SourceLanguage)[keyof typeof SourceLanguage];

const maxFiles = 80;
const maxFileBytes = 256_000;
const maxTotalBytes = 1_500_000;
const pythonWasm = fileURLToPath(import.meta.resolve('tree-sitter-python/tree-sitter-python.wasm'));
const typescriptWasm = fileURLToPath(
  import.meta.resolve('tree-sitter-typescript/tree-sitter-typescript.wasm'),
);
const tsxWasm = fileURLToPath(import.meta.resolve('tree-sitter-typescript/tree-sitter-tsx.wasm'));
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

/** Reads pinned source as syntax with bounded input and no execution of repository code. */
export class SourceSyntax {
  private static languages: Promise<Readonly<Record<SourceLanguage, Language>>> | undefined;

  private constructor() {}

  /** Checks the source inventory bound before any parsing. */
  static withinBounds(files: readonly RepositoryReadFile[]): boolean {
    return (
      files.length <= maxFiles &&
      files.reduce((total, file) => total + Buffer.byteLength(file.content), 0) <= maxTotalBytes
    );
  }

  /** Checks the byte bound for an individual source file. */
  static boundedFile(file: RepositoryReadFile): boolean {
    return Buffer.byteLength(file.content) <= maxFileBytes;
  }

  /** Selects a grammar by the path extension supplied by the repository reader. */
  static language(path: string): SourceLanguage | undefined {
    if (path.endsWith('.py')) return SourceLanguage.python;
    if (path.endsWith('.tsx')) return SourceLanguage.tsx;
    if (path.endsWith('.ts')) return SourceLanguage.typescript;
    return undefined;
  }

  /** Extracts facts from one error-free syntax tree and releases native parser resources. */
  static async inspect<T>(
    file: RepositoryReadFile,
    language: SourceLanguage,
    extract: (root: Node) => T,
  ): Promise<T | undefined> {
    if (!this.boundedFile(file)) return undefined;
    this.languages ??= this.loadLanguages();
    const loaded = await this.languages;
    const parser = new Parser();
    try {
      parser.setLanguage(loaded[language]);
      const tree = parser.parse(file.content);
      if (tree === null) return undefined;
      try {
        return tree.rootNode.hasError ? undefined : extract(tree.rootNode);
      } finally {
        tree.delete();
      }
    } finally {
      parser.delete();
    }
  }

  /** Finds the closest callable or class body that owns the syntax of a call. */
  static owner(node: Node, language: SourceLanguage): Node | undefined {
    const boundaries = language === SourceLanguage.python ? pythonBoundaries : typeScriptBoundaries;
    for (let parent = node.parent; parent !== null; parent = parent.parent) {
      if (boundaries.has(parent.type)) return parent;
    }
    return undefined;
  }

  /** Checks whether a call occurs inside its owner's body rather than in a default parameter. */
  static insideBody(node: Node, owner: Node): boolean {
    const body = owner.childForFieldName('body');
    return body !== null && node.startIndex >= body.startIndex && node.endIndex <= body.endIndex;
  }

  private static async loadLanguages(): Promise<Readonly<Record<SourceLanguage, Language>>> {
    await Parser.init();
    const [python, typescript, tsx] = await Promise.all([
      Language.load(pythonWasm),
      Language.load(typescriptWasm),
      Language.load(tsxWasm),
    ]);
    return { python, typescript, tsx };
  }
}
