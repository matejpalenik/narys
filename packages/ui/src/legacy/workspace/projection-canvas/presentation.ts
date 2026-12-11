import mapping from '@narys/projection/mapping-registry.json';
import type {
  Edge,
  FlowQualifier,
  Node,
  ProjectionKind,
  RelationFamily,
  RoleAnnotation,
} from '@narys/projection/model';

type Tone =
  'neutral' | 'invocation' | 'repeat' | 'decision' | 'success' | 'exception' | 'data' | 'uncertain';

export const components = {
  StructuralComponent: { label: 'Structure', tone: 'neutral' },
  Resource: { label: 'Resource', tone: 'data' },
  Operation: { label: 'Operation', tone: 'invocation' },
  Callable: { label: 'Callable', tone: 'invocation' },
  Sequence: { label: 'Sequence', tone: 'neutral' },
  Loop: { label: 'Loop', tone: 'repeat' },
  Decision: { label: 'Decision', tone: 'decision' },
  Selection: { label: 'Selection', tone: 'decision' },
  BranchRegion: { label: 'Branch', tone: 'decision' },
  ExceptionBoundary: { label: 'Exception boundary', tone: 'exception' },
  Action: { label: 'Action', tone: 'neutral' },
  ControlTransfer: { label: 'Transfer', tone: 'repeat' },
  Summary: { label: 'Summary', tone: 'neutral' },
  BoundaryReference: { label: 'Scope reference', tone: 'neutral' },
  ControlPoint: { label: 'Control point', tone: 'neutral' },
} satisfies Record<ProjectionKind, { label: string; tone: Tone }>;

const relations = {
  contract: ['neutral', 'dotted'],
  declaration: ['neutral', 'dotted'],
  dependency: ['invocation', 'dotted'],
  capability: ['invocation', 'solid'],
  implementation: ['data', 'dash-dot'],
  structural: ['neutral', 'solid'],
  'auth-capability': ['decision', 'dashed'],
  authorization: ['decision', 'dotted'],
  registration: ['repeat', 'dash-dot'],
  'selected-trace': ['invocation', 'dashed'],
  'work-capability': ['invocation', 'solid'],
  'retry-policy': ['repeat', 'dotted'],
  request: ['repeat', 'dashed'],
  'event-binding': ['repeat', 'dash-dot'],
  'interface-membership': ['neutral', 'dotted'],
  'negative-finding': ['uncertain', 'dotted'],
  'framework-reference': ['neutral', 'dotted'],
  'schema-reference': ['data', 'dotted'],
  schema: ['data', 'solid'],
  scenario: ['neutral', 'dashed'],
  'invocation-definition': ['invocation', 'dotted'],
  'target-selection': ['decision', 'dashed'],
  effect: ['data', 'solid'],
  trigger: ['repeat', 'dash-dot'],
  invocation: ['invocation', 'dashed'],
  'module-reference': ['neutral', 'dotted'],
  communication: ['repeat', 'dashed'],
} satisfies Record<RelationFamily, readonly [Tone, string]>;

const flow = {
  normal: ['neutral', 'solid', ''],
  true: ['neutral', 'solid', 'True'],
  false: ['neutral', 'solid', 'False'],
  case: ['decision', 'solid', 'Case'],
  default: ['decision', 'solid', 'Default'],
  'case-unmatched': ['decision', 'dashed', 'Unmatched'],
  'iteration-next': ['repeat', 'solid', 'Next item'],
  'iteration-exhausted': ['neutral', 'solid', 'Exhausted'],
  exception: ['exception', 'dashed', 'Exception'],
  throw: ['exception', 'dashed', 'Throw'],
  return: ['success', 'solid', 'Return'],
  break: ['repeat', 'solid', 'Break'],
  continue: ['repeat', 'solid', 'Continue'],
  'finally-enter': ['repeat', 'dash-dot', 'Finally entry'],
  'finally-resume': ['repeat', 'dash-dot', 'Finally resume'],
} satisfies Record<FlowQualifier['transitionKind'], readonly [Tone, string, string]>;

const relationshipVerbs = {
  StructuralPart: 'contains',
  Declares: 'declares',
  DependsOn: 'depends on',
  ExposesOperation: 'exposes',
  ImplementedBy: 'is implemented by',
};

class ProjectionPresentation {
  private constructor() {}

  public static placementLabel(
    this: void,
    nodes: readonly Pick<Node, 'id' | 'label'>[],
    nodeId: string,
  ): string {
    return nodes.find(({ id }) => id === nodeId)?.label ?? 'Unknown placement';
  }

  public static describeArchitectureRelationship(
    this: void,
    side: 'Before' | 'After',
    relationship: { kind: keyof typeof relationshipVerbs; sourceId: string; targetId: string },
    labels: ReadonlyMap<string, string>,
  ): string {
    const source = labels.get(relationship.sourceId) ?? 'Endpoint label unavailable';
    const target = labels.get(relationship.targetId) ?? 'Endpoint label unavailable';
    return `${side} · ${source} ${relationshipVerbs[relationship.kind]} ${target}`;
  }

  public static humanize(this: void, value: string): string {
    const label = value
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replaceAll('-', ' ')
      .replaceAll('_', ' ');
    return label.charAt(0).toUpperCase() + label.slice(1);
  }

  public static nodePresentation(
    this: void,
    node: Node,
  ): { icon: string; tone: string; label: string } {
    const family = components[node.kind];
    const base = mapping.recordKinds[node.recordKind];
    const facet =
      node.identity === 'primary' &&
      node.facets
        .map((key) => mapping.facets[key])
        .find(
          (item) =>
            'iconOverride' in item &&
            item.variant === node.variant &&
            'allowedPrimaryCoreKinds' in item &&
            item.allowedPrimaryCoreKinds.includes(node.recordKind),
        );
    const icon =
      node.identity === 'alias'
        ? mapping.projectionKinds.BoundaryReference.icon
        : facet && 'iconOverride' in facet
          ? facet.iconOverride
          : 'icon' in base && base.variant === node.variant
            ? base.icon
            : undefined;
    if (!icon) throw new Error(`Unregistered visual variant: ${node.recordKind}/${node.variant}`);
    const tone =
      node.variant === 'return'
        ? 'success'
        : node.variant === 'throw' || node.variant === 'catch'
          ? 'exception'
          : node.variant === 'finally'
            ? 'repeat'
            : node.variant === 'invocation' || node.variant === 'await'
              ? 'invocation'
              : family.tone;
    return {
      icon,
      tone,
      label:
        node.identity === 'alias' ? family.label : ProjectionPresentation.humanize(node.variant),
    };
  }

  public static roleLabel(this: void, role: RoleAnnotation): string {
    return mapping.semanticRoles[role.roleIri].label;
  }

  public static edgePresentation(this: void, edge: Edge) {
    if (edge.kind === 'relation') {
      const [tone, pattern] = relations[edge.family];
      const conditional = edge.contributions.some(
        (item) =>
          item.qualifierIds.length > 0 ||
          ['possible-implementation', 'potential-effect', 'configured'].includes(item.modality),
      );
      const name = ProjectionPresentation.humanize(edge.family);
      const label = [
        name,
        conditional ? 'qualified' : '',
        edge.derivation === 'aggregated' ? 'aggregate' : '',
      ]
        .filter(Boolean)
        .join(' · ');
      return {
        tone,
        pattern: conditional && pattern === 'solid' ? 'dashed' : pattern,
        label,
        name: label,
      };
    }
    const qualifier = edge.qualifier;
    const [tone, pattern, base] = flow[qualifier.transitionKind];
    const label = [qualifier.caseExpression ?? base, qualifier.cleanup?.token]
      .filter(Boolean)
      .join(' · ');
    return { tone, pattern, label, name: label || 'Normal flow' };
  }

  public static contributesToForwardLayout(this: void, edge: Edge): boolean {
    return (
      edge.kind === 'relation' ||
      !(
        [
          'exception',
          'throw',
          'continue',
          'finally-resume',
        ] satisfies FlowQualifier['transitionKind'][]
      ).some((kind) => kind === edge.qualifier.transitionKind)
    );
  }
}

export const humanize = ProjectionPresentation.humanize;
export const nodePresentation = ProjectionPresentation.nodePresentation;
export const roleLabel = ProjectionPresentation.roleLabel;
export const edgePresentation = ProjectionPresentation.edgePresentation;
export const contributesToForwardLayout = ProjectionPresentation.contributesToForwardLayout;
export const placementLabel = ProjectionPresentation.placementLabel;
export const describeArchitectureRelationship =
  ProjectionPresentation.describeArchitectureRelationship;
