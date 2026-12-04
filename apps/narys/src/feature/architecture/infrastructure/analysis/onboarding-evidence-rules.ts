import ts from 'typescript';
import { OnboardingWorkflowEvidence } from './onboarding-workflow-evidence';
import { z } from 'zod';
import type { OnboardingProgram, SourceCall, SourceFrame } from './onboarding-program';
import { OnboardingStorageEvidence } from './onboarding-storage-evidence';
import {
  isNextRoutingFile,
  type OnboardingHandoff,
  type OnboardingLocator,
  type RouteEntry,
} from './onboarding-evidence';

type RenderedTag = ts.JsxSelfClosingElement | ts.JsxOpeningElement;

function hasModifier(node: ts.FunctionDeclaration, kind: ts.SyntaxKind): boolean {
  return node.modifiers?.some((part) => part.kind === kind) === true;
}

function lastCall(path: readonly SourceCall[]): SourceCall | undefined {
  return path.at(-1);
}

function callProperty(
  call: ts.CallExpression,
  name: string,
): ts.PropertyAccessExpression | undefined {
  return ts.isPropertyAccessExpression(call.expression) && call.expression.name.text === name
    ? call.expression
    : undefined;
}

function requestPath(
  node: ts.Expression,
  encodedSegment: (call: ts.CallExpression) => string | undefined,
): string | undefined {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isCallExpression(node)) return encodedSegment(node);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = requestPath(node.left, encodedSegment);
    const right = requestPath(node.right, encodedSegment);
    return left !== undefined && right !== undefined ? left + right : undefined;
  }
  if (ts.isTemplateExpression(node)) {
    const parts = node.templateSpans.map(({ expression, literal }) => {
      const part = requestPath(expression, encodedSegment);
      return part === undefined ? undefined : part + literal.text;
    });
    if (parts.every((part) => part !== undefined)) return node.head.text + parts.join('');
  }
  return undefined;
}

function sameRoute(written: string, route: string): boolean {
  if (!written.startsWith('/') || written.startsWith('//') || /[?#%\\\s]/.test(written))
    return false;
  const actual = new URL(written, 'https://source.invalid').pathname.split('/');
  const expected = route.split('/');
  return (
    actual.length === expected.length &&
    expected.every(
      (segment, index) =>
        segment === actual[index] || (/^\[[^\[\]\.]+\]$/.test(segment) && Boolean(actual[index])),
    )
  );
}

const fastifyPackage = z.object({
  dependencies: z.object({ fastify: z.string().min(1) }),
});

/** Source-supported framework checks shared by the extraction verifier and planner. */
export class OnboardingEvidenceRules {
  constructor(private readonly program: OnboardingProgram) {}

  /** Finds supported source handoffs in the exact files supplied for this project. */
  handoffs(
    root: string,
    source: ReadonlyMap<string, string>,
    backgroundEvents = false,
    frameworks = { next: true, fastify: false },
  ): readonly OnboardingHandoff[] {
    const nextRoutes = frameworks.next ? this.nextRoutes(root) : [];
    const routes = [...nextRoutes, ...(frameworks.fastify ? this.fastifyRoutes(root) : [])];
    const browser = frameworks.next ? this.browserRequests(root, nextRoutes, source) : [];
    const storage = new OnboardingStorageEvidence(this.program, this.locator.bind(this));
    const entries = this.workerEntries(root, source);
    const workflows = new OnboardingWorkflowEvidence(this.program, this.locator.bind(this));
    const manifest = source.get(root === '.' ? 'package.json' : `${root}/package.json`);
    const storedWork = storage.handoffs(
      routes,
      entries,
      backgroundEvents,
      backgroundEvents && manifest ? { root, manifest } : undefined,
    );
    return [
      ...browser.map(({ handoff }) => handoff),
      ...storedWork,
      ...workflows.inventory(entries),
      ...workflows.sessionReads(routes, storedWork),
      ...workflows.managed(entries),
      ...workflows.signIn(
        root,
        !frameworks.next ||
          [...source].some(
            ([path, text]) => isNextRoutingFile(root, path) && !this.hasDefaultRouting(path, text),
          )
          ? []
          : this.mountedClientInvocations(root),
        source,
      ),
    ];
  }

  private fastifyRoutes(root: string): RouteEntry[] {
    return this.projectFiles(root).flatMap(({ file }) => {
      const routes: RouteEntry[] = [];
      const reachable = new Set(this.program.calls({ body: file }).map(({ node }) => node));
      const calls = file.statements.flatMap((statement) => {
        if (!ts.isExpressionStatement(statement)) return [];
        const expression = ts.isAwaitExpression(statement.expression)
          ? statement.expression.expression
          : statement.expression;
        return ts.isCallExpression(expression) &&
          reachable.has(expression) &&
          ts.isPropertyAccessExpression(expression.expression)
          ? [{ node: expression, member: expression.expression }]
          : [];
      });
      for (const { node, member } of calls) {
        if (!/^(get|head|post|put|patch|delete|options)$/.test(member.name.text)) continue;
        const instance = this.program.declaration(member.expression);
        if (
          !instance ||
          !ts.isVariableDeclaration(instance) ||
          !ts.isVariableDeclarationList(instance.parent) ||
          !(instance.parent.flags & ts.NodeFlags.Const) ||
          !instance.initializer ||
          !ts.isCallExpression(instance.initializer) ||
          !this.program.imported(instance.initializer.expression, 'fastify', 'default')
        )
          continue;
        const [path, handler] = node.arguments;
        if (
          !path ||
          !ts.isStringLiteral(path) ||
          !/^\/(?:[A-Za-z0-9_:-]+\/)*[A-Za-z0-9_:-]*$/.test(path.text) ||
          !handler ||
          !ts.isIdentifier(handler)
        )
          continue;
        const declaration = this.program.declaration(handler);
        if (!declaration || !ts.isFunctionDeclaration(declaration) || !declaration.body) continue;
        if (
          !calls.some(
            ({ node: listener, member: property }) =>
              listener.getStart() > node.end &&
              property.name.text === 'listen' &&
              this.program.declaration(property.expression) === instance,
          )
        )
          continue;
        routes.push({
          path: path.text,
          method: member.name.text.toUpperCase(),
          declaration,
          registration: node,
        });
      }
      return [...Map.groupBy(routes, ({ method, path }) => `${method} ${path}`).values()].flatMap(
        (matches) => (matches.length === 1 ? matches : []),
      );
    });
  }

  private mountedClientInvocations(root: string) {
    return this.projectFiles(root).flatMap(({ file, relative }) => {
      if (!/^(src\/)?app\/(?:.*\/)?page\.tsx$/.test(relative)) return [];
      return file.statements.flatMap((page) => {
        if (
          !ts.isFunctionDeclaration(page) ||
          !page.body ||
          !hasModifier(page, ts.SyntaxKind.DefaultKeyword) ||
          !hasModifier(page, ts.SyntaxKind.ExportKeyword)
        )
          return [];
        return this.renderedTags(page.body)
          .flatMap((mounted) => {
            const nested = mounted.attributes.properties.flatMap((attribute) => {
              if (
                !ts.isJsxAttribute(attribute) ||
                !ts.isIdentifier(attribute.name) ||
                this.attribute(mounted, attribute.name.text) !== attribute ||
                !attribute.initializer ||
                !ts.isJsxExpression(attribute.initializer) ||
                !attribute.initializer.expression ||
                !ts.isJsxSelfClosingElement(attribute.initializer.expression)
              )
                return [];
              const slot = this.renderedProperty(mounted, attribute.name.text);
              return slot ? [{ mount: attribute.initializer.expression, slot }] : [];
            });
            return [{ mount: mounted, slot: [] }, ...nested];
          })
          .flatMap(({ mount, slot }) => {
            if (
              mount.attributes.properties.some(
                (prop) =>
                  ts.isJsxSpreadAttribute(prop) ||
                  (ts.isJsxAttribute(prop) && prop.name.getText() === 'signedIn'),
              )
            )
              return [];
            const client = this.program.declaration(mount.tagName);
            if (!client || !ts.isFunctionDeclaration(client) || !client.body) return [];
            const directive = client.getSourceFile().statements[0];
            if (
              !directive ||
              !ts.isExpressionStatement(directive) ||
              !ts.isStringLiteral(directive.expression) ||
              directive.expression.text !== 'use client'
            )
              return [];
            return this.browserInvocations(client.body).map(({ path, wiring }) => ({
              path,
              wiring: [mount.tagName, ...slot, directive, ...wiring],
            }));
          });
      });
    });
  }

  /** Traces an explicit JSX slot through components that render their children. */
  private renderedProperty(
    tag: RenderedTag,
    name: string,
    depth = 0,
  ): readonly ts.Node[] | undefined {
    if (depth >= 8) return undefined;
    const component = this.program.declaration(tag.tagName);
    if (!component || !ts.isFunctionDeclaration(component) || !component.body) return undefined;
    const [props] = component.parameters;
    if (!props || !ts.isObjectBindingPattern(props.name)) return undefined;
    const binding = props.name.elements.find(
      (item) => (item.propertyName ?? item.name).getText() === name && !item.dotDotDotToken,
    );
    if (!binding) {
      const rest = props.name.elements.find((item) => item.dotDotDotToken);
      if (!rest) return undefined;
      const forwarded = this.renderedTags(component.body).find(
        (element) =>
          ts.isJsxSelfClosingElement(element) &&
          this.intrinsic(element) &&
          element.attributes.properties.every((attribute) =>
            ts.isJsxAttribute(attribute)
              ? attribute.name.getText() !== name
              : this.program.declaration(attribute.expression) === rest,
          ) &&
          element.attributes.properties.some(ts.isJsxSpreadAttribute),
      );
      return forwarded ? [tag.tagName, forwarded.tagName, rest.name] : undefined;
    }
    for (const { expression } of this.program.reachableNodes(
      component.body,
      ts.isReturnStatement,
    )) {
      if (!expression) continue;
      const output = ts.isParenthesizedExpression(expression) ? expression.expression : expression;
      const visit = (node: ts.Node): readonly ts.Node[] | undefined => {
        if (
          ts.isJsxExpression(node) &&
          node.expression &&
          this.program.declaration(node.expression) === binding
        )
          return [node.expression];
        if (!ts.isJsxElement(node) && !ts.isJsxFragment(node)) return undefined;
        const owner = ts.isJsxElement(node) ? node.openingElement : undefined;
        const via =
          owner && !this.intrinsic(owner)
            ? this.renderedProperty(owner, 'children', depth + 1)
            : [];
        if (!via) return undefined;
        for (const child of node.children) {
          const childPath = visit(child);
          if (childPath) return [...childPath, ...via];
        }
        return undefined;
      };
      const wired = visit(output);
      if (wired) return [tag.tagName, ...wired];
    }
    return undefined;
  }

  private workerEntries(root: string, source: ReadonlyMap<string, string>): readonly SourceCall[] {
    const prefix = root === '.' ? '' : root + '/';
    const manifest = source.get(prefix + 'package.json');
    if (!manifest) return [];
    let routes;
    try {
      routes = z
        .object({ scripts: z.record(z.string(), z.string()) })
        .safeParse(JSON.parse(manifest));
    } catch {
      return [];
    }
    if (!routes.success) return [];
    const scripts = new Set(
      Object.values(routes.data.scripts).flatMap((script) => {
        const match = /^(?:tsx|node|ts-node) +([\w./-]+\.ts)(?: +--[\w=-]+)*$/.exec(script);
        return match?.[1] && !match[1].split('/').includes('..')
          ? [match[1].replace(/^\.\//, '')]
          : [];
      }),
    );
    return this.projectFiles(root).flatMap(({ file, relative }) =>
      scripts.has(relative) ? this.program.calls({ body: file }) : [],
    );
  }

  private nextRoutes(root: string): RouteEntry[] {
    return this.projectFiles(root).flatMap(({ file, relative }) => {
      const match = /^(?:src\/)?app\/(?:(.*)\/)?route\.ts$/.exec(relative);
      if (!match || /[()@]/.test(match[1] ?? '')) return [];
      return file.statements.flatMap((statement) => {
        if (
          !ts.isFunctionDeclaration(statement) ||
          !statement.name ||
          !statement.body ||
          !hasModifier(statement, ts.SyntaxKind.ExportKeyword) ||
          !/^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)$/.test(statement.name.text)
        )
          return [];
        return [
          { path: '/' + (match[1] ?? ''), method: statement.name.text, declaration: statement },
        ];
      });
    });
  }

  private projectFiles(root: string) {
    const prefix = root === '.' ? '' : root + '/';
    return this.program.files.flatMap((file) => {
      const path = this.program.path(file);
      return path.startsWith(prefix) ? [{ file, relative: path.slice(prefix.length) }] : [];
    });
  }

  private browserRequests(
    root: string,
    routes: readonly RouteEntry[],
    source: ReadonlyMap<string, string>,
  ) {
    const results: { handoff: OnboardingHandoff; route: RouteEntry }[] = [];
    const files = this.projectFiles(root);
    if (
      [...source].some(
        ([path, text]) => isNextRoutingFile(root, path) && !this.hasDefaultRouting(path, text),
      )
    )
      return results;
    const project = new Set(files.map(({ file }) => file));
    for (const { file, relative } of files) {
      if (!/^(src\/)?app\/(?:.*\/)?page\.tsx$/.test(relative)) continue;
      for (const page of file.statements) {
        if (
          !ts.isFunctionDeclaration(page) ||
          !page.body ||
          !hasModifier(page, ts.SyntaxKind.DefaultKeyword) ||
          !hasModifier(page, ts.SyntaxKind.ExportKeyword)
        )
          continue;
        for (const mounted of this.renderedTags(page.body)) {
          const client = this.program.declaration(mounted.tagName);
          if (
            !client ||
            !ts.isFunctionDeclaration(client) ||
            !client.body ||
            !project.has(client.getSourceFile())
          )
            continue;
          const directive = client.getSourceFile().statements[0];
          if (
            !directive ||
            !ts.isExpressionStatement(directive) ||
            !ts.isStringLiteral(directive.expression) ||
            directive.expression.text !== 'use client'
          )
            continue;
          for (const { path, wiring } of this.browserInvocations(client.body)) {
            const last = lastCall(path);
            if (
              !last ||
              !ts.isIdentifier(last.node.expression) ||
              last.node.expression.text !== 'fetch' ||
              this.program.checker.getSymbolAtLocation(last.node.expression)
            )
              continue;
            const [destination, options] = last.node.arguments;
            const segmentEvidence: ts.Node[] = [];
            const written =
              destination &&
              requestPath(destination, (call) => {
                const segment = this.encodedSegment(call, last.frame, mounted, { body: page });
                if (segment) segmentEvidence.push(...segment.evidence);
                return segment?.text;
              });
            const method =
              options &&
              ts.isObjectLiteralExpression(options) &&
              this.program.property(options, 'method');
            if (!written || !method || !ts.isStringLiteral(method)) continue;
            const matching = routes.filter(
              (route) => route.method === method.text && sameRoute(written, route.path),
            );
            const route = matching.length === 1 ? matching[0] : undefined;
            if (!route) continue;
            const request = this.locator(last.node);
            const body = route.declaration.body;
            const declaration = this.locator(route.declaration, body?.getStart());
            const label = route.method + ' ' + route.path;
            results.push({
              route,
              handoff: {
                kind: 'browser-api',
                source: { role: 'Browser', label: 'Send ' + label, anchor: request },
                target: { role: 'Web server', label, anchor: declaration },
                evidence: [
                  { role: 'request', ...request },
                  { role: 'application-context', ...this.locator(mounted.tagName) },
                  { role: 'client-boundary', ...this.locator(directive) },
                  ...segmentEvidence.map((node) => ({
                    role: 'application-context',
                    ...this.locator(node),
                  })),
                  ...wiring.map((node) => ({ role: 'event-binding', ...this.locator(node) })),
                  ...path
                    .slice(0, -1)
                    .map(({ node }) => ({ role: 'browser-invocation', ...this.locator(node) })),
                  { role: 'operation', ...declaration },
                ],
              },
            });
          }
        }
      }
    }
    return results;
  }

  private encodedSegment(
    call: ts.CallExpression,
    frame: SourceFrame,
    mounted: RenderedTag,
    page: SourceFrame,
  ): { readonly text: string; readonly evidence: readonly ts.Node[] } | undefined {
    const [input] = call.arguments;
    if (
      !input ||
      call.arguments.length !== 1 ||
      !ts.isIdentifier(call.expression) ||
      call.expression.text !== 'encodeURIComponent' ||
      this.program.checker.getSymbolAtLocation(call.expression)
    )
      return undefined;
    const expression = this.program.access(
      this.program.argument({ expression: input, frame }),
    ).expression;
    if (ts.isStringLiteralLike(expression))
      return /^[\w~-]+$/.test(expression.text)
        ? { text: expression.text, evidence: [] }
        : undefined;
    const declaration = this.program.declaration(expression);
    if (
      !declaration ||
      !ts.isBindingElement(declaration) ||
      declaration.initializer ||
      declaration.dotDotDotToken ||
      !ts.isParameter(declaration.parent.parent) ||
      declaration.parent.parent.parent !== this.program.declaration(mounted.tagName)
    )
      return undefined;
    const name = declaration.propertyName ?? declaration.name;
    const supplied = ts.isIdentifier(name) && this.attribute(mounted, name.text);
    if (!supplied || !supplied.initializer) return undefined;
    if (ts.isStringLiteral(supplied.initializer))
      return /^[\w~-]+$/.test(supplied.initializer.text)
        ? { text: supplied.initializer.text, evidence: [supplied] }
        : undefined;
    const expressionValue =
      ts.isJsxExpression(supplied.initializer) && supplied.initializer.expression;
    const validation = expressionValue && this.configuredSegment(expressionValue, page);
    return validation ? { text: '[segment]', evidence: [supplied, validation] } : undefined;
  }

  /** Finds a configured nonempty string behind a mounted client property. */
  private configuredSegment(expression: ts.Expression, frame: SourceFrame): ts.Node | undefined {
    const resolved = this.program.access({ expression, frame });
    const property = resolved.expression;
    if (!ts.isPropertyAccessExpression(property)) return undefined;
    const parsed = this.program.access(
      { expression: property.expression, frame: resolved.frame },
      0,
      false,
    );
    const call = parsed.expression;
    if (
      !ts.isCallExpression(call) ||
      !parsed.frame ||
      call.arguments[0]?.getText() !== 'process.env'
    )
      return undefined;
    const parser = this.program.target({ node: call, frame: parsed.frame });
    const body = parser && !ts.isSourceFile(parser.body) && parser.body.body;
    if (!body) return undefined;
    const returned = this.program.reachableNodes(body, ts.isReturnStatement);
    const value = returned.length === 1 ? returned[0]?.expression : undefined;
    if (!value || !ts.isPropertyAccessExpression(value) || value.name.text !== 'data')
      return undefined;
    const result = this.program.access(
      { expression: value.expression, frame: parser },
      0,
      false,
    ).expression;
    if (
      !ts.isCallExpression(result) ||
      !ts.isPropertyAccessExpression(result.expression) ||
      result.expression.name.text !== 'safeParse'
    )
      return undefined;
    const schema = this.program.access(
      { expression: result.expression.expression, frame: parser },
      0,
      false,
    ).expression;
    if (!ts.isCallExpression(schema)) return undefined;
    const method = schema.expression;
    if (
      !ts.isPropertyAccessExpression(method) ||
      !this.program.imported(method.expression, 'zod', 'z')
    )
      return undefined;
    const object =
      method.name.text === 'preprocess' && schema.arguments[1]
        ? this.program.access({ expression: schema.arguments[1], frame: parser }, 0, false)
            .expression
        : schema;
    if (
      !ts.isCallExpression(object) ||
      !ts.isPropertyAccessExpression(object.expression) ||
      object.expression.name.text !== 'object' ||
      !this.program.imported(object.expression.expression, 'zod', 'z')
    )
      return undefined;
    const [shape] = object.arguments;
    const field =
      shape &&
      ts.isObjectLiteralExpression(shape) &&
      this.program.property(shape, property.name.text);
    if (!field) return undefined;
    let rule = field;
    if (
      ts.isCallExpression(rule) &&
      ts.isPropertyAccessExpression(rule.expression) &&
      rule.expression.name.text === 'optional'
    )
      rule = rule.expression.expression;
    if (
      !ts.isCallExpression(rule) ||
      !ts.isPropertyAccessExpression(rule.expression) ||
      rule.expression.name.text !== 'min' ||
      rule.arguments[0]?.getText() !== '1'
    )
      return undefined;
    let string = rule.expression.expression;
    if (
      ts.isCallExpression(string) &&
      ts.isPropertyAccessExpression(string.expression) &&
      string.expression.name.text === 'trim'
    )
      string = string.expression.expression;
    return ts.isCallExpression(string) &&
      ts.isPropertyAccessExpression(string.expression) &&
      string.expression.name.text === 'string' &&
      this.program.imported(string.expression.expression, 'zod', 'z')
      ? field
      : undefined;
  }

  private hasDefaultRouting(path: string, text: string): boolean {
    if (!/\bnext\.config\./.test(path)) return false;
    const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    const defaultObject = (value: ts.Expression | undefined) =>
      value !== undefined &&
      ts.isObjectLiteralExpression(value) &&
      value.properties.every(
        (property) =>
          property.name !== undefined &&
          (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
          !['basePath', 'redirects', 'rewrites', 'pageExtensions'].includes(property.name.text),
      );
    return file.statements.some((statement) => {
      if (ts.isExportAssignment(statement) && !statement.isExportEquals)
        return defaultObject(statement.expression);
      if (
        !ts.isFunctionDeclaration(statement) ||
        !statement.body ||
        !hasModifier(statement, ts.SyntaxKind.DefaultKeyword) ||
        !hasModifier(statement, ts.SyntaxKind.ExportKeyword)
      )
        return false;
      const returns = this.program.reachableNodes(statement.body, ts.isReturnStatement);
      return returns.length > 0 && returns.every(({ expression }) => defaultObject(expression));
    });
  }

  private renderedTags(body: ts.Block | ts.Expression): RenderedTag[] {
    const tags: RenderedTag[] = [];
    const visit = (value: ts.Expression | undefined, depth: number) => {
      if (!value || depth >= 32) return;
      const node = this.program.access({ expression: value }, 0, false).expression;
      const nested = (child: ts.Expression | undefined) => visit(child, depth + 1);
      if (ts.isJsxSelfClosingElement(node)) tags.push(node);
      else if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
        if (ts.isJsxElement(node)) tags.push(node.openingElement);
        for (const child of node.children) {
          if (ts.isJsxExpression(child)) nested(child.expression);
          else if (!ts.isJsxText(child)) nested(child);
        }
      } else if (ts.isConditionalExpression(node)) {
        const truth = this.program.truth(node.condition);
        if (truth !== false) nested(node.whenTrue);
        if (truth !== true) nested(node.whenFalse);
      } else if (ts.isBinaryExpression(node)) {
        const truth = this.program.truth(node.left);
        if (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && truth !== false)
          nested(node.right);
        if (node.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
          if (truth !== false) nested(node.left);
          if (truth !== true) nested(node.right);
        }
      }
    };
    if (ts.isBlock(body))
      for (const { expression } of this.program.reachableNodes(body, ts.isReturnStatement))
        visit(expression, 0);
    else visit(body, 0);
    return tags;
  }

  private browserInvocations(body: ts.Block) {
    const invocations: { path: readonly SourceCall[]; wiring: readonly ts.Node[] }[] = [];
    for (const tag of this.renderedTags(body)) {
      for (const attribute of tag.attributes.properties) {
        if (
          !ts.isJsxAttribute(attribute) ||
          !ts.isIdentifier(attribute.name) ||
          !/^on[A-Z]/.test(attribute.name.text) ||
          this.attribute(tag, attribute.name.text) !== attribute ||
          !attribute.initializer ||
          !ts.isJsxExpression(attribute.initializer) ||
          !attribute.initializer.expression
        )
          continue;
        const wiring = this.eventBinding(tag, attribute.name.text);
        if (!wiring) continue;
        for (const callback of this.eventCallbacks(attribute.initializer.expression)) {
          const directPaths = this.program.trace(this.program.calls({ body: callback }));
          for (const path of directPaths) {
            invocations.push({ path, wiring: [attribute.name, ...wiring] });
            const call = path.at(-1);
            const mutate = call && callProperty(call.node, 'mutate');
            if (!call || !mutate) continue;
            const owner = this.program.access({
              expression: mutate.expression,
              frame: call.frame,
            }).expression;
            if (
              !ts.isCallExpression(owner) ||
              !this.program.imported(owner.expression, '@tanstack/react-query', 'useMutation')
            )
              continue;
            const [options] = owner.arguments;
            const handler =
              options &&
              ts.isObjectLiteralExpression(options) &&
              this.program.property(options, 'mutationFn');
            if (!handler || !ts.isArrowFunction(handler)) continue;
            for (const tail of this.program.trace(this.program.calls({ body: handler }))) {
              invocations.push({ path: [...path, ...tail], wiring: [attribute.name, ...wiring] });
            }
          }
        }
      }
    }
    return invocations;
  }

  private attribute(tag: RenderedTag, name: string): ts.JsxAttribute | undefined {
    for (const part of [...tag.attributes.properties].reverse()) {
      if (ts.isJsxSpreadAttribute(part)) return undefined;
      if (ts.isIdentifier(part.name) && part.name.text === name) return part;
    }
    return undefined;
  }

  private suppliedFlag(attribute: ts.JsxAttribute): boolean | undefined {
    if (!attribute.initializer || ts.isStringLiteral(attribute.initializer)) return true;
    if (ts.isJsxExpression(attribute.initializer) && attribute.initializer.expression)
      return this.program.truth(attribute.initializer.expression);
    return undefined;
  }

  private intrinsic(tag: RenderedTag, caller?: RenderedTag): boolean {
    if (!ts.isIdentifier(tag.tagName)) return false;
    if (/^[a-z][a-z0-9]*$/.test(tag.tagName.text)) return true;
    let value = this.program.access({ expression: tag.tagName }, 0, false).expression;
    if (caller && ts.isConditionalExpression(value) && ts.isIdentifier(value.condition)) {
      const option = this.program.declaration(value.condition);
      if (!option || !ts.isBindingElement(option)) return false;
      const key = option.propertyName ?? option.name;
      if (!ts.isIdentifier(key)) return false;
      const supplied = this.attribute(caller, key.text);
      const enabled = supplied
        ? this.suppliedFlag(supplied)
        : caller.attributes.properties.some(ts.isJsxSpreadAttribute) || !option.initializer
          ? undefined
          : this.program.truth(option.initializer);
      if (enabled === undefined) return false;
      value = enabled ? value.whenTrue : value.whenFalse;
    }
    return ts.isStringLiteral(value) && /^[a-z][a-z0-9]*$/.test(value.text);
  }

  private eventBinding(
    tag: RenderedTag,
    name: string,
    depth = 0,
    caller?: RenderedTag,
  ): readonly ts.Node[] | undefined {
    if (depth >= 6) return undefined;
    const disabled = this.attribute(tag, 'disabled');
    if (disabled && this.suppliedFlag(disabled) === true) return undefined;
    if (this.intrinsic(tag, caller))
      return /^on(?:Click|DoubleClick|Submit|Change|Input|Focus|Blur|KeyDown|KeyUp|PointerDown|PointerUp)$/.test(
        name,
      )
        ? [tag.tagName]
        : undefined;

    const component = this.program.declaration(tag.tagName);
    if (!component || !ts.isFunctionDeclaration(component) || !component.body) return undefined;
    const [props] = component.parameters;
    if (!props) return undefined;
    const bindings = ts.isObjectBindingPattern(props.name) ? props.name.elements : [];
    const bound = bindings.find(
      (element) =>
        !element.dotDotDotToken && (element.propertyName ?? element.name).getText() === name,
    );
    const spread = ts.isIdentifier(props.name)
      ? props
      : !bound
        ? bindings.find((element) => element.dotDotDotToken)
        : undefined;
    const matches = (expression: ts.Expression) =>
      (bound && this.program.declaration(expression) === bound) ||
      (ts.isPropertyAccessExpression(expression) &&
        expression.name.text === name &&
        this.program.declaration(expression.expression) === props);
    for (const child of this.renderedTags(component.body)) {
      for (const [index, attribute] of child.attributes.properties.entries()) {
        let relay: { name: string; node: ts.Node } | undefined;
        if (ts.isJsxSpreadAttribute(attribute)) {
          if (
            spread &&
            this.program.declaration(attribute.expression) === spread &&
            !child.attributes.properties
              .slice(index + 1)
              .some((part) => ts.isJsxSpreadAttribute(part) || part.name.getText() === name)
          )
            relay = { name, node: attribute };
        } else if (
          ts.isIdentifier(attribute.name) &&
          this.attribute(child, attribute.name.text) === attribute &&
          attribute.initializer &&
          ts.isJsxExpression(attribute.initializer) &&
          attribute.initializer.expression
        ) {
          const value = attribute.initializer.expression;
          const consumed = matches(value)
            ? attribute.name
            : this.eventCallbacks(value)
                .flatMap((body) => this.program.calls({ body }))
                .find(({ node }) => matches(node.expression))?.node;
          if (consumed) relay = { name: attribute.name.text, node: consumed };
        }
        if (!relay) continue;
        const next = this.eventBinding(child, relay.name, depth + 1, tag);
        if (next) return [tag.tagName, relay.node, ...next];
      }
    }
    return undefined;
  }

  private eventCallbacks(value: ts.Expression): readonly ts.ArrowFunction[] {
    if (ts.isArrowFunction(value)) return [value];
    if (!ts.isConditionalExpression(value)) return [];
    const truth = this.program.truth(value.condition);
    return [
      ...(truth !== false && ts.isArrowFunction(value.whenTrue) ? [value.whenTrue] : []),
      ...(truth !== true && ts.isArrowFunction(value.whenFalse) ? [value.whenFalse] : []),
    ];
  }

  private locator(node: ts.Node, end = node.end): OnboardingLocator {
    const source = node.getSourceFile();
    return {
      path: this.program.path(node),
      startByte: Buffer.byteLength(source.text.slice(0, node.getStart(source))),
      endByte: Buffer.byteLength(source.text.slice(0, end)),
    };
  }

  /** Checks an imported Fastify constructor and a concrete route on its local const instance. */
  static hasFastifyRoute(root: string, source: ReadonlyMap<string, string>): boolean {
    const prefix = root === '.' ? '' : root + '/';
    const manifest = source.get(prefix + 'package.json');
    if (!manifest) return false;
    try {
      if (!fastifyPackage.safeParse(JSON.parse(manifest)).success) return false;
    } catch {
      return false;
    }

    return [...source].some(([path, text]) => {
      if (!path.startsWith(prefix) || !/\.[cm]?ts$/.test(path)) return false;
      const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
      const factoryNames = new Set(
        file.statements.flatMap((statement) => {
          if (
            !ts.isImportDeclaration(statement) ||
            !ts.isStringLiteral(statement.moduleSpecifier) ||
            statement.moduleSpecifier.text !== 'fastify' ||
            statement.importClause?.isTypeOnly
          )
            return [];
          return statement.importClause?.name ? [statement.importClause.name.text] : [];
        }),
      );
      if (factoryNames.size === 0) return false;
      const instances = new Set(
        file.statements.flatMap((statement) => {
          if (
            !ts.isVariableStatement(statement) ||
            !(statement.declarationList.flags & ts.NodeFlags.Const)
          )
            return [];
          return statement.declarationList.declarations.flatMap(({ name, initializer }) =>
            ts.isIdentifier(name) &&
            initializer &&
            ts.isCallExpression(initializer) &&
            ts.isIdentifier(initializer.expression) &&
            factoryNames.has(initializer.expression.text)
              ? [name.text]
              : [],
          );
        }),
      );
      return file.statements.some((statement) => {
        if (!ts.isExpressionStatement(statement)) return false;
        const call = statement.expression;
        if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression))
          return false;
        const { name, expression } = call.expression;
        const [path, handler] = call.arguments;
        return (
          ts.isIdentifier(expression) &&
          instances.has(expression.text) &&
          /^(get|head|post|put|patch|delete|options)$/.test(name.text) &&
          path !== undefined &&
          ts.isStringLiteral(path) &&
          path.text.startsWith('/') &&
          handler !== undefined &&
          (ts.isArrowFunction(handler) ||
            ts.isFunctionExpression(handler) ||
            (ts.isIdentifier(handler) &&
              file.statements.some(
                (candidate) =>
                  ts.isFunctionDeclaration(candidate) &&
                  candidate.name?.text === handler.text &&
                  candidate.body,
              )))
        );
      });
    });
  }
}
