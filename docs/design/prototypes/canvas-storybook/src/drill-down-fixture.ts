import type { FlowState, FlowTransition, PostHogFlowDiagram } from "./posthog-purge-review";
import type { SourceExcerpt } from "./presentation";

export function sourceAt(repository: string, commit: string, path: string, range: string, label: string, code: string): SourceExcerpt {
  return { path, range, label, code, href: `https://github.com/${repository}/blob/${commit}/${path}#${range}` };
}

export function drillDownDiagram(title: string, summary: string, states: readonly FlowState[],
  transitions: readonly FlowTransition[]): PostHogFlowDiagram {
  const left = Math.min(...states.map(state => state.x)) - 18;
  const farthestNode = Math.max(...states.map(state => state.x + 320));
  const right = transitions.some(edge => edge.route === "skip") ? Math.max(720, farthestNode) : farthestNode;
  const height = Math.max(...states.map(state => state.y)) + 90;
  return { title, summary, states, transitions, bounds: { x: left, y: -12, width: right - left, height } };
}
