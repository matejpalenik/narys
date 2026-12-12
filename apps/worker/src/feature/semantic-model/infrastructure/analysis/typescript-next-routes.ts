import { posix } from 'node:path';
import ts from 'typescript';
import type {
  IdentityKey,
  Record_Application,
  Record_Callable,
  Record_Operation,
  Record_SourceModule,
  RecordId,
  RecordKind,
} from '@narys/semantic-model';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import {
  AssociationKinds,
  ExtensionFields,
  FacetKinds,
  RecordKinds,
} from '@narys/semantic-model/vocabulary';
import type { StructuralKnowledge } from '../../domain/structural-knowledge';
import { TypeScriptFlowExpressions } from './typescript-flow-expressions';

const methods = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
const entryFile = /(?:^|\/)(?:route|page)\.[jt]sx?$/u;
const configFile = /(?:^|\/)next\.config\.[cm]?[jt]s$/u;
const packageName = /^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/u;

/** Pinned package and routing context shared by the entry page and registered operations. */
export interface NextRoutingApplication {
  readonly root: string;
  readonly packageSource: ts.SourceFile;
  readonly configSource?: ts.SourceFile;
  readonly directory: string;
  readonly basePath: string;
}

interface RoutePath {
  readonly template: string;
  readonly pattern: string;
  readonly dynamicSegments: readonly string[];
}

type MethodDeclaration = ts.FunctionDeclaration & { readonly name: ts.Identifier };

/** A route confirmed in one Next.js application and the ordinary method exports it declares. */
export interface NextRoute {
  readonly file: string;
  readonly application: NextRoutingApplication;
  readonly path: RoutePath;
  readonly handlers: readonly MethodDeclaration[];
}

/** The supported registrations and any checked limitation within one route module. */
interface NextRouteAssessment {
  readonly route?: NextRoute;
  readonly limitation?: string;
}

/** Establishes App Router registrations using pinned application configuration and method exports. */
export class TypeScriptNextRoutes {
  readonly #paths: ReadonlySet<string>;
  readonly #applications: Map<string, NextRoutingApplication | undefined> = new Map<
    string,
    NextRoutingApplication | undefined
  >();
  readonly #manifests: Map<string, ts.SourceFile | undefined> = new Map<
    string,
    ts.SourceFile | undefined
  >();
  readonly #entries: Map<string, Map<string, string[]>> = new Map<string, Map<string, string[]>>();
  readonly #files: ReadonlyMap<string, string>;

  public constructor(files: ReadonlyMap<string, string>, inventoryPaths: readonly string[]) {
    this.#files = files;

    this.#paths = new Set(inventoryPaths);
    for (const path of this.#paths) {
      if (!entryFile.test(path)) continue;
      const application = this.#application(path);
      if (application === undefined) continue;
      const route = this.#routePath(path, application.directory);
      if (route === undefined) continue;
      const patterns = this.#entries.get(application.root) ?? new Map<string, string[]>();
      const matches = patterns.get(route.pattern) ?? [];
      matches.push(path);
      patterns.set(route.pattern, matches);
      this.#entries.set(application.root, patterns);
    }
  }

  public static isConfiguration(path: string): boolean {
    return configFile.test(path);
  }

  /** Evaluates a pinned route module's supported registrations and any unresolved routing input. */
  public forModule(
    path: string,
    source: ts.SourceFile,
    checker: ts.TypeChecker,
  ): NextRouteAssessment | undefined {
    if (!/\/route\.tsx?$/u.test(path)) return undefined;
    const application = this.#application(path);
    if (application === undefined) {
      const manifest = this.packageManifest(path);
      if (manifest === undefined || !this.#usesNext(manifest.text)) return undefined;
      const directory = this.#routingDirectory(posix.dirname(manifest.fileName));
      return path.startsWith(directory + '/')
        ? { limitation: 'The pinned Next.js inputs did not establish the routing configuration.' }
        : undefined;
    }
    if (!path.startsWith(application.directory + '/')) return undefined;
    const route = this.#routePath(path, application.directory);
    if (route === undefined)
      return { limitation: 'The App Router path uses an unsupported route segment.' };
    if (this.#entries.get(application.root)?.get(route.pattern)?.length !== 1)
      return { limitation: 'The tracked paths did not establish a unique App Router entry.' };
    const moduleSymbol = checker.getSymbolAtLocation(source);
    const exports =
      moduleSymbol === undefined
        ? []
        : checker.getExportsOfModule(moduleSymbol).filter(({ name }) => methods.has(name));
    const handlers = exports.flatMap(({ name, declarations }) => {
      if (declarations === undefined) return [];
      const local = declarations.filter(
        (node): node is MethodDeclaration =>
          ts.isFunctionDeclaration(node) &&
          node.name?.text === name &&
          node.parent === source &&
          node.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword) === true,
      );
      if (local.length !== declarations.length) return [];
      const implementations = local.filter(({ body }) => body !== undefined);
      return implementations.length === 1 ? implementations : [];
    });
    if (handlers.length === 0)
      return { limitation: 'No supported local HTTP method implementation was established.' };
    const registered = { file: path, application, path: route, handlers };
    return handlers.length === exports.length
      ? { route: registered }
      : {
          route: registered,
          limitation: 'Some HTTP method exports have no verified local implementation.',
        };
  }

  /** Locates a page in the active app directory of its checked Next.js package. */
  public page(path: string): NextRoutingApplication | undefined {
    if (!/\/page\.tsx?$/u.test(path)) return undefined;
    const application = this.#application(path);
    if (application === undefined) return undefined;
    const route = this.#routePath(path, application.directory);
    return route !== undefined &&
      this.#entries.get(application.root)?.get(route.pattern)?.length === 1
      ? application
      : undefined;
  }

  /** Checks the tracked routing surface before choosing a same-origin receiver. */
  public receiver(
    application: NextRoutingApplication,
    address: readonly string[],
  ): string | undefined {
    const prefix = application.basePath.split('/').filter(Boolean);
    if (!prefix.every((part, index) => address[index] === part)) return undefined;
    if (
      ['', 'src'].some((dir) =>
        ['proxy', 'middleware'].some((name) =>
          ['.ts', '.js', '.mts', '.mjs'].some((extension) =>
            this.#paths.has(posix.join(application.root, dir, name + extension)),
          ),
        ),
      )
    )
      return undefined;
    const request = address.slice(prefix.length);
    const matches = [...(this.#entries.get(application.root) ?? [])].flatMap(
      ([template, paths]) => {
        const parts = template.split('/').filter(Boolean);
        return parts.length === request.length &&
          parts.every(
            (segment, index) =>
              segment === request[index] || segment === '{}' || request[index] === '{}',
          )
          ? paths.map((path) => ({ path, parts }))
          : [];
      },
    );
    const [match] = matches;
    return matches.length === 1 &&
      match !== undefined &&
      request.every((part, index) => part !== '{}' || match.parts[index] === '{}')
      ? match.path
      : undefined;
  }

  /** Reads the manifest that owns an import, including a package distinct from the rendering app. */
  public packageManifest(path: string): ts.SourceFile | undefined {
    const manifest = this.#manifestPath(path);
    if (manifest === undefined) return undefined;
    if (!this.#manifests.has(manifest)) this.#manifests.set(manifest, this.#readManifest(manifest));
    return this.#manifests.get(manifest);
  }

  #readManifest(path: string): ts.SourceFile | undefined {
    const text = this.#files.get(path);
    if (text === undefined) return undefined;
    try {
      JSON.parse(text);
      return ts.createSourceFile(path, text, ts.ScriptTarget.JSON, true);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      return undefined;
    }
  }

  #manifestPath(path: string): string | undefined {
    let directory = posix.dirname(path);
    while (true) {
      const manifest = posix.join(directory, 'package.json');
      if (this.#paths.has(manifest)) return manifest;
      if (directory === '.') return undefined;
      directory = posix.dirname(directory);
    }
  }

  #application(path: string): NextRoutingApplication | undefined {
    const manifest = this.#manifestPath(path);
    if (manifest === undefined) return undefined;
    const directory = posix.dirname(manifest);
    if (!this.#applications.has(directory))
      this.#applications.set(directory, this.#readApplication(directory, manifest));
    return this.#applications.get(directory);
  }

  #readApplication(root: string, manifest: string): NextRoutingApplication | undefined {
    const packageSource = this.packageManifest(manifest);
    if (packageSource === undefined || !this.#usesNext(packageSource.text)) return undefined;
    const directory = this.#routingDirectory(root);
    const configs = [...this.#paths].filter(
      (path) => posix.dirname(path) === root && configFile.test(path),
    );
    if (configs.length > 1) return undefined;
    const [config] = configs;
    if (config === undefined) return { root, directory, packageSource, basePath: '' };
    const source = this.#files.get(config);
    if (source === undefined) return undefined;
    const { diagnostics } = ts.transpileModule(source, {
      fileName: config,
      reportDiagnostics: true,
    });
    if (diagnostics?.some(({ category }) => category === ts.DiagnosticCategory.Error))
      return undefined;
    const configSource = ts.createSourceFile(config, source, ts.ScriptTarget.Latest, true);
    const basePath = this.#configuredBasePath(configSource);
    return basePath === undefined
      ? undefined
      : { root, directory, packageSource, configSource, basePath };
  }

  #routingDirectory(root: string): string {
    const rootApp = posix.join(root, 'app');
    return [...this.#paths].some((path) => path === rootApp || path.startsWith(rootApp + '/'))
      ? rootApp
      : posix.join(root, 'src/app');
  }

  #usesNext(text: string): boolean {
    try {
      const value: unknown = JSON.parse(text);
      if (value === null || typeof value !== 'object') return false;
      const declaresNext = (dependencies: unknown) =>
        dependencies !== null &&
        typeof dependencies === 'object' &&
        'next' in dependencies &&
        typeof dependencies.next === 'string' &&
        dependencies.next.trim().length > 0;
      return (
        ('dependencies' in value && declaresNext(value.dependencies)) ||
        ('devDependencies' in value && declaresNext(value.devDependencies))
      );
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      return false;
    }
  }

  #configuredBasePath(source: ts.SourceFile): string | undefined {
    const exports = source.statements.filter(
      (statement) =>
        ts.isExportAssignment(statement) ||
        (ts.isFunctionDeclaration(statement) &&
          statement.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.DefaultKeyword)),
    );
    const [configuration] = exports;
    if (exports.length !== 1 || configuration === undefined) return undefined;
    if (
      !source.statements.every(
        (statement) =>
          statement === configuration ||
          (ts.isImportDeclaration(statement) && statement.importClause !== undefined) ||
          ts.isTypeAliasDeclaration(statement) ||
          ts.isInterfaceDeclaration(statement) ||
          ts.isFunctionDeclaration(statement) ||
          ts.isEmptyStatement(statement),
      )
    )
      return undefined;
    if (ts.isExportAssignment(configuration))
      return configuration.isExportEquals
        ? undefined
        : this.#literalBasePath(configuration.expression);
    if (
      !ts.isFunctionDeclaration(configuration) ||
      configuration.body === undefined ||
      configuration.asteriskToken !== undefined
    )
      return undefined;
    const last = configuration.body.statements.at(-1);
    if (last === undefined || !ts.isReturnStatement(last)) return undefined;
    const prefixes = new Set<string | undefined>();
    const startupStatement = (statement: ts.Statement): boolean =>
      ts.isVariableStatement(statement) ||
      ts.isExpressionStatement(statement) ||
      ts.isEmptyStatement(statement) ||
      ts.isFunctionDeclaration(statement);
    const continues = (statement: ts.Statement): boolean => {
      if (ts.isReturnStatement(statement)) {
        prefixes.add(this.#literalBasePath(statement.expression));
        return false;
      }
      if (ts.isThrowStatement(statement)) return false;
      if (ts.isBlock(statement)) return statement.statements.every(continues);
      if (ts.isIfStatement(statement)) {
        const truth = TypeScriptFlowExpressions.literalTruth(statement.expression);
        const whenTrue = truth !== false && continues(statement.thenStatement);
        const whenFalse =
          truth !== true &&
          (statement.elseStatement === undefined || continues(statement.elseStatement));
        return whenTrue || whenFalse;
      }
      if (
        ts.isTryStatement(statement) &&
        statement.catchClause === undefined &&
        statement.finallyBlock?.statements.every(startupStatement)
      )
        return continues(statement.tryBlock);
      if (startupStatement(statement)) return true;
      prefixes.add(undefined);
      return false;
    };
    continues(configuration.body);
    return prefixes.size === 1 ? [...prefixes][0] : undefined;
  }

  #literalBasePath(expression: ts.Expression | undefined): string | undefined {
    while (
      expression !== undefined &&
      (ts.isParenthesizedExpression(expression) ||
        ts.isSatisfiesExpression(expression) ||
        ts.isAsExpression(expression))
    )
      expression = expression.expression;
    if (expression === undefined || !ts.isObjectLiteralExpression(expression)) return undefined;
    let prefix = '';
    for (const property of expression.properties) {
      if (
        !ts.isPropertyAssignment(property) ||
        !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
      )
        return undefined;
      if (property.name.text === 'reactStrictMode') continue;
      if (
        property.name.text === 'transpilePackages' &&
        ts.isArrayLiteralExpression(property.initializer) &&
        property.initializer.elements.every(
          (element) => ts.isStringLiteral(element) && packageName.test(element.text),
        )
      )
        continue;
      if (property.name.text !== 'basePath' || !ts.isStringLiteral(property.initializer))
        return undefined;
      const value = property.initializer.text;
      if (value !== '' && !/^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+$/u.test(value)) return undefined;
      prefix = value;
    }
    return prefix;
  }

  #routePath(path: string, appDirectory: string): RoutePath | undefined {
    if (!path.startsWith(appDirectory + '/')) return undefined;
    const parts = path
      .slice(appDirectory.length + 1)
      .split('/')
      .slice(0, -1);
    const segments: string[] = [];
    const pattern: string[] = [];
    const dynamicSegments: string[] = [];
    for (const part of parts) {
      if (/^\([\w-]+\)$/u.test(part)) continue;
      const param = /^\[([\w-]+)\]$/u.exec(part)?.[1];
      if (param !== undefined) {
        if (dynamicSegments.includes(part)) return undefined;
        dynamicSegments.push(part);
        segments.push(`{${param}}`);
        pattern.push('{}');
        continue;
      }
      if (!/^[\w-][\w.-]*$/u.test(part) || part.startsWith('_')) return undefined;
      segments.push(part);
      pattern.push(part);
    }
    return {
      template: '/' + segments.join('/'),
      pattern: '/' + pattern.join('/'),
      dynamicSegments,
    };
  }
}

/** Maps an evaluated route into the registered backend and Next.js records. */
export class NextAppRouterKnowledge {
  readonly #operations: Map<string, Record_Operation> = new Map<string, Record_Operation>();
  readonly #applications: Map<
    RecordId<typeof RecordKinds.Application>,
    {
      readonly backend: Record_Application;
      readonly renderEvidence: Set<RecordId<typeof RecordKinds.SourceSpan>>;
    }
  > = new Map<
    RecordId<typeof RecordKinds.Application>,
    {
      readonly backend: Record_Application;
      readonly renderEvidence: Set<RecordId<typeof RecordKinds.SourceSpan>>;
    }
  >();
  readonly #origin: SourceOrigin;
  readonly #knowledge: StructuralKnowledge;
  readonly #span: (node: ts.Node, wholeFile?: boolean) => RecordId<typeof RecordKinds.SourceSpan>;

  public constructor(
    origin: SourceOrigin,
    knowledge: StructuralKnowledge,
    span: (node: ts.Node, wholeFile?: boolean) => RecordId<typeof RecordKinds.SourceSpan>,
  ) {
    this.#origin = origin;
    this.#knowledge = knowledge;
    this.#span = span;
  }

  /** Adds evidence of a rendered control in the same pinned application. */
  public renderedApplication(
    application: NextRoutingApplication,
    evidence: readonly RecordId<typeof RecordKinds.SourceSpan>[],
  ): Record_Application | undefined {
    const identity = this.#identity(RecordKinds.Application, 'logical-boundary', [
      application.packageSource.fileName,
    ]);
    const known = this.#applications.get(identity.id);
    if (known === undefined) return undefined;
    for (const id of evidence) known.renderEvidence.add(id);
    return known.backend;
  }

  /** Establishes each application after routing and browser analysis have supplied its evidence. */
  public establishApplications(): void {
    for (const { backend, renderEvidence } of this.#applications.values()) {
      if (renderEvidence.size === 0) {
        this.#knowledge.establish(backend);
        continue;
      }
      const evidenceIds = [...renderEvidence].sort();
      this.#knowledge.establish({
        ...backend,
        evidenceIds: [...new Set([...backend.evidenceIds, ...evidenceIds])].sort(),
        facets: [...(backend.facets ?? []), { kind: FacetKinds.Frontend.WebFrontend, evidenceIds }],
      });
    }
  }

  public operation(file: string, method: string): Record_Operation | undefined {
    return this.#operations.get(CanonicalIdentity.tuple([file, method]));
  }

  public establish(
    route: NextRoute,
    module: Record_SourceModule,
    handler: Record_Callable,
    name: ts.Identifier,
  ): void {
    const { packageSource, configSource, basePath } = route.application;
    const method = name.text;
    const address =
      route.path.template === '/' && basePath !== '' ? basePath : basePath + route.path.template;
    const contextSpans =
      configSource === undefined
        ? [this.#span(packageSource, true)]
        : [this.#span(packageSource, true), this.#span(configSource, true)];
    const methodSpan = this.#span(name);
    const app = this.#identity(RecordKinds.Application, 'logical-boundary', [
      packageSource.fileName,
    ]);
    const mount = this.#identity(RecordKinds.Backend.MountContext, 'contextual-finding', [
      app.id,
      basePath,
    ]);
    const declaration = this.#identity(RecordKinds.Backend.RouteDeclaration, 'source-declaration', [
      module.id,
    ]);
    const registration = this.#identity(
      RecordKinds.Backend.RouteRegistration,
      'contextual-finding',
      [app.id, declaration.id, mount.id],
    );
    const operation = this.#identity(RecordKinds.Operation, 'logical-boundary', [
      registration.id,
      method,
    ]);
    const reference = this.#identity(RecordKinds.WrittenCallableReference, 'source-occurrence', [
      module.id,
      methodSpan,
    ]);
    const binding = this.#identity(RecordKinds.TargetBinding, 'contextual-finding', [
      registration.id,
      reference.id,
      handler.id,
    ]);
    const framework = this.#identity(
      RecordKinds.NextjsAppRouter.FrameworkRegistrationEvidence,
      'contextual-finding',
      [registration.id, operation.id],
    );
    this.#knowledge.useOntology('nextjs_app_router');
    if (!this.#applications.has(app.id))
      this.#applications.set(app.id, {
        backend: {
          ...app,
          descriptiveName: route.application.root,
          evidenceIds: contextSpans,
          facets: [{ kind: FacetKinds.Backend.HttpBackendApplication, evidenceIds: contextSpans }],
        },
        renderEvidence: new Set(),
      });
    this.#knowledge.establish({
      ...mount,
      evidenceIds: contextSpans,
      extensions: { [ExtensionFields.Backend.MountPrefix]: [basePath] },
    });
    this.#knowledge.establish({
      ...declaration,
      evidenceIds: module.evidenceIds,
      extensions: {
        [ExtensionFields.Backend.RouteFragment]: [route.path.template],
        [ExtensionFields.Backend.DeclaresHttpMethod]: route.handlers
          .map(({ name }) => name.text)
          .sort(),
      },
    });
    this.#knowledge.establish({
      ...registration,
      evidenceIds: module.evidenceIds,
      extensions: { [ExtensionFields.Backend.MountContext]: [mount.id] },
    });
    this.#knowledge.establish({
      ...reference,
      evidenceIds: [methodSpan],
      writtenReferenceText: method,
      facets: [{ kind: FacetKinds.Backend.HttpHandlerReference, evidenceIds: [methodSpan] }],
    });
    this.#knowledge.establish({
      ...binding,
      evidenceIds: [methodSpan, ...contextSpans],
      referenceId: reference.id,
      callableId: handler.id,
      bindingLevel: 'implementation',
    });
    const httpOperation = {
      ...operation,
      descriptiveName: `${method} ${address}`,
      evidenceIds: [methodSpan],
      facets: [{ kind: FacetKinds.Backend.HttpOperation, evidenceIds: [methodSpan] }],
      extensions: {
        [ExtensionFields.Backend.HttpMethod]: [method],
        [ExtensionFields.Backend.MountedPathTemplate]: [address],
        [ExtensionFields.Backend.HttpHandlerReference]: [reference.id],
        [ExtensionFields.Backend.HttpHandlerBinding]: [binding.id],
      },
    } satisfies Record_Operation;
    this.#knowledge.establish(httpOperation);
    this.#operations.set(CanonicalIdentity.tuple([route.file, method]), httpOperation);
    this.#knowledge.establish({
      ...framework,
      evidenceIds: module.evidenceIds,
      extensions: {
        [ExtensionFields.NextjsAppRouter.CheckedApplication]: [app.id],
        [ExtensionFields.NextjsAppRouter.RouteHandlerFile]: [module.id],
        [ExtensionFields.NextjsAppRouter.WrittenMethodExportName]: [method],
        [ExtensionFields.NextjsAppRouter.MethodExportEvidence]: [methodSpan],
        [ExtensionFields.NextjsAppRouter.RouteContextEvidence]: contextSpans,
      },
    });
    this.#knowledge.relate({
      kind: AssociationKinds.Backend.HasRouteRegistration,
      sourceId: app.id,
      targetId: registration.id,
    });
    this.#knowledge.relate({
      kind: AssociationKinds.Backend.RegistersRoute,
      sourceId: registration.id,
      targetId: declaration.id,
    });
    this.#knowledge.relate({
      kind: AssociationKinds.Backend.ExposesHttpOperation,
      sourceId: registration.id,
      targetId: operation.id,
    });
    this.#knowledge.relate({
      kind: AssociationKinds.ExposesOperation,
      sourceId: app.id,
      targetId: operation.id,
    });
    this.#knowledge.relate({
      kind: AssociationKinds.ImplementedBy,
      sourceId: operation.id,
      targetId: handler.id,
    });
    this.#knowledge.relate({
      kind: AssociationKinds.NextjsAppRouter.SupportsRouteRegistration,
      sourceId: framework.id,
      targetId: registration.id,
    });
    this.#knowledge.relate({
      kind: AssociationKinds.NextjsAppRouter.SupportsRegisteredOperation,
      sourceId: framework.id,
      targetId: operation.id,
    });
    this.#knowledge.assess({
      subjectId: operation.id,
      analysis: 'nextjs_app_router',
      status: 'complete',
      gapIds: [],
    });
  }

  #identity<Kind extends RecordKind>(
    kind: Kind,
    policy: IdentityKey['policy'],
    parts: readonly string[],
  ) {
    const identity = { policy, key: CanonicalIdentity.tuple([kind, ...parts]) };
    return { id: CanonicalIdentity.recordId<Kind>(this.#origin, identity), kind, identity };
  }
}
