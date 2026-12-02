import type { ExpandableFlow, ExpandableState } from "./expandable-flow";
import { nextExpandableSteps, type ExpandableStep } from "./next-navigation-experiments";
import type { RevisionSide } from "./RevisionSwitch";

function collectSteps(steps: readonly ExpandableStep[], byId = new Map<string, ExpandableStep>()) {
  for (const step of steps) {
    byId.set(step.id, step);
    if (step.children) collectSteps(step.children, byId);
  }
  return byId;
}

export function nextExpandableFlow(side: RevisionSide): ExpandableFlow {
  const after = side === "after";
  const steps = collectSteps(nextExpandableSteps(side));
  function state(id: string, kind: ExpandableState["kind"], extras: Partial<ExpandableState> = {}, evidenceId = id): ExpandableState {
    const evidence = steps.get(evidenceId);
    if (!evidence) throw new Error(`Missing Next.js evidence for ${side}/${evidenceId}`);
    return { id, kind, title: evidence.title, detail: evidence.detail, sources: evidence.sources, ...extras };
  }

  const strategy: ExpandableFlow = after ? {
    states: [
      state("flags", "decision"),
      state("runtime-strategy", "action"),
      state("full-strategy", "return", { row: 0, column: 1, kindLabel: "Outside this Runtime path" }),
    ],
    transitions: [
      { from: "flags", to: "runtime-strategy", label: "Yes" },
      { from: "flags", to: "full-strategy", label: "No", route: "side" },
    ],
    exit: "runtime-strategy",
  } : { states: [state("full-strategy", "action")], transitions: [], exit: "full-strategy" };
  const request: ExpandableFlow = {
    states: [state("request-header", "action"), state("transmit", "call")],
    transitions: [{ from: "request-header", to: "transmit" }],
    exit: "transmit",
  };
  const render: ExpandableFlow = after ? {
    states: [
      state("mode", "decision"),
      state("ordinary", "call", { row: 0, column: 1 }),
      state("runtime", "subflow", { row: 1, body: {
        states: [
          state("prerender", "action"),
          state("partial-choice", "decision"),
          state("postponed", "action"),
          state("flight-return", "return", { title: "Return Runtime Flight" }),
        ],
        transitions: [
          { from: "prerender", to: "partial-choice" },
          { from: "partial-choice", to: "postponed", label: "Yes" },
          { from: "partial-choice", to: "flight-return", label: "No · omit header", route: "skip" },
          { from: "postponed", to: "flight-return" },
        ],
        exit: "flight-return",
      } }),
      state("response-ready", "return", { row: 2, title: "Return Flight response",
        detail: "Both renderer branches return a Flight response." }, "mode"),
    ],
    transitions: [
      { from: "mode", to: "runtime", label: "Yes" },
      { from: "mode", to: "ordinary", label: "No", route: "side" },
      { from: "runtime", to: "response-ready" },
      { from: "ordinary", to: "response-ready", route: "merge" },
    ],
    exit: "response-ready",
  } : { states: [state("ordinary", "return")], transitions: [], exit: "ordinary" };
  const pathPairs: ExpandableFlow = {
    states: [
      state("initialize", "action", { title: "Start at the root segment key", detail: "Initialize segmentKey to ROOT_SEGMENT_KEY and the loop index to zero." }, "path-loop"),
      state("more-pairs", "decision", { title: "More path pairs?", detail: "Continue while the index is less than the number of entries in segmentPath." }, "path-loop"),
      state("read-pair", "action"),
      state("encode-pair", "action"),
      state("advance-pair", "action"),
      state("key-ready", "return", { title: "Use the completed segment key", detail: "The loop exits when all path entries have been used to build the key." }, "path-loop"),
    ],
    transitions: [
      { from: "initialize", to: "more-pairs" },
      { from: "more-pairs", to: "read-pair", label: "Yes" },
      { from: "more-pairs", to: "key-ready", label: "No · key ready", route: "skip" },
      { from: "read-pair", to: "encode-pair" },
      { from: "encode-pair", to: "advance-pair" },
      { from: "advance-pair", to: "more-pairs", label: "Next pair", route: "loop" },
    ],
    exit: "key-ready",
  };
  const store: ExpandableFlow = {
    states: [
      state("partial-read", "action"),
      state("more-items", "decision", { title: "Another Flight item?",
        detail: "The cache writer iterates over the normalized Flight items." }, "flight-item"),
      state("flight-item", "subflow", { title: "Process a Flight item", body: {
        states: [
          state("seed-check", "decision", { title: "Has seed data?" }, "flight-item"),
          state("path-loop", "loop", { body: pathPairs }),
          state("write-seed", "database", { title: "Write seed data" }),
          state("update-head", "action"),
        ],
        transitions: [
          { from: "seed-check", to: "path-loop", label: "Yes" },
          { from: "seed-check", to: "update-head", label: "No · skip seed write", route: "skip" },
          { from: "path-loop", to: "write-seed" },
          { from: "write-seed", to: "update-head" },
        ],
        exit: "update-head",
      } }),
      state("cache-finished", "return"),
    ],
    transitions: [
      { from: "partial-read", to: "more-items" },
      { from: "more-items", to: "flight-item", label: "Yes" },
      { from: "flight-item", to: "more-items", label: "Next item", route: "loop" },
      { from: "more-items", to: "cache-finished", label: "No · all items processed", route: "skip" },
    ],
    exit: "cache-finished",
  };
  const navigation: ExpandableFlow = {
    states: [state("pending", "decision"), state("missing", "call"), state("no-missing", "return", { row: 0, column: 1 })],
    transitions: [
      { from: "pending", to: "missing", label: "Yes" },
      { from: "pending", to: "no-missing", label: "No", route: "side" },
    ],
    exit: "missing",
  };
  return {
    states: [
      state("strategy", "subflow", { kindLabel: "Browser · strategy", body: strategy }),
      state("request", "subflow", { kindLabel: "Browser · request", body: request }),
      state("render", "subflow", { kindLabel: "Server · rendering", body: render }),
      state("write", "subflow", { kindLabel: "Browser · cache", body: store }),
      state("nav", "subflow", { kindLabel: "Browser · navigation", body: navigation }),
    ],
    transitions: [
      { from: "strategy", to: "request" },
      { from: "request", to: "render", label: "HTTP · Browser → Server",
        handoff: { id: "http-request", action: "Follow HTTP request to server" } },
      { from: "render", to: "write", label: "Flight · Server → Browser",
        handoff: { id: "flight-response", action: "Follow Flight response to browser" } },
      { from: "write", to: "nav", label: "Later · on navigation" },
    ],
    exit: "nav",
  };
}
