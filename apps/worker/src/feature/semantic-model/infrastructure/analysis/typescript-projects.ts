import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix, relative, sep } from 'node:path';
import ts from 'typescript';

/** Compiler options and root files resolved from a pinned repository project. */
export interface TypeScriptProject {
  readonly rootFiles: readonly string[];
  readonly compilerOptions: ts.CompilerOptions;
}

interface ProjectSelection {
  readonly projects: readonly TypeScriptProject[];
  readonly issues: readonly string[];
}

/** Selects compiler programs from pinned configuration using TypeScript's own file selection. */
export class TypeScriptProjects {
  public static select(
    files: ReadonlyMap<string, string>,
    roots: readonly string[],
    virtualRoot: string,
  ): ProjectSelection {
    const initial = [...files.keys()]
      .filter((path) => posix.basename(path) === 'tsconfig.json')
      .sort();
    if (initial.length === 0)
      return { projects: [{ rootFiles: roots, compilerOptions: {} }], issues: [] };
    const tree = mkdtempSync(join(tmpdir(), 'narys-tsconfig-paths-'));
    try {
      // Only filenames are staged. All compiler reads resolve to the acquired byte map.
      for (const path of roots) {
        const name = join(tree, path);
        mkdirSync(dirname(name), { recursive: true });
        writeFileSync(name, '', { flag: 'wx' });
      }
      return TypeScriptProjects.#parse(initial, files, virtualRoot, tree);
    } finally {
      rmSync(tree, { recursive: true, force: true });
    }
  }

  static #parse(
    initial: readonly string[],
    files: ReadonlyMap<string, string>,
    virtualRoot: string,
    tree: string,
  ): ProjectSelection {
    const issues: string[] = [];
    function repositoryPath(path: string): string | undefined {
      const normalized = posix.resolve(virtualRoot, path);
      if (normalized === virtualRoot) return '';
      return normalized.startsWith(virtualRoot + '/')
        ? normalized.slice(virtualRoot.length + 1)
        : undefined;
    }
    function readFile(file: string): string | undefined {
      const path = repositoryPath(file);
      return path === undefined ? undefined : files.get(path);
    }
    const host: ts.ParseConfigFileHost = {
      useCaseSensitiveFileNames: true,
      getCurrentDirectory: () => virtualRoot,
      readFile,
      fileExists: (name) => readFile(name) !== undefined,
      readDirectory: (name, extensions, excludes, includes, depth) => {
        const path = repositoryPath(name);
        if (path === undefined) return [];
        const physical = join(tree, path);
        // Translate patterns in the virtual repository. An absolute external path
        // has no staged files even if the worker has that path on its host.
        const patterns = (items: readonly string[] | undefined) =>
          items?.flatMap((pattern) => {
            const target = repositoryPath(posix.resolve(name, pattern));
            return target === undefined ? [] : [join(tree, target)];
          });
        const selected = patterns(includes);
        if (includes !== undefined && selected?.length === 0) return [];
        return ts.sys
          .readDirectory(physical, extensions, patterns(excludes), selected, depth)
          .map((file) => virtualRoot + '/' + relative(tree, file).split(sep).join('/'));
      },
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
        issues.push('TypeScript configuration could not be read (TS' + diagnostic.code + ').');
      },
    };
    const queue = [...initial];
    const seen = new Set<string>();
    const projects: TypeScriptProject[] = [];
    for (const config of queue) {
      if (seen.has(config)) continue;
      seen.add(config);
      const parsed = ts.getParsedCommandLineOfConfigFile(posix.join(virtualRoot, config), {}, host);
      if (parsed === undefined) continue;
      for (const reference of parsed.projectReferences ?? []) {
        const path = repositoryPath(reference.path);
        const chosen = path?.endsWith('.json')
          ? path
          : path === undefined
            ? undefined
            : posix.join(path, 'tsconfig.json');
        if (chosen === undefined || !files.has(chosen))
          issues.push('A referenced TypeScript project is absent from the pinned input.');
        else queue.push(chosen);
      }
      if (parsed.errors.length > 0) {
        const codes = [...new Set(parsed.errors.map(({ code }) => code))].sort((a, b) => a - b);
        issues.push(
          'TypeScript project ' +
            config +
            ' has configuration diagnostics TS' +
            codes.join(', TS') +
            '.',
        );
        continue;
      }
      const rootFiles = parsed.fileNames
        .flatMap((name) => {
          const path = repositoryPath(name);
          return path !== undefined && files.has(path) ? [path] : [];
        })
        .sort();
      if (rootFiles.length > 0) projects.push({ rootFiles, compilerOptions: parsed.options });
    }
    return { projects, issues: [...new Set(issues)] };
  }
}
