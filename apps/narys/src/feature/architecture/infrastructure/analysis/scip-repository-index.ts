import { execFile } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { createInterface } from 'node:readline';
import { z } from 'zod';
import { LocalExtractionArtifacts } from './local-extraction-artifacts';
import { OnboardingDiscovery } from './onboarding-discovery';
import {
  RepositoryAnalysisPolicy,
  RepositoryAnalysisPolicyKind,
} from './repository-analysis-policy';
import type {
  AnalysisRunReference,
  ArtifactDigest,
  PinnedSourceCodeRepositorySource,
  RepositoryProjectIndexer,
  RepositoryIndexResult,
} from '../../application/repository-analysis';
import { GitTreePath } from '../../domain/git-tree-path';
import {
  AnalysisScopeStatus,
  RepositoryPolicyCoverageReason,
  projectIndexScopeId,
  type ProjectIndexCoverage,
  type TrackedRepositoryEntry,
} from '../../domain/repository-analysis';

const runFile = promisify(execFile);
const regular = new Set(['100644', '100755']);
const typescript = /\.[cm]?tsx?$/;
const javascript = /\.[cm]?jsx?$/;
const projectConfig = /(?:^|\/)tsconfig(?:\.[\w.-]+)?\.json$/;
const unsupported = /\.(?:py|go|rs|rb|java|cs|php|kt|kts|scala|swift|exs?|[ch]|cpp|hpp)$/;
const sandboxProfile = '(version 1) (allow default) (deny network*)';
const compilerImport = z.object({ from: z.string(), to: z.string(), specifier: z.string() });
const postingPage = z.object({
  path: z.string(),
  postings: z
    .array(
      z.object({
        symbol: z.string().min(1),
        kind: z.enum(['definition', 'reference']),
        startByte: z.number().int().nonnegative(),
        endByte: z.number().int().positive(),
      }),
    )
    .max(128),
});
const childResult = z.object({
  documents: z.array(z.string()),
  emptyPaths: z.array(z.string()),
  selectedPaths: z.array(z.string()).nullable(),
  rootPaths: z.array(z.string()).nullable(),
  imports: z.array(compilerImport),
  status: z.enum(['checked', 'unresolved', 'failed', 'solution']),
});
const compilerProbe = z.object({ projects: z.array(z.string()), requested: z.array(z.string()) });

interface Project {
  readonly label: string;
  readonly config: string;
  readonly root: string;
}

interface ProjectResult {
  readonly project: Project;
  /** Solution configs select no files and delegate coverage to their referenced projects. */
  readonly coverage: ProjectIndexCoverage | null;
  readonly examinedPaths: readonly string[];
  /** Repository paths selected by the compiler, including imports. Null means selection is unknown. */
  readonly selectedPaths: readonly string[] | null;
  readonly rootPaths: readonly string[] | null;
  readonly onboardingPaths?: readonly string[];
  readonly postingPages?: readonly { readonly path: string; readonly digest: ArtifactDigest }[];
  readonly imports: readonly z.infer<typeof compilerImport>[];
}

interface IndexTool {
  readonly node: string;
  readonly directory: string;
  readonly source: string;
  readonly outputDirectory: string;
  readonly signal: AbortSignal;
  readonly commit: string;
}

interface SourceEntry {
  readonly path: string;
  readonly tracked: TrackedRepositoryEntry;
  readonly canStage: boolean;
}

/** Identifies the source policy recorded alongside the sealed project assignments. */
interface ManifestPolicy {
  readonly kind: RepositoryAnalysisPolicyKind;
  readonly configurationBlob: string | null;
  readonly ignoreBlob: string | null;
}

// Evaluates trusted compiler and indexer APIs. Target modules and configuration are only read as data.
const childScript = String.raw`
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const [tool, fixture, operation, input, output] = process.argv.slice(1);
const toolRequire = createRequire(path.join(tool, 'package.json'));
const entry = toolRequire.resolve('@sourcegraph/scip-typescript/dist/src/main.js');
const toolVersion = require(path.resolve(path.dirname(entry), '../package.json')).version;
const ts = createRequire(entry)('typescript');
if (toolVersion !== '0.4.0' || ts.version !== '5.9.3' || !/^v(22|24)\./.test(process.version)) {
  throw new Error('Unsupported SCIP toolchain.');
}
const withinFixture = file => {
  const relative = path.relative(fixture, file);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
};
const relativePath = file => path.relative(fixture, file).split(path.sep).join('/');
const host = { ...ts.sys, onUnRecoverableConfigFileDiagnostic() {} };
const readConfig = (file, configHost, cache) => withinFixture(file)
  ? ts.getParsedCommandLineOfConfigFile(file, {}, configHost, cache)
  : undefined;
const referencePaths = config => (config?.projectReferences ?? [])
  .map(reference => ts.resolveProjectReferencePath(reference));

if (operation === 'discover' || operation === 'probe') {
  const specification = JSON.parse(fs.readFileSync(input, 'utf8'));
  const probe = operation === 'probe';
  const queue = probe ? specification.projects : specification;
  const requested = new Set();
  const files = new Set(probe ? specification.files : []);
  const directories = new Map();
  const children = directory => {
    if (!directories.has(directory)) directories.set(directory, { files: [], directories: [] });
    return directories.get(directory);
  };
  for (const file of files) {
    let parent = path.posix.dirname(file);
    children(parent).files.push(path.posix.basename(file));
    while (parent !== '.') {
      const higher = path.posix.dirname(parent);
      const entry = children(higher);
      const name = path.posix.basename(parent);
      if (entry.directories.includes(name)) break;
      entry.directories.push(name);
      parent = higher;
    }
  }
  const relativeKey = file => relativePath(file) || '.';
  const compilerDirectory = path.dirname(ts.getDefaultLibFilePath({}));
  const trusted = file => file === compilerDirectory || file.startsWith(compilerDirectory + path.sep);
  const compilerHost = probe ? {
    ...host,
    realpath: file => file,
    fileExists: file => withinFixture(file) ? files.has(relativeKey(file)) : trusted(file) && host.fileExists(file),
    directoryExists: file => withinFixture(file) ? directories.has(relativeKey(file)) : trusted(file) && host.directoryExists(file),
    getDirectories: directory => withinFixture(directory) ? (directories.get(relativeKey(directory))?.directories ?? []) : [],
    readDirectory: (directory, extensions, excludes, includes, depth) => withinFixture(directory)
      ? ts.matchFiles(directory, extensions, excludes, includes, true, fixture, depth,
          entry => directories.get(relativeKey(entry)) ?? { files: [], directories: [] }, file => file)
      : [],
    readFile: file => {
      if (!withinFixture(file)) return trusted(file) ? host.readFile(file) : undefined;
      const name = relativeKey(file);
      if (!files.has(name)) return undefined;
      const content = host.readFile(file);
      if (content === undefined) requested.add(name);
      return content;
    },
  } : host;
  const queued = new Set(queue);
  const inherited = new Set();
  const referenced = new Set();
  // Resolve configuration relationships without enumerating each project's sources.
  const discoveryHost = { ...compilerHost, readDirectory: () => [] };
  const cache = new Map();
  for (const candidate of queue) {
    const config = readConfig(path.resolve(fixture, candidate), discoveryHost, cache);
    for (const file of config?.options.configFile?.extendedSourceFiles ?? []) {
      if (withinFixture(file)) inherited.add(relativePath(file));
    }
    for (const file of referencePaths(config).filter(withinFixture)) {
      const target = relativePath(file);
      referenced.add(target);
      if (probe && (!files.has(target) || !specification.directories.some(root => target.startsWith(root + '/')))) continue;
      if (queued.has(target)) continue;
      queued.add(target);
      queue.push(target);
    }
  }
  const projects = queue.filter(candidate => {
    if (!inherited.has(candidate) || referenced.has(candidate) || (!probe && path.basename(candidate) === 'tsconfig.json')) {
      return true;
    }
    // Inspect declared selectors. The parsed options may contain inherited selectors.
    const { config, error } = ts.readConfigFile(path.resolve(fixture, candidate), compilerHost.readFile);
    return error !== undefined || ['files', 'include', 'references'].some(key => Object.hasOwn(config ?? {}, key));
  });
  if (probe && requested.size === 0) {
    for (const project of projects) {
      const file = path.resolve(fixture, project);
      const config = readConfig(file, compilerHost);
      if (!config) continue;
      const options = { ...config.options, noEmit: true };
      const programHost = {
        ...ts.createCompilerHost(options), ...compilerHost,
        getCurrentDirectory: () => fixture,
        useCaseSensitiveFileNames: () => true,
        getCanonicalFileName: name => name,
        useSourceOfProjectReferenceRedirect: () => true,
        getSourceFile: (name, language) => {
          const text = compilerHost.readFile(name);
          return text === undefined ? undefined : ts.createSourceFile(name, text, language);
        },
      };
      const root = path.dirname(file) + path.sep;
      ts.createProgram({ rootNames: config.fileNames.filter(name => name.startsWith(root)),
        options, projectReferences: config.projectReferences, host: programHost });
    }
  }
  fs.writeFileSync(1, JSON.stringify(probe ? { projects, requested: [...requested] } : projects) + '\n');
  process.exit(0);
}

const configFile = input;
const config = readConfig(configFile, host);
const references = referencePaths(config).filter(withinFixture);
const report = (status, documents = [], selectedPaths = null, emptyPaths = [], rootPaths = null, imports = []) =>
  console.log(JSON.stringify({ documents, selectedPaths, emptyPaths, rootPaths, imports, status }));
const incompleteReferences = references.length !== (config?.projectReferences?.length ?? 0);

if (!config || config.errors.some(d => d.category === ts.DiagnosticCategory.Error && d.code !== 18003)) {
  report('unresolved');
} else if (config.fileNames.length === 0 && references.length > 0) {
  // A solution groups projects. Its children are indexed independently.
  report(incompleteReferences ? 'unresolved' : 'solution', [], []);
} else {
  try {
    const program = ts.createProgram({
      rootNames: config.fileNames,
      options: { ...config.options, noEmit: true, noCheck: false, noUncheckedSideEffectImports: true },
      projectReferences: config.projectReferences,
    });
    const compilerErrors = ts.getPreEmitDiagnostics(program)
      .some(d => d.category === ts.DiagnosticCategory.Error);
    const sources = program.getSourceFiles().filter(file => withinFixture(file.fileName));
    const toRelative = file => relativePath(file.fileName);
    const selectedPaths = sources.map(toRelative);
    const imports = sources.flatMap(file => file.statements.flatMap(statement => {
      if (ts.isImportDeclaration(statement)) {
        const clause = statement.importClause;
        const bindings = clause?.namedBindings;
        if (clause?.isTypeOnly || (!clause?.name && bindings && ts.isNamedImports(bindings)
          && bindings.elements.length > 0 && bindings.elements.every(item => item.isTypeOnly))) return [];
      } else if (!ts.isExportDeclaration(statement) || statement.isTypeOnly
        || (statement.exportClause && ts.isNamedExports(statement.exportClause)
          && statement.exportClause.elements.length > 0 && statement.exportClause.elements.every(item => item.isTypeOnly))) return [];
      const specifier = statement.moduleSpecifier;
      if (!specifier || !ts.isStringLiteral(specifier)) return [];
      // The pinned TypeScript build preserves its program-level resolution, including project redirects.
      const target = program.getResolvedModuleFromModuleSpecifier(specifier, file)?.resolvedModule;
      return target && !target.isExternalLibraryImport && withinFixture(target.resolvedFileName)
        ? [{ from: toRelative(file), to: relativePath(target.resolvedFileName), specifier: specifier.text }]
        : [];
    }));
    // SCIP may omit files with no statements. The compiler still examined them.
    const emptyPaths = sources.filter(file => file.statements.length === 0).map(toRelative);
    const examinedWithoutIndex = new Set(emptyPaths.map(file => path.resolve(fixture, file)));
    // SCIP normally folds referenced projects into the requested index. Seed its visited
    // set so this artifact contains the requested project's documents only.
    const options = {
      cwd: fixture, output, progressBar: false, maxFileByteSizeNumber: 1048576,
      indexedProjects: new Set((config.projectReferences ?? []).map(reference => reference.path)),
    };
    options.indexedProjects.delete(configFile);
    require(entry).indexCommand([configFile], options);
    const { scip } = require(path.join(path.dirname(entry), 'scip.js'));
    const index = scip.Index.deserializeBinary(new Uint8Array(fs.readFileSync(output)));
    const sourceByPath = new Map(sources.map(file => [toRelative(file), file]));
    const postingStream = fs.openSync(output + '.postings', 'w');
    try {
      for (const document of index.documents) {
        const file = sourceByPath.get(document.relative_path);
        if (!file) continue;
        const offsets = file.getLineStarts();
        const lineBytes = [];
        let nextLine = 0;
        const byteOffset = (line, character) => {
          const end = offsets[line + 1] ?? file.text.length;
          const start = offsets[line];
          if (start === undefined || character < 0 || start + character > end) return undefined;
          while (nextLine <= line) {
            lineBytes[nextLine] = nextLine === 0 ? 0 : lineBytes[nextLine - 1] +
              Buffer.byteLength(file.text.slice(offsets[nextLine - 1], offsets[nextLine]));
            nextLine += 1;
          }
          return lineBytes[line] + Buffer.byteLength(file.text.slice(start, start + character));
        };
        let postings = [];
        const flush = () => {
          if (postings.length) fs.writeSync(postingStream, JSON.stringify({ path: document.relative_path, postings }) + '\n');
          postings = [];
        };
        for (const occurrence of document.occurrences) {
          if (!occurrence.symbol || occurrence.symbol.startsWith('local ')) continue;
          const [line, start, endOrLine, endCharacter] = occurrence.range;
          const startByte = byteOffset(line, start);
          const endByte = endCharacter === undefined ? byteOffset(line, endOrLine) : byteOffset(endOrLine, endCharacter);
          if (startByte === undefined || endByte === undefined || endByte <= startByte) continue;
          postings.push({ symbol: occurrence.symbol, kind: (occurrence.symbol_roles & scip.SymbolRole.Definition) ? 'definition' : 'reference', startByte, endByte });
          if (postings.length === 128) flush();
        }
        flush();
      }
    } finally { fs.closeSync(postingStream); }
    const documents = index.documents
      .filter(document => document.occurrences.length > 0)
      .map(document => document.relative_path);
    const indexedPaths = new Set(documents.map(file => path.resolve(fixture, file)));
    const incomplete = compilerErrors || incompleteReferences || config.fileNames.length === 0
      || config.fileNames.some(file => !indexedPaths.has(file) && !examinedWithoutIndex.has(file));
    report(incomplete ? 'unresolved' : 'checked', documents, selectedPaths, emptyPaths, config.fileNames.filter(withinFixture).map(relativePath), imports);
  } catch {
    report('failed');
  }
}
`;

/** Discovers TypeScript projects and verifies their coverage with the isolated, pinned SCIP toolchain. */
export class ScipRepositoryIndex implements RepositoryProjectIndexer {
  constructor(
    private readonly options: {
      readonly node?: string | undefined;
      readonly toolDirectory?: string | undefined;
      readonly artifacts: string;
      readonly readFile: PinnedSourceCodeRepositorySource['readFile'];
    },
  ) {}

  /** Saves a run-bound index manifest with each project outcome and usable SCIP artifact. */
  async index(
    run: AnalysisRunReference,
    inventory: readonly TrackedRepositoryEntry[],
    signal: AbortSignal,
    inventoryDigest: ArtifactDigest,
  ): Promise<RepositoryIndexResult> {
    const policy = await RepositoryAnalysisPolicy.read({
      run,
      entries: inventory,
      inventory: inventoryDigest,
      readFile: this.options.readFile,
      signal,
    });
    if (policy.kind === RepositoryAnalysisPolicyKind.Failed) {
      const coverage = [
        {
          project: policy.file,
          status: AnalysisScopeStatus.Failed,
          reason: policy.reason,
          index: null,
        },
      ];
      return this.seal(
        run,
        inventoryDigest,
        {
          kind: policy.kind,
          configurationBlob: inventory.find(({ path }) => path === 'narys.toml')?.objectId ?? null,
          ignoreBlob: inventory.find(({ path }) => path === '.narysignore')?.objectId ?? null,
        },
        coverage,
        [],
      );
    }
    const { ignores } = policy;
    const coverage: ProjectIndexCoverage[] = [];
    const trackedDirectories = new Set(
      policy.kind === RepositoryAnalysisPolicyKind.Configured
        ? inventory
            .filter(({ mode }) => mode === '040000')
            .map(({ path }) => GitTreePath.toText(path))
        : [],
    );
    const directories =
      policy.kind === RepositoryAnalysisPolicyKind.Configured
        ? policy.directories.filter((path) => {
            if (ignores(`${path}/`)) {
              coverage.push({
                project: path,
                status: AnalysisScopeStatus.Unexamined,
                reason: 'excluded-by-narysignore',
                index: null,
              });
              return false;
            }
            if (!trackedDirectories.has(path)) {
              coverage.push({
                project: path,
                status: AnalysisScopeStatus.Unexamined,
                reason: RepositoryPolicyCoverageReason.DirectoryUnavailable,
                index: null,
              });
              return false;
            }
            return true;
          })
        : null;
    const selectedDirectories = new Set(directories);
    const inScope = (path: string) =>
      directories === null || selectedDirectories.has(owningScope(path, selectedDirectories));
    const trackedSources: SourceEntry[] = inventory
      .filter((entry) => regular.has(entry.mode))
      .map((tracked) => {
        const path = GitTreePath.toText(tracked.path);
        return {
          path: path ?? GitTreePath.display(tracked.path),
          tracked,
          canStage: path !== undefined,
        };
      })
      .filter(
        ({ path }) =>
          !path.split('/').some((part) => ['.git', 'node_modules'].includes(part.toLowerCase())),
      );
    const declaredRoots = new Set(
      trackedSources.flatMap(({ path }) =>
        projectConfig.test(path) || basename(path) === 'package.json' ? [dirname(path)] : [],
      ),
    );
    const excludedScopes = new Set(
      coverage
        .filter(({ reason }) => reason === 'excluded-by-narysignore')
        .map(({ project }) => project),
    );
    const excludedPaths = new Map<string, string[]>();
    const compilerEntries = trackedSources.filter(({ path, tracked }) => {
      if (!ignores(path)) return true;
      const group =
        [...excludedScopes].find((scope) => path.startsWith(`${scope}/`)) ??
        owningScope(path, declaredRoots);
      if (inScope(path)) excludedScopes.add(group);
      const paths = excludedPaths.get(group) ?? [];
      paths.push(tracked.path);
      excludedPaths.set(group, paths);
      return false;
    });
    const sourceEntries = compilerEntries.filter(({ path }) => inScope(path));
    const packageRoots = new Set(
      sourceEntries
        .filter(({ path }) => basename(path) === 'package.json')
        .map(({ path }) => dirname(path)),
    );
    const projects = sourceEntries
      .filter(({ path }) => projectConfig.test(path))
      .map(({ path }) => compilerProject(path))
      .sort((left, right) => left.label.localeCompare(right.label));
    const unsupportedScopes = new Set(
      sourceEntries
        .filter(({ path }) => unsupported.test(path))
        .map(({ path }) => owningScope(path, packageRoots)),
    );
    for (const project of unsupportedScopes)
      coverage.push({
        project,
        status: AnalysisScopeStatus.Unsupported,
        reason: 'unsupported-language',
        index: null,
      });
    for (const project of excludedScopes) {
      if (
        coverage.some(
          (outcome) => outcome.project === project && outcome.reason === 'excluded-by-narysignore',
        )
      )
        continue;
      coverage.push({
        project,
        status: AnalysisScopeStatus.Unexamined,
        reason: 'excluded-by-narysignore',
        index: null,
      });
    }
    for (const [position, outcome] of coverage.entries()) {
      if (outcome.reason !== 'excluded-by-narysignore') continue;
      coverage[position] = {
        ...outcome,
        affectedPaths: (excludedPaths.get(outcome.project) ?? []).toSorted(),
      };
    }
    const results = await this.indexProjects(
      run,
      inventoryDigest,
      compilerEntries,
      projects,
      packageRoots,
      signal,
      directories,
    );
    const compilerRoots = new Set(results.map(({ project }) => project.root));
    const owners = new Set([...packageRoots, ...compilerRoots]);
    const examinedPaths = new Set(results.flatMap((result) => result.examinedPaths));
    const selectedPaths = new Set(results.flatMap((result) => result.selectedPaths ?? []));
    const rootsWithUnknownSelection = new Set(
      results
        .filter(({ selectedPaths }) => selectedPaths === null)
        .map(({ project }) => project.root),
    );
    const unresolvedScopes = new Set<string>();
    const outsideCompilerScopes = new Map<string, string[]>();
    for (const { path, tracked } of sourceEntries) {
      const isTypeScript = typescript.test(path);
      if (examinedPaths.has(path) || (!isTypeScript && !javascript.test(path))) continue;
      const scope = owningScope(path, owners);
      const knownSelection = compilerRoots.has(scope) && !rootsWithUnknownSelection.has(scope);
      if (!selectedPaths.has(path) && (knownSelection || !isTypeScript)) {
        const paths = outsideCompilerScopes.get(scope) ?? [];
        paths.push(tracked.path);
        outsideCompilerScopes.set(scope, paths);
      } else unresolvedScopes.add(scope);
    }
    const coveredLabels = new Set<string>();
    const rootsWithGaps = new Set<string>();
    for (const { project, coverage: outcome } of results) {
      if (outcome === null) continue;
      coveredLabels.add(outcome.project);
      if (outcome.status !== AnalysisScopeStatus.Checked) rootsWithGaps.add(project.root);
      coverage.push(
        outcome.status === AnalysisScopeStatus.Checked && unresolvedScopes.has(outcome.project)
          ? { ...missing(outcome.project), index: outcome.index }
          : outcome,
      );
    }
    for (const scope of unresolvedScopes) {
      if (!coveredLabels.has(scope) && !rootsWithGaps.has(scope)) coverage.push(missing(scope));
    }
    const unexaminedRoots = new Set(
      results
        .filter(({ coverage }) => coverage?.status === AnalysisScopeStatus.Unexamined)
        .map(({ project }) => project.root),
    );
    for (const [project, affectedPaths] of outsideCompilerScopes) {
      if (unexaminedRoots.has(project)) continue;
      coverage.push({
        project,
        status: AnalysisScopeStatus.Unexamined,
        reason: 'outside-typescript-project',
        index: null,
        affectedPaths,
      });
    }
    if (directories !== null) {
      for (const project of directories) {
        const explains = (root: string) => root === project || root.startsWith(`${project}/`);
        if (
          results.some(
            ({ project: entry, coverage: outcome }) => outcome && explains(entry.root),
          ) ||
          coverage.some(
            (outcome) =>
              explains(outcome.project) &&
              (outcome.status === AnalysisScopeStatus.Unsupported ||
                outcome.reason === 'excluded-by-narysignore'),
          )
        )
          continue;
        coverage.push({
          project,
          status: AnalysisScopeStatus.Unexamined,
          reason: RepositoryPolicyCoverageReason.NoSupportedProject,
          index: null,
        });
      }
      if (
        !results.some(
          ({ coverage: outcome, rootPaths, project }) =>
            outcome?.index && rootPaths?.some((path) => path.startsWith(`${project.root}/`)),
        )
      ) {
        coverage.push({
          project: '.',
          status: AnalysisScopeStatus.Unexamined,
          reason: RepositoryPolicyCoverageReason.NoEligibleProjects,
          index: null,
        });
      }
    }
    coverage.sort((left, right) => left.project.localeCompare(right.project));
    if (
      directories === null &&
      policy.configurationBlob === null &&
      excludedScopes.size === 0 &&
      coverage.every((outcome) => outcome.index === null)
    )
      return { coverage, index: null };
    return this.seal(run, inventoryDigest, policy, coverage, results);
  }

  private async seal(
    run: AnalysisRunReference,
    inventory: ArtifactDigest,
    { kind, configurationBlob, ignoreBlob }: ManifestPolicy,
    coverage: readonly ProjectIndexCoverage[],
    results: readonly ProjectResult[],
  ): Promise<RepositoryIndexResult> {
    const configured = kind === RepositoryAnalysisPolicyKind.Configured;
    const projects = new Map(
      results.filter((entry) => entry.coverage?.index).map((entry) => [entry.project.label, entry]),
    );
    const roots = new Set([...projects.values()].map(({ project }) => project.root));
    const scopes = coverage.map((outcome) => {
      const project = outcome.index ? projects.get(outcome.project) : undefined;
      const sourcePaths = configured
        ? project?.selectedPaths?.filter(
            (path) => owningScope(path, roots) === project.project.root,
          )
        : project?.rootPaths;
      return {
        id: projectIndexScopeId(outcome),
        ...outcome,
        ...(project &&
          sourcePaths && {
            config: project.project.config,
            sourcePaths,
            imports: project.imports,
            ...(project.postingPages?.length && { postingPages: project.postingPages }),
            ...(project.onboardingPaths?.length && { onboardingPaths: project.onboardingPaths }),
          }),
      };
    });
    const index = await new LocalExtractionArtifacts(this.options.artifacts).write(
      Buffer.from(
        JSON.stringify({
          version: 3,
          run,
          inventory,
          policy: { kind, configurationBlob, ignoreBlob },
          scopes,
        }),
      ),
    );
    return { coverage, index };
  }

  private async indexProjects(
    run: AnalysisRunReference,
    digest: ArtifactDigest,
    entries: readonly SourceEntry[],
    projects: readonly Project[],
    packageRoots: ReadonlySet<string>,
    signal: AbortSignal,
    directories: readonly string[] | null,
  ): Promise<readonly ProjectResult[]> {
    if (projects.length === 0) return [];
    const node = this.options.node;
    const tool = this.options.toolDirectory;
    if (process.platform !== 'darwin' || !node || !tool || !isAbsolute(node) || !isAbsolute(tool))
      return projects.map((project) => ({
        project,
        coverage: { ...unavailable(project.label), status: AnalysisScopeStatus.Unexamined },
        examinedPaths: [],
        selectedPaths: null,
        rootPaths: null,
        imports: [],
      }));

    const stage = await mkdtemp(join(tmpdir(), 'narys-scip-'));
    const results: ProjectResult[] = [];
    let queue = projects;
    let completed = 0;
    try {
      const fixture = await realpath(stage);
      const source = join(fixture, 'source');
      const outputDirectory = join(fixture, 'output');
      const toolPath = await realpath(tool);
      await mkdir(source);
      await mkdir(outputDirectory);
      const sources = entries.filter(({ path }) =>
        /\.(?:[cm]?tsx?|[cm]?jsx?|jsonc?|css|scss|sass)$/.test(path),
      );
      const blockedPaths = collidingPaths(sources);
      const failedPaths = new Set<string>();
      const seen = new Set<string>();
      const stageSources = async (needed: readonly SourceEntry[]) => {
        for (let start = 0; start < needed.length; start += 12) {
          signal.throwIfAborted();
          const batch = needed.slice(start, start + 12);
          // Drain all started work before cleanup, even when an individual write fails.
          const outcomes = await Promise.allSettled(
            batch.map(async ({ path, tracked, canStage }) => {
              const destination = resolve(source, path);
              const location = relative(source, destination);
              if (
                !canStage ||
                blockedPaths.has(path) ||
                !location ||
                location === '..' ||
                location.startsWith('..' + sep) ||
                isAbsolute(location)
              ) {
                throw new Error('This tracked path cannot be staged safely.');
              }
              const bytes = await this.options.readFile({
                run,
                path: { kind: 'inventory', value: tracked.path },
                inventory: digest,
                signal,
              });
              if (bytes === undefined) throw new Error('Pinned source file is unavailable.');
              await mkdir(dirname(destination), { recursive: true });
              await writeFile(destination, bytes, { flag: 'wx' });
            }),
          );
          signal.throwIfAborted();
          for (const [position, outcome] of outcomes.entries()) {
            const entry = batch[position];
            if (!entry) continue;
            seen.add(entry.path);
            if (outcome.status === 'rejected') failedPaths.add(entry.path);
          }
        }
      };
      const indexTool = {
        node,
        directory: toolPath,
        source,
        outputDirectory,
        signal,
        commit: run.source.commit,
      };
      const candidates = join(outputDirectory, 'projects.json');
      const configs = projects.map(({ config }) => config);
      if (directories === null) {
        await stageSources(sources);
        await writeFile(candidates, JSON.stringify(configs));
        queue = z
          .array(z.string())
          .parse(await this.runIndexTool(indexTool, ['discover', candidates]))
          .map(compilerProject);
      } else {
        const allowed = new Map(
          sources
            .filter((entry) => entry.canStage && !blockedPaths.has(entry.path))
            .map((entry) => [entry.path, entry]),
        );
        for (const config of configs) if (!allowed.has(config)) failedPaths.add(config);
        await writeFile(
          candidates,
          JSON.stringify({ projects: configs, files: [...allowed.keys()], directories }),
        );
        for (;;) {
          signal.throwIfAborted();
          const probe = compilerProbe.parse(
            await this.runIndexTool(indexTool, ['probe', candidates]),
          );
          const needs = [...new Set(probe.requested)].flatMap((path) => {
            const entry = allowed.get(path);
            return entry && !seen.has(path) ? [entry] : [];
          });
          if (needs.length === 0) {
            queue = probe.projects
              .filter((path) => directories.some((directory) => path.startsWith(`${directory}/`)))
              .map(compilerProject);
            break;
          }
          await stageSources(needs);
        }
      }
      const roots = new Set(queue.map(({ root }) => root));
      const packages = new Set(queue.map(({ root }) => join(root, 'package.json')));
      await stageSources(
        sources.filter((entry) => packages.has(entry.path) && !seen.has(entry.path)),
      );
      for (const project of queue) {
        signal.throwIfAborted();
        const output = join(outputDirectory, completed + '.scip');
        results.push(
          failedPaths.has(project.config)
            ? unavailableProject(project)
            : await this.runProject(indexTool, project, output, roots, seen),
        );
        completed++;
      }
      const owners = new Set([...packageRoots, ...queue.map(({ root }) => root)]);
      const failedScopes = new Set([...failedPaths].map((path) => owningScope(path, owners)));
      return results.map((result) =>
        failedScopes.has(result.project.root) ? unavailableProject(result.project) : result,
      );
    } catch (error) {
      if (signal.aborted) throw error;
      return [...results, ...queue.slice(completed).map(unavailableProject)];
    } finally {
      await rm(stage, { recursive: true, force: true });
    }
  }

  private async runProject(
    tool: IndexTool,
    project: Project,
    output: string,
    roots: ReadonlySet<string>,
    staged: ReadonlySet<string>,
  ): Promise<ProjectResult> {
    try {
      const result = childResult.parse(
        await this.runIndexTool(tool, ['index', resolve(tool.source, project.config), output]),
      );
      const { documents, emptyPaths, selectedPaths, rootPaths, imports, status } = result;
      if (status === 'solution') {
        return { project, coverage: null, examinedPaths: [], selectedPaths, rootPaths, imports };
      }
      if (status === 'failed') return unavailableProject(project);
      const artifacts = new LocalExtractionArtifacts(this.options.artifacts);
      const index = documents.length > 0 ? await artifacts.write(await readFile(output)) : null;
      const coverage =
        status === 'unresolved'
          ? { ...missing(project.label), index }
          : { project: project.label, status: AnalysisScopeStatus.Checked, reason: null, index };
      const onboardingPaths = await this.onboardingPaths(
        tool,
        project,
        selectedPaths ?? [],
        roots,
        staged,
        imports,
      );
      return {
        project,
        coverage,
        onboardingPaths,
        ...(index && { postingPages: await this.postingPages(output, index, tool, artifacts) }),
        examinedPaths: [...documents, ...emptyPaths],
        selectedPaths,
        rootPaths,
        imports,
      };
    } catch (error) {
      if (tool.signal.aborted) throw error;
      return unavailableProject(project);
    }
  }

  private async postingPages(
    output: string,
    index: ArtifactDigest,
    tool: IndexTool,
    artifacts: LocalExtractionArtifacts,
  ): Promise<NonNullable<ProjectResult['postingPages']>> {
    const stream = createReadStream(output + '.postings');
    const lines = createInterface({ input: stream, crlfDelay: Infinity });
    const pages = [];
    try {
      for await (const line of lines) {
        tool.signal.throwIfAborted();
        const page = postingPage.parse(JSON.parse(line));
        const digest = await artifacts.write(
          Buffer.from(JSON.stringify({ ...page, index, commit: tool.commit })),
        );
        pages.push({ path: page.path, digest });
      }
      return pages;
    } finally {
      lines.close();
      stream.destroy();
    }
  }

  private async onboardingPaths(
    tool: IndexTool,
    project: Project,
    paths: readonly string[],
    roots: ReadonlySet<string>,
    staged: ReadonlySet<string>,
    imports: readonly z.infer<typeof compilerImport>[],
  ): Promise<readonly string[]> {
    const packagePath = join(project.root, 'package.json');
    if (!staged.has(packagePath) || paths.length > 240) return [];
    const selected = [
      packagePath,
      ...paths.filter(
        (path) =>
          staged.has(path) && owningScope(path, roots) === project.root && typescript.test(path),
      ),
    ];
    const sources = new Map<string, string>();
    let total = 0;
    try {
      for (const path of selected) {
        tool.signal.throwIfAborted();
        const file = resolve(tool.source, path);
        if (!file.startsWith(tool.source + sep)) return [];
        const { size } = await stat(file);
        total += size;
        if (total > 2_000_000) return [];
        sources.set(path, await readFile(file, 'utf8'));
      }
      return OnboardingDiscovery.preferredPaths(project.root, sources, imports);
    } catch (error) {
      if (tool.signal.aborted) throw error;
      return [];
    }
  }

  private async runIndexTool(tool: IndexTool, args: string[]): Promise<unknown> {
    const { node, directory, source, outputDirectory, signal } = tool;
    const { stdout } = await runFile(
      '/usr/bin/sandbox-exec',
      [
        '-p',
        sandboxProfile,
        node,
        '--permission',
        `--allow-fs-read=${directory}`,
        `--allow-fs-read=${source}`,
        `--allow-fs-read=${outputDirectory}`,
        `--allow-fs-write=${outputDirectory}`,
        '--eval',
        childScript,
        '--',
        directory,
        source,
        ...args,
      ],
      {
        cwd: directory,
        env: { NODE_ENV: 'production', PATH: '/usr/bin:/bin', TMPDIR: outputDirectory },
        signal,
        maxBuffer: 32 * 1024 * 1024,
      },
    );
    return JSON.parse(stdout.trim().split('\n').at(-1) ?? 'null');
  }
}

function compilerProject(config: string): Project {
  const root = dirname(config);
  return { label: basename(config) === 'tsconfig.json' ? root : config, config, root };
}

function unavailableProject(project: Project): ProjectResult {
  return {
    project,
    coverage: unavailable(project.label),
    examinedPaths: [],
    selectedPaths: null,
    rootPaths: null,
    imports: [],
  };
}

function owningScope(path: string, roots: ReadonlySet<string>): string {
  let directory = dirname(path);
  // A root configuration can own its own source. A separately declared package wins when closer.
  while (directory !== '.' && !roots.has(directory)) directory = dirname(directory);
  if (roots.has(directory)) return directory;
  const separator = path.indexOf('/');
  return separator === -1 ? '.' : path.slice(0, separator);
}

/** Rejects all paths that cannot coexist on the case-insensitive staging filesystem. */
function collidingPaths(entries: readonly SourceEntry[]): ReadonlySet<string> {
  const byFoldedPrefix = new Map<string, string>();
  const collisions = new Set<string>();
  for (const { path } of entries) {
    for (const prefix of pathPrefixes(path)) {
      const folded = prefix.normalize('NFD').toLowerCase();
      const prior = byFoldedPrefix.get(folded);
      if (prior === undefined) byFoldedPrefix.set(folded, prefix);
      else if (prior !== prefix) collisions.add(folded);
    }
  }
  return new Set(
    entries
      .filter(({ path }) =>
        pathPrefixes(path).some((prefix) => collisions.has(prefix.normalize('NFD').toLowerCase())),
      )
      .map(({ path }) => path),
  );
}

function pathPrefixes(path: string): string[] {
  const segments = path.split('/');
  return segments.map((_, index) => segments.slice(0, index + 1).join('/'));
}

function missing(project: string): ProjectIndexCoverage {
  return {
    project,
    status: AnalysisScopeStatus.Unresolved,
    reason: 'missing-build-context',
    index: null,
  };
}

function unavailable(project: string): ProjectIndexCoverage {
  return { project, status: AnalysisScopeStatus.Failed, reason: 'index-unavailable', index: null };
}
