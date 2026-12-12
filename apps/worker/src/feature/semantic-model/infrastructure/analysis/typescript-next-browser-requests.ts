import ts from 'typescript';
import type {
  IdentityKey,
  Record_BehaviorPath,
  Record_Callable,
  Record_TargetBinding,
  RecordId,
  RecordKind,
} from '@narys/semantic-model';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import { AssociationKinds, ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';
import type { StructuralKnowledge } from '../../domain/structural-knowledge';
import {
  TypeScriptBrowserBindings,
  type BrowserChildrenOutlet,
  type BrowserComponentProps,
} from './typescript-browser-bindings';
import {
  TypeScriptBrowserCalls,
  type BrowserCallable,
  type BrowserInvocation,
} from './typescript-browser-calls';
import { TypeScriptFlowExpressions } from './typescript-flow-expressions';
import type {
  NextAppRouterKnowledge,
  NextRoutingApplication,
  TypeScriptNextRoutes,
} from './typescript-next-routes';

const events = new Map([
  ['onSubmit', 'submit'],
  ['onClick', 'click'],
]);
const browserMethods = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
type Element = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

interface BrowserRequestSite {
  readonly method: string;
  readonly input: ts.Expression;
  readonly address?: readonly string[];
}

interface BrowserContext {
  readonly application: NextRoutingApplication;
  readonly rendered: readonly ts.Node[];
  readonly client: boolean;
  readonly use?: BrowserComponentUse;
}

interface BrowserComponentUse extends BrowserComponentProps {
  readonly suppliedIn: BrowserContext;
  readonly children: readonly ts.JsxChild[];
  readonly suppliers: ReadonlySet<BrowserCallable>;
}

interface BrowserEvent {
  readonly control: Element;
  readonly attribute: ts.JsxAttribute;
  readonly type: string;
  readonly handler: Record_Callable;
}

interface RequestSegment {
  readonly invocation: BrowserInvocation;
  readonly binding?: Record_TargetBinding;
  readonly continuationEvidence?: readonly RecordId<typeof RecordKinds.SourceSpan>[];
}

interface BrowserAnalysisInput {
  readonly origin: SourceOrigin;
  readonly program: ts.Program;
  readonly knowledge: StructuralKnowledge;
  readonly routes: TypeScriptNextRoutes;
  readonly backend: NextAppRouterKnowledge;
  readonly path: (source: ts.SourceFile) => string;
  readonly span: (node: ts.Node) => RecordId<typeof RecordKinds.SourceSpan>;
  readonly callable: (node: ts.Declaration) => Record_Callable | undefined;
}

/** Proves source-defined browser request paths in the context of a rendered Next.js page. */
export class TypeScriptNextBrowserRequests {
  readonly #checker: ts.TypeChecker;
  readonly #calls: TypeScriptBrowserCalls;
  readonly #bindings: TypeScriptBrowserBindings;
  readonly #input: BrowserAnalysisInput;

  public constructor(input: BrowserAnalysisInput) {
    this.#input = input;

    this.#checker = input.program.getTypeChecker();
    this.#bindings = new TypeScriptBrowserBindings(
      this.#checker,
      (source) => input.routes.packageManifest(input.path(source)),
      input.program.getSourceFiles().filter(({ isDeclarationFile }) => !isDeclarationFile),
    );
    this.#calls = new TypeScriptBrowserCalls(
      input.origin,
      input.knowledge,
      this.#checker,
      input.callable,
    );
  }

  public establish(source: ts.SourceFile): void {
    const application = this.#input.routes.page(this.#input.path(source));
    if (application === undefined || this.#input.program.getSyntacticDiagnostics(source).length > 0)
      return;
    const symbol = this.#checker.getSymbolAtLocation(source);
    if (symbol === undefined) return;
    const declaration = this.#checker
      .getExportsOfModule(symbol)
      .find(({ name }) => name === 'default')?.valueDeclaration;
    const page = this.#bindings.componentDeclaration(declaration);
    if (page === undefined) return;
    this.#component(page, { application, client: false, rendered: [page.name ?? page] }, new Set());
  }

  #component(
    component: BrowserCallable,
    context: BrowserContext,
    seen: ReadonlySet<BrowserCallable>,
  ): void {
    if (seen.has(component) || this.#input.callable(component) === undefined) return;
    const directives = this.#directives(component.getSourceFile());
    if (directives.has('use server')) return;
    const nested = { ...context, client: context.client || directives.has('use client') };
    const stack = new Set([...seen, component]);
    if (!ts.isBlock(component.body)) {
      this.#render(component.body, nested, stack);
      return;
    }
    const visit = (statement: ts.Statement): boolean => {
      if (ts.isReturnStatement(statement)) {
        if (statement.expression !== undefined) this.#render(statement.expression, nested, stack);
        return false;
      }
      if (ts.isThrowStatement(statement)) return false;
      if (ts.isIfStatement(statement)) {
        const truth = this.#renderedTruth(statement.expression, context.use);
        const whenTrue = truth !== false && visit(statement.thenStatement);
        const whenFalse =
          truth !== true &&
          (statement.elseStatement === undefined || visit(statement.elseStatement));
        return whenTrue || whenFalse;
      }
      if (ts.isTryStatement(statement))
        return statement.finallyBlock === undefined && visit(statement.tryBlock);
      if (ts.isBlock(statement)) return statement.statements.every(visit);
      return (
        ts.isVariableStatement(statement) ||
        ts.isExpressionStatement(statement) ||
        ts.isEmptyStatement(statement) ||
        ts.isFunctionDeclaration(statement)
      );
    };
    visit(component.body);
  }

  #render(
    expression: ts.Expression,
    context: BrowserContext,
    seen: ReadonlySet<BrowserCallable>,
  ): void {
    const node = TypeScriptFlowExpressions.unwrap(expression);
    const { use } = context;
    const element = ts.isJsxElement(node)
      ? node.openingElement
      : ts.isJsxSelfClosingElement(node)
        ? node
        : undefined;
    const tag = element?.tagName;
    const native = tag !== undefined && ts.isIdentifier(tag) && /^[a-z]/u.test(tag.text);
    if (native && tag.text === 'template') return;
    const outlet =
      use !== undefined && use.children.length > 0
        ? this.#bindings.childrenOutlet(node, use)
        : undefined;
    if (native && element !== undefined && this.#inactiveMarkup(element, use, outlet)) return;
    if (use !== undefined && outlet !== undefined) {
      this.#children(
        use.children,
        { ...use.suppliedIn, rendered: [...context.rendered, outlet.node] },
        use.suppliers,
      );
      if (ts.isIdentifier(node)) return;
    }
    if (element !== undefined) {
      if (native) {
        if (context.client) this.#events(element, context);
        if (
          ts.isJsxElement(node) &&
          !element.attributes.properties.some(
            (property) =>
              ts.isJsxAttribute(property) && property.name.getText() === 'dangerouslySetInnerHTML',
          )
        )
          this.#children(node.children, context, seen);
      } else {
        this.#renderComponent(
          element.tagName,
          context,
          {
            element,
            children: ts.isJsxElement(node) ? node.children : [],
            suppliers: seen,
          },
          [element],
        );
      }
      return;
    }
    if (ts.isCallExpression(node)) {
      const factory = this.#bindings.reactElement(node);
      if (factory !== undefined)
        this.#renderComponent(
          factory.component,
          context,
          {
            element: node,
            children: [],
            suppliers: seen,
          },
          factory.evidence,
        );
    } else if (ts.isJsxFragment(node)) this.#children(node.children, context, seen);
    else if (ts.isConditionalExpression(node)) {
      const truth = this.#renderedTruth(node.condition, use);
      if (truth !== false) this.#render(node.whenTrue, context, seen);
      if (truth !== true) this.#render(node.whenFalse, context, seen);
    } else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
      this.#renderedTruth(node.left, use) !== false
    ) {
      this.#render(node.right, context, seen);
    }
  }

  #renderComponent(
    type: ts.Node,
    context: BrowserContext,
    use: Omit<BrowserComponentUse, 'component' | 'suppliedIn'>,
    evidence: readonly ts.Node[],
  ): void {
    const component = this.#bindings.component(type);
    if (component === undefined) return;
    this.#component(
      component,
      {
        ...context,
        rendered: [...context.rendered, ...evidence],
        use: { ...use, component, suppliedIn: context },
      },
      use.suppliers,
    );
  }

  #inactiveMarkup(
    element: Element,
    use: BrowserComponentUse | undefined,
    outlet: BrowserChildrenOutlet | undefined,
  ): boolean {
    const unchecked = new Set(['hidden', 'inert']);
    const active = (property: ts.JsxAttribute, context: BrowserComponentUse | undefined) => {
      if (!ts.isIdentifier(property.name) || !unchecked.delete(property.name.text)) return false;
      const value = property.initializer;
      if (value === undefined) return true;
      if (ts.isStringLiteral(value)) return value.text.length > 0;
      return (
        ts.isJsxExpression(value) &&
        value.expression !== undefined &&
        this.#renderedTruth(value.expression, context) === true
      );
    };
    for (const property of [...element.attributes.properties].reverse()) {
      if (ts.isJsxAttribute(property)) {
        if (active(property, use)) return true;
      } else if (outlet?.node === property) {
        if ([...outlet.forwarded].reverse().some((prop) => active(prop, use?.suppliedIn.use)))
          return true;
      } else if (unchecked.size > 0) {
        // The unverified spread can supply either remaining attribute.
        return true;
      }
    }
    return false;
  }

  #renderedTruth(
    expression: ts.Expression,
    use: BrowserComponentUse | undefined,
  ): boolean | undefined {
    return (
      TypeScriptFlowExpressions.literalTruth(expression) ??
      (use === undefined ? undefined : this.#bindings.propTruth(expression, use))
    );
  }

  #children(
    children: readonly ts.JsxChild[],
    context: BrowserContext,
    seen: ReadonlySet<BrowserCallable>,
  ): void {
    for (const child of children) {
      if (ts.isJsxExpression(child)) {
        if (child.expression !== undefined) this.#render(child.expression, context, seen);
      } else if (!ts.isJsxText(child)) this.#render(child, context, seen);
    }
  }

  #directives(source: ts.SourceFile): ReadonlySet<string> {
    const values = new Set<string>();
    for (const statement of source.statements) {
      if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
      values.add(statement.expression.text);
    }
    return values;
  }

  #events(control: Element, context: BrowserContext): void {
    const properties = control.attributes.properties;
    for (const [index, property] of properties.entries()) {
      if (!ts.isJsxAttribute(property) || !ts.isIdentifier(property.name)) continue;
      const type = events.get(property.name.text);
      if (type === undefined || (type === 'submit' && control.tagName.getText() !== 'form'))
        continue;
      if (type === 'click' && this.#disabled(control)) continue;
      if (
        properties
          .slice(index + 1)
          .some(
            (item) =>
              ts.isJsxSpreadAttribute(item) || item.name.getText() === property.name.getText(),
          )
      )
        continue;
      const value = property.initializer;
      if (value === undefined || !ts.isJsxExpression(value) || value.expression === undefined)
        continue;
      const callable = TypeScriptBrowserCalls.callable(value.expression)
        ? value.expression
        : this.#bindings.component(value.expression);
      if (callable === undefined) continue;
      const handler = this.#input.callable(callable);
      if (handler !== undefined)
        this.#trace(
          callable,
          { control, attribute: property, type, handler },
          context,
          [],
          new Set(),
          context.use,
        );
    }
  }

  #disabled(control: Element): boolean {
    if (!['button', 'input', 'select', 'textarea'].includes(control.tagName.getText()))
      return false;
    return control.attributes.properties.some((property) => {
      if (!ts.isJsxAttribute(property) || property.name.getText() !== 'disabled') return false;
      const value = property.initializer;
      return (
        value === undefined ||
        ts.isStringLiteral(value) ||
        (ts.isJsxExpression(value) &&
          value.expression !== undefined &&
          TypeScriptFlowExpressions.literalTruth(value.expression) === true)
      );
    });
  }

  #trace(
    callable: BrowserCallable,
    event: BrowserEvent,
    context: BrowserContext,
    prefix: readonly RequestSegment[],
    active: ReadonlySet<BrowserCallable>,
    use: BrowserComponentUse | undefined,
  ): void {
    if (active.has(callable)) return;
    const stack = new Set([...active, callable]);
    for (const invocation of this.#calls.of(callable, (condition) =>
      use === undefined ? undefined : this.#bindings.propTruth(condition, use),
    )) {
      const site = this.#request(invocation.expression);
      if (site !== undefined) {
        this.#contribute(event, context, [...prefix, { invocation }], site);
        continue;
      }
      const target = this.#calls.target(invocation);
      if (target !== undefined) {
        this.#trace(
          target.callable,
          event,
          context,
          [...prefix, { invocation, binding: target.binding }],
          stack,
          use,
        );
        continue;
      }
      const prop = use?.suppliedIn.client
        ? this.#bindings.callbackProp(invocation.expression, use)
        : undefined;
      const dispatched = prop ?? this.#bindings.mutation(invocation.expression);
      if (dispatched === undefined) continue;
      const callback = this.#input.callable(dispatched.callable);
      if (callback === undefined) continue;
      const continuationEvidence = [
        ...new Set([...dispatched.evidence.map(this.#input.span), ...callback.evidenceIds]),
      ].sort();
      this.#trace(
        dispatched.callable,
        event,
        context,
        [...prefix, { invocation, continuationEvidence }],
        stack,
        prop === undefined ? use : use?.suppliedIn.use,
      );
    }
  }

  #request(call: ts.CallExpression): BrowserRequestSite | undefined {
    if (!this.#global(call.expression, 'fetch')) return undefined;
    const [input, options] = call.arguments;
    if (input === undefined) return undefined;
    let method = 'GET';
    if (options !== undefined) {
      if (!ts.isObjectLiteralExpression(options)) return undefined;
      for (const property of options.properties) {
        if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property))
          return undefined;
        const name = property.name;
        if (!ts.isIdentifier(name) && !ts.isStringLiteral(name)) return undefined;
        if (name.text !== 'method') continue;
        if (!ts.isPropertyAssignment(property) || !ts.isStringLiteral(property.initializer))
          return undefined;
        method = property.initializer.text;
      }
    }
    if (!browserMethods.has(method)) return undefined;
    const pattern = this.#address(input);
    const address =
      pattern?.startsWith('/') === true && !pattern.startsWith('//')
        ? pattern === '/'
          ? []
          : pattern.slice(1).split('/')
        : undefined;
    const supported =
      address !== undefined &&
      address.every(
        (part) => part === '{}' || (/^[\w.~-]+$/u.test(part) && part !== '.' && part !== '..'),
      );
    return { input, method, ...(supported ? { address } : {}) };
  }

  #address(expression: ts.Expression): string | undefined {
    const node = TypeScriptFlowExpressions.unwrap(expression);
    const literal = (text: string) => (/^[\w./~-]*$/u.test(text) ? text : undefined);
    if (ts.isStringLiteralLike(node)) return literal(node.text);
    const argument = ts.isCallExpression(node) ? node.arguments[0] : undefined;
    if (
      ts.isCallExpression(node) &&
      this.#global(node.expression, 'encodeURIComponent') &&
      node.arguments.length === 1 &&
      argument !== undefined
    ) {
      const value = TypeScriptFlowExpressions.unwrap(argument);
      if (!ts.isStringLiteralLike(value)) return '{}';
      return /^[\w.~-]*$/u.test(value.text) ? value.text : undefined;
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const left = this.#address(node.left);
      const right = this.#address(node.right);
      return left === undefined || right === undefined ? undefined : left + right;
    }
    if (!ts.isTemplateExpression(node)) return undefined;
    let pattern = literal(node.head.text);
    for (const span of node.templateSpans) {
      const value = this.#address(span.expression);
      const following = literal(span.literal.text);
      if (pattern === undefined || value === undefined || following === undefined) return undefined;
      pattern += value + following;
    }
    return pattern;
  }

  #global(expression: ts.Expression, name: string): boolean {
    if (!ts.isIdentifier(expression) || expression.text !== name) return false;
    const declarations = this.#checker.getSymbolAtLocation(expression)?.declarations;
    return (
      declarations !== undefined &&
      declarations.length > 0 &&
      declarations.every((node) =>
        this.#input.program.isSourceFileDefaultLibrary(node.getSourceFile()),
      )
    );
  }

  #contribute(
    event: BrowserEvent,
    context: BrowserContext,
    segments: readonly RequestSegment[],
    request: BrowserRequestSite,
  ): void {
    const final = segments.at(-1);
    if (final === undefined) return;
    const { knowledge, backend, routes, span } = this.#input;
    const { application } = context;
    const receiver =
      request.address === undefined ? undefined : routes.receiver(application, request.address);
    const operation =
      receiver === undefined ? undefined : backend.operation(receiver, request.method);
    const controlEvidence = span(event.control.tagName);
    const triggerEvidence = span(event.attribute);
    const addressEvidence = span(request.input);
    const requestEvidence = [
      ...new Set([addressEvidence, ...final.invocation.site.evidenceIds]),
    ].sort();
    const renderEvidence = [...context.rendered.map(span), triggerEvidence];
    const app = backend.renderedApplication(application, renderEvidence);
    const applicationEvidence = [
      ...new Set([...(app?.evidenceIds ?? []), ...renderEvidence]),
    ].sort();
    const origin = application.packageSource.fileName;
    const control = this.#identity(RecordKinds.Frontend.UserInterfaceElement, 'source-occurrence', [
      origin,
      controlEvidence,
    ]);
    const action = this.#identity(RecordKinds.Frontend.UserAction, 'source-occurrence', [
      control.id,
      triggerEvidence,
    ]);
    const eventBinding = this.#identity(
      RecordKinds.Frontend.EventHandlerBinding,
      'contextual-finding',
      [action.id, event.handler.id],
    );
    const written = this.#identity(
      RecordKinds.Frontend.WrittenRequestDestination,
      'source-occurrence',
      [addressEvidence],
    );
    const outbound = this.#identity(RecordKinds.Frontend.OutboundHttpRequest, 'source-occurrence', [
      origin,
      final.invocation.site.id,
    ]);

    knowledge.useOntology('frontend_backend_bridge');
    knowledge.establish({
      ...control,
      evidenceIds: [controlEvidence],
      descriptiveName: event.control.tagName.getText(),
    });
    if (app !== undefined) {
      knowledge.relate({
        kind: AssociationKinds.Frontend.HasInterfaceElement,
        sourceId: app.id,
        targetId: control.id,
      });
    }
    knowledge.establish({ ...action, evidenceIds: [triggerEvidence], descriptiveName: event.type });
    knowledge.establish({
      ...eventBinding,
      evidenceIds: [triggerEvidence],
      extensions: {
        [ExtensionFields.Frontend.BoundHandler]: [event.handler.id],
        [ExtensionFields.Frontend.EventTargetElement]: [control.id],
        [ExtensionFields.Frontend.EventType]: [event.type],
      },
    });
    knowledge.relate({
      kind: AssociationKinds.Frontend.OffersUserAction,
      sourceId: control.id,
      targetId: action.id,
    });
    knowledge.relate({
      kind: AssociationKinds.Frontend.HasEventHandlerBinding,
      sourceId: action.id,
      targetId: eventBinding.id,
    });

    const mounted = operation?.extensions?.[ExtensionFields.Backend.MountedPathTemplate]?.[0]
      ?.slice(1)
      .split('/');
    const relative =
      request.address === undefined
        ? undefined
        : '/' +
          request.address
            .map((part, index) => (part === '{}' ? (mounted?.[index] ?? '{encodedSegment}') : part))
            .join('/');
    const destination =
      relative === undefined
        ? undefined
        : this.#identity(RecordKinds.Frontend.ResolvedRequestDestination, 'contextual-finding', [
            outbound.id,
            relative,
          ]);
    knowledge.establish({
      ...written,
      evidenceIds: [addressEvidence],
      extensions: {
        [ExtensionFields.Frontend.WrittenDestinationExpression]: [request.input.getText()],
      },
    });
    if (destination !== undefined && relative !== undefined)
      knowledge.establish({
        ...destination,
        evidenceIds: requestEvidence,
        extensions: {
          [ExtensionFields.Frontend.ResolvedDestinationAddress]: [relative],
          [ExtensionFields.Frontend.ResolvedDestinationContext]: [origin],
        },
      });
    knowledge.establish({
      ...outbound,
      evidenceIds: requestEvidence,
      extensions: {
        [ExtensionFields.Frontend.RequestCallSite]: [final.invocation.site.id],
        [ExtensionFields.Frontend.OutboundRequestMethod]: [request.method],
        [ExtensionFields.Frontend.WrittenRequestDestination]: [written.id],
        ...(destination === undefined
          ? { [ExtensionFields.Frontend.DestinationResolution]: ['unresolved'] }
          : {
              [ExtensionFields.Frontend.ResolvedRequestDestination]: [destination.id],
              [ExtensionFields.Frontend.DestinationResolution]: ['resolved-relative'],
            }),
      },
    });

    let next: Record_BehaviorPath | undefined;
    for (const { invocation, binding, continuationEvidence } of [...segments].reverse()) {
      const path = {
        ...this.#identity(RecordKinds.BehaviorPath, 'contextual-finding', [
          action.id,
          invocation.site.id,
          binding?.id ?? '',
          next?.id ?? '',
          ...(continuationEvidence ?? []),
        ]),
        evidenceIds: [
          ...new Set([
            ...invocation.site.evidenceIds,
            ...[...invocation.positive, ...invocation.negative].flatMap(
              ({ evidenceIds }) => evidenceIds,
            ),
            ...(binding?.evidenceIds ?? []),
            ...(continuationEvidence ?? []),
          ]),
        ].sort(),
        ...(invocation.site.callerId === undefined ? {} : { callableId: invocation.site.callerId }),
        leadingCallSiteId: invocation.site.id,
        requiredTrueGuardIds: invocation.positive.map(({ id }) => id),
        requiredFalseGuardIds: invocation.negative.map(({ id }) => id),
        selectedBindingIds: binding === undefined ? [] : [binding.id],
        ...(next === undefined ? {} : { nextPathId: next.id }),
      } satisfies Record_BehaviorPath;
      knowledge.establish(path);
      if (next === undefined)
        knowledge.relate({
          kind: AssociationKinds.Frontend.CanInitiateOutboundRequest,
          sourceId: path.id,
          targetId: outbound.id,
        });
      next = path;
    }
    if (next === undefined) return;
    knowledge.relate({
      kind: AssociationKinds.Frontend.HasBrowserBehaviorPath,
      sourceId: action.id,
      targetId: next.id,
    });
    const assessment = this.#identity(
      RecordKinds.FrontendBackendBridge.ReceiverAssessment,
      'contextual-finding',
      [outbound.id, next.id, operation?.id ?? '', ...applicationEvidence],
    );
    const resolved = operation !== undefined && app !== undefined;
    knowledge.establish({
      ...assessment,
      evidenceIds: [triggerEvidence],
      extensions: {
        [ExtensionFields.FrontendBackendBridge.AssessedRequest]: [outbound.id],
        [ExtensionFields.FrontendBackendBridge.SelectedBrowserPath]: [next.id],
        [ExtensionFields.FrontendBackendBridge.RequestEvidence]: requestEvidence,
        ...(!resolved
          ? {
              [ExtensionFields.FrontendBackendBridge.ReceiverResolution]: ['unresolved'],
            }
          : {
              [ExtensionFields.FrontendBackendBridge.ReceiverResolution]: ['resolved'],
              [ExtensionFields.FrontendBackendBridge.ReceivingApplication]: [app.id],
              [ExtensionFields.FrontendBackendBridge.ReceivingOperation]: [operation.id],
              [ExtensionFields.FrontendBackendBridge.ApplicationContextEvidence]:
                applicationEvidence.filter((id) => id !== triggerEvidence),
              [ExtensionFields.FrontendBackendBridge.ReceivingOperationEvidence]:
                operation.evidenceIds,
            }),
      },
    });
    if (resolved) {
      knowledge.assess({
        subjectId: assessment.id,
        analysis: 'frontend_backend_bridge',
        status: 'complete',
        gapIds: [],
      });
    } else {
      knowledge.discloseCoverageGap(
        assessment.id,
        'frontend_backend_bridge',
        request.address === undefined
          ? 'The browser destination could not be resolved as a same-origin path.'
          : 'The pinned routing context did not establish a receiving operation for this request.',
        [...new Set([...requestEvidence, ...applicationEvidence])].sort(),
      );
    }
  }

  #identity<Kind extends RecordKind>(
    kind: Kind,
    policy: IdentityKey['policy'],
    parts: readonly string[],
  ) {
    const identity = { policy, key: CanonicalIdentity.tuple([kind, ...parts]) };
    return { id: CanonicalIdentity.recordId<Kind>(this.#input.origin, identity), kind, identity };
  }
}
