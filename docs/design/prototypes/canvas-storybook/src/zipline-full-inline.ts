import type { ExpandableFlow, ExpandableState } from "./expandable-flow";
import type { InlineSourceNavigation, SourceSearchItem } from "./source-navigation";
import type { Explanation, FlowTransition } from "./posthog-purge-review";
import type { SourceExcerpt } from "./presentation";
import { ziplineAlgorithms } from "./zipline-algorithms";
import { ziplineRepositoryIndex, ziplineRepositoryMap } from "./zipline-repository-map";
import { ziplineSnapshot } from "./zipline-runtime-fixture";

type SourceKind = "routine" | "container" | "decision" | "try" | "branch" | "loop" | "return" | "throw" | "jump" | "step" | "declaration";
type SourceLink = { readonly target: string; readonly label: string };

interface SourceNode {
  readonly key: string;
  readonly kind: SourceKind;
  readonly title: string;
  readonly start: number;
  readonly end: number;
  readonly children?: readonly SourceNode[];
  readonly links?: readonly SourceLink[];
  readonly loopStyle?: "pre-test" | "post-test";
  readonly hasLoopGuard?: boolean;
}

export interface ZiplineSourceSnapshot {
  readonly revision: string;
  readonly files: Readonly<Record<string, { readonly text: string; readonly symbols?: readonly SourceNode[] }>>;
  readonly executableCount: number;
  readonly routineCount: number;
}

export async function loadZiplineSnapshot(signal?: AbortSignal): Promise<ZiplineSourceSnapshot> {
  const response = await fetch(new URL("./zipline-full-source.json.gz", import.meta.url), { signal });
  if (!response.ok) throw new Error("Could not load the pinned Zipline source index.");
  const bytes = await response.arrayBuffer();
  const header = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 2));
  const blob = new Blob([bytes]);
  const decoded = new Response(header[0] === 0x1f && header[1] === 0x8b
    ? blob.stream().pipeThrough(new DecompressionStream("gzip")) : blob);
  const data = await decoded.json() as ZiplineSourceSnapshot;
  if (data.revision !== ziplineSnapshot.revision) throw new Error("The source index belongs to another revision.");
  return data;
}

const root = ziplineRepositoryIndex.sourceRoot;
const maxExcerpt = 18;
const maxSiblings = 24;

const kinds = {
  routine: ["subflow", "Routine"],
  container: ["subflow", "Declaration"],
  decision: ["decision", "Condition"],
  try: ["subflow", "Exception handling"],
  branch: ["subflow", "Branch"],
  loop: ["loop", "Loop"],
  return: ["return", "Return"],
  throw: ["throw", "Exception"],
  jump: ["continue", "Control transfer"],
  step: ["action", "Statement"],
  declaration: ["action", "Declaration"],
} as const;

function fileUrl(path: string) {
  return root + path.split("/").map(encodeURIComponent).join("/");
}

function pin(path: string, lines: readonly string[], start: number, end: number): SourceExcerpt {
  const last = Math.min(end, start + maxExcerpt - 1);
  const range = start === last ? `L${start}` : `L${start}-L${last}`;
  return { path, range, code: lines.slice(start - 1, last).join("\n"), href: `${fileUrl(path)}#${range}` };
}

function contained(id: string, states: readonly ExpandableState[], transitions: readonly FlowTransition[] = []): ExpandableFlow {
  return { states, transitions, exit: id, entryEdge: false };
}

function sequence(states: readonly ExpandableState[]): readonly FlowTransition[] {
  return states.slice(0, -1).flatMap((state, index) =>
    state.kind === "return" || state.kind === "throw" || state.kind === "continue" ? [] : [{ from: state.id, to: states[index + 1].id }]);
}

function lineBlocks(path: string, lines: readonly string[], from: number, to: number, parent: string): ExpandableState[] {
  const groups: ExpandableState[] = [];
  const size = to - from + 1 > maxSiblings * maxExcerpt ? maxSiblings * maxExcerpt : maxExcerpt;
  for (let start = from; start <= to; start += size) {
    const end = Math.min(start + size - 1, to);
    const id = `${parent}:lines-${start}`;
    groups.push({
      id, title: start === end ? `Line ${start}` : `Lines ${start}–${end}`, kind: "action", kindLabel: "Source",
      detail: path, get sources(): Explanation["sources"] { return [pin(path, lines, start, end)]; },
      body: size > maxExcerpt ? contained(id, lineBlocks(path, lines, start, end, id)) : undefined,
    });
  }
  return groups;
}

const anchorTitles: Readonly<Record<string, string>> = {
  "src/server/routes/api/user/files/[id]/index.ts:214": "Delete a file (HTTP handler)",
};

type SourceScope = (typeof ziplineRepositoryIndex)["areas"][string];

export function createZiplineFullInline(snapshot: ZiplineSourceSnapshot) {
  const scopes: Record<string, SourceScope> = { ...ziplineRepositoryIndex.areas };
  const fileIds = new Map<string, string>();
  const links = new Map<string, readonly SourceLink[]>();
  const search: SourceSearchItem[] = [];
  const files = new Map<string, ExpandableState>();

  function buildSymbol(node: SourceNode, path: string, lines: readonly string[], onlyPath: readonly string[]): ExpandableState {
    const [kind, caption] = kinds[node.kind];
    const { key: id, start, end } = node;
    const title = anchorTitles[`${path}:${start}`] ?? node.title;
    scopes[id] = { title, paths: onlyPath };
    if (node.kind === "routine" || node.kind === "container") search.push({ id, title, detail: `${path}:${start}` });
    if (node.links) links.set(id, node.links);

    let children = node.children?.map(child => buildSymbol(child, path, lines, onlyPath)) ?? [];
    let transitions: readonly FlowTransition[] = [];
    const checkpoint = (suffix: string, label: string, checkpointKind: ExpandableState["kind"], row: number, column = 0): ExpandableState => ({
      id: `${id}:${suffix}`, title: label, kind: checkpointKind, row, column, detail: path,
      get sources(): Explanation["sources"] { return [pin(path, lines, start, start)]; },
    });
    if (node.kind === "decision" && children.some(child => child.title === "When true")) {
      const test = checkpoint("test", "Evaluate condition", "decision", 0);
      const branches: ExpandableState[] = children.filter(child => child.title === "When true" || child.title === "When false")
        .map((child, column) => ({ ...child, row: 1, column }));
      const helpers = children.filter(child => child.title === "Condition helpers");
      if (branches.length === 1) branches.push(checkpoint("fallthrough", "Skip this block", "continue", 1, 1));
      children = [test, ...branches, ...helpers.map((helper, index) => ({ ...helper, row: 2 + index }))];
      transitions = branches.map((child, index) => ({
        from: test.id, to: child.id, label: index === 0 ? "True" : "False", route: index === 0 ? undefined : "side",
      }));
    } else if (node.kind === "loop" && children.length > 0) {
      const postTest = node.loopStyle === "post-test";
      const body = { ...children[0], row: postTest ? 0 : 1 };
      const guard = checkpoint("loop-check", node.hasLoopGuard ? "Another iteration?" : "Next iteration", "decision", postTest ? 1 : 0);
      const exit = checkpoint("loop-exit", "Finish the loop", "continue", postTest ? 1 : 0, 1);
      const header = children.slice(1).map((helper, index) => ({ ...helper, row: 2 + index }));
      children = [guard, body, ...(node.hasLoopGuard ? [exit] : []), ...header];
      transitions = [
        { from: guard.id, to: body.id, label: node.hasLoopGuard ? "Yes" : undefined, route: postTest ? "loop" : undefined },
        { from: body.id, to: guard.id, label: "On iteration end", route: postTest ? undefined : "loop" },
        ...(node.hasLoopGuard ? [{ from: guard.id, to: exit.id, label: "No", route: "side" as const }] : []),
      ];
    } else if (node.kind === "routine" || node.kind === "branch") {
      transitions = sequence(children.filter(child => child.title !== "Parameter defaults"));
    }
    if (!children.length && end - start + 1 > maxExcerpt) children = lineBlocks(path, lines, start, end, id);

    return {
      id, title, kind, kindLabel: `${caption} · L${start}`, detail: path,
      get sources(): Explanation["sources"] { return [pin(path, lines, start, end)]; },
      body: children.length ? contained(id, children, transitions) : undefined,
      region: children.length ? { kind: node.kind === "loop" ? "loop" : "subflow", label: caption } : undefined,
    };
  }

  function fileState(path: string): ExpandableState {
    const id = `file:${path}`;
    const title = path.slice(path.lastIndexOf("/") + 1);
    const data = snapshot.files[path];
    const lines = data?.text.split(/\r?\n/) ?? [];
    const onlyPath = [path];
    scopes[id] = { title, paths: onlyPath };
    fileIds.set(path, id);
    search.push({ id, title, detail: path });
    let children = data?.symbols?.length
      ? data.symbols.map(node => buildSymbol(node, path, lines, onlyPath))
      : lineBlocks(path, lines, 1, lines.length, id);
    const imports = children.filter(node => node.title.startsWith("Import "));
    if (imports.length > 1) {
      const importId = `${id}:imports`;
      children = [...children.filter(node => !node.title.startsWith("Import ")), {
        id: importId, title: "Imports", kind: "subflow", kindLabel: `${imports.length} declarations`,
        detail: path, get sources() { return imports[0].sources; }, body: contained(importId, imports),
      }];
    }
    return {
      id, title, kind: "subflow", kindLabel: data?.symbols ? "Implementation file" : data ? "Repository text" : "Repository asset",
      detail: path,
      get sources(): Explanation["sources"] {
        return data ? [pin(path, lines, 1, lines.length)] : [{ path, href: fileUrl(path), code: "Open the pinned asset in the repository." }];
      },
      body: children.length ? contained(id, children) : undefined,
      region: children.length ? { kind: "subflow", label: path } : undefined,
    };
  }

  for (const path of ziplineRepositoryIndex.paths) files.set(path, fileState(path));

  function fileGroups(paths: readonly string[], owner: string, prefix = ""): ExpandableState[] {
    const groups = new Map<string, string[]>();
    const standalone: ExpandableState[] = [];
    for (const path of paths) {
      const name = path.slice(prefix.length);
      const slash = name.indexOf("/");
      if (slash === -1) {
        standalone.push(files.get(path)!);
        continue;
      }
      const directory = prefix + name.slice(0, slash + 1);
      const group = groups.get(directory);
      if (group) group.push(path);
      else groups.set(directory, [path]);
    }
    if (groups.size === 1 && standalone.length === 0) {
      const [directory, group] = [...groups][0];
      if (group.every(path => path.slice(directory.length).includes("/"))) return fileGroups(group, owner, directory);
    }
    return [...standalone, ...[...groups].map(([directory, group]): ExpandableState => {
      const id = `directory:${owner}:${directory}`;
      const representative = files.get(group[0])!;
      scopes[id] = { title: directory, paths: group };
      return {
        id, title: directory, kind: "subflow", kindLabel: `${group.length} files`, detail: directory,
        get sources() { return representative.sources; },
        body: contained(id, fileGroups(group, owner, directory)), region: { kind: "subflow", label: "Directory" },
      };
    })];
  }

  function curated(areaId: string): ExpandableState[] {
    return ziplineAlgorithms.filter(algorithm => algorithm.owner === areaId).map(algorithm => {
      search.push({ id: algorithm.id, title: algorithm.title, detail: algorithm.entrypoint });
      for (const step of algorithm.flow.states) {
        const refs = step.sources.map(source => {
          const file = files.get(source.path);
          const start = Number(source.range?.match(/^L(\d+)/)?.[1] ?? 1);
          let best: SourceNode | undefined;
          function find(nodes: readonly SourceNode[]) {
            for (const node of nodes) {
              if (node.start <= start && node.end >= start) {
                best = node;
                if (node.children) find(node.children);
              }
            }
          }
          find(snapshot.files[source.path]?.symbols ?? []);
          return { target: best?.key ?? file?.id ?? "", label: `${file?.title ?? source.path} · L${start}` };
        }).filter(link => link.target);
        links.set(step.id, refs);
        scopes[step.id] = { title: step.title, paths: [...new Set(step.sources.map(source => source.path))] };
      }
      return {
        id: algorithm.id, title: algorithm.title, kind: "subflow", kindLabel: algorithm.entrypoint,
        detail: algorithm.scope, sources: algorithm.flow.states[0].sources, body: algorithm.flow,
        region: { kind: "subflow", label: "Workflow" },
      };
    });
  }

  function extendArea(area: ExpandableState): ExpandableState {
    const children = area.body?.states ?? [];
    const childPaths = new Set(children.flatMap(child => scopes[child.id].paths));
    const direct = scopes[area.id].paths.filter(path => !childPaths.has(path));
    const contents = [...curated(area.id), ...children.map(extendArea), ...fileGroups(direct, area.id)];
    search.push({ id: area.id, title: area.title, detail: area.kindLabel ?? "Component" });
    return {
      ...area,
      region: area.region ?? { kind: "runtime", label: area.title },
      body: contained(area.id, contents, area.body?.transitions),
    };
  }

  const repository = ziplineRepositoryMap();
  const flow = { ...repository, states: repository.states.map(extendArea) };
  const parents = new Map<string, string | undefined>();
  const states = new Map<string, ExpandableState>();
  function index(statesInScope: readonly ExpandableState[], parent?: string) {
    for (const state of statesInScope) {
      if (states.has(state.id)) throw new Error("Duplicate canvas node " + state.id);
      states.set(state.id, state);
      parents.set(state.id, parent);
      if (!scopes[state.id] && parent && scopes[parent]) scopes[state.id] = { title: state.title, paths: scopes[parent].paths };
      if (state.body) index(state.body.states, state.id);
    }
  }
  index(flow.states);
  const navigation: InlineSourceNavigation = {
    links,
    search,
    fileIds,
    pathTo(id) {
      const path: ExpandableState[] = [];
      for (let current: string | undefined = id; current !== undefined; current = parents.get(current)) {
        const item = states.get(current);
        if (item) path.push(item);
      }
      return path.reverse();
    },
  };

  return { flow, navigation, repositoryIndex: { ...ziplineRepositoryIndex, areas: scopes } };
}
