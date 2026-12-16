import type { Edge, FlowQualifier, RelationEdge, RelationFamily } from '@narys/projection/model';

type Pattern = 'solid' | 'dotted' | 'dashed' | 'dash-dot';

const relations: Record<RelationFamily, Pattern> = {
  contract: 'dotted',
  declaration: 'dotted',
  dependency: 'dotted',
  capability: 'solid',
  implementation: 'dash-dot',
  structural: 'solid',
  'auth-capability': 'dashed',
  authorization: 'dotted',
  registration: 'dash-dot',
  'selected-trace': 'dashed',
  'work-capability': 'solid',
  'retry-policy': 'dotted',
  request: 'dashed',
  'event-binding': 'dash-dot',
  'interface-membership': 'dotted',
  'negative-finding': 'dotted',
  'framework-reference': 'dotted',
  'schema-reference': 'dotted',
  schema: 'solid',
  scenario: 'dashed',
  'invocation-definition': 'dotted',
  'target-selection': 'dashed',
  effect: 'solid',
  trigger: 'dash-dot',
  invocation: 'dashed',
  'module-reference': 'dotted',
  communication: 'dashed',
};

const transitions: Record<FlowQualifier['transitionKind'], readonly [Pattern, string]> = {
  normal: ['solid', 'Normal flow'],
  true: ['solid', 'True'],
  false: ['solid', 'False'],
  case: ['solid', 'Case'],
  default: ['solid', 'Default'],
  'case-unmatched': ['dashed', 'Unmatched'],
  'iteration-next': ['solid', 'Next item'],
  'iteration-exhausted': ['solid', 'Exhausted'],
  exception: ['dashed', 'Exception'],
  throw: ['dashed', 'Throw'],
  return: ['solid', 'Return'],
  break: ['solid', 'Break'],
  continue: ['solid', 'Continue'],
  'finally-enter': ['dash-dot', 'Finally entry'],
  'finally-resume': ['dash-dot', 'Finally resume'],
};

function aggregateCount({ contributions }: RelationEdge) {
  const witnesses = contributions.map(({ witness }) => witness);
  if (witnesses.every((witness) => witness.kind === 'binding')) {
    const count = new Set(witnesses.map(({ callSiteId }) => callSiteId)).size;
    return `${count} call site${count === 1 ? '' : 's'}`;
  }
  const count = contributions.length;
  return `${count} contribution${count === 1 ? '' : 's'}`;
}

export function edgePresentation(edge: Edge) {
  if (edge.kind === 'control-flow') {
    const { transitionKind, caseExpression, cleanup } = edge.qualifier;
    const [pattern, name] = transitions[transitionKind];
    return { pattern, label: [caseExpression ?? name, cleanup?.token].filter(Boolean).join(' · ') };
  }

  const { family, contributions, derivation } = edge;
  const pattern = relations[family];
  const modalities = new Set(contributions.map(({ modality }) => modality));
  const qualified = contributions.some(({ qualifierIds }) => qualifierIds.length > 0);
  const aggregate = derivation === 'aggregated';
  let name = family.replaceAll('-', ' ');
  if (family === 'invocation') name = aggregate ? 'potential invocations' : 'potential invocation';
  else if (modalities.has('potential-effect')) name = 'potential ' + name;
  if (modalities.has('possible-implementation')) name += ' · possible implementation';
  if (modalities.has('configured')) name = 'configured ' + name;
  if (qualified) name += ' · qualified';
  if (aggregate) name += ' · ' + aggregateCount(edge);
  const conditional =
    qualified || [...modalities].some((modality) => modality !== 'static-relation');
  return {
    pattern: conditional && pattern === 'solid' ? ('dashed' as const) : pattern,
    label: name.charAt(0).toUpperCase() + name.slice(1),
  };
}
