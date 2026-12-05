import { GitTreePath } from "../../../../../apps/narys/src/feature/architecture/domain/git-tree-path";
import type { Observation, StartingMap } from "../../../../../apps/narys/src/feature/architecture/domain/observations";
import type {
  ObservationView, RepositoryAnalysisView, RepositoryFilesPage, SourceEvidenceView,
  WorkspaceMapView, WorkspaceReadResult,
} from "../../../../../apps/narys/src/feature/architecture/view-contract";
import snapshot from "./narys-repository-canvas.json" with { type: "json" };

const { repository, revision: commit } = snapshot;
const workspaceId = "flask-pilot";
const sourceUrl = "https://github.com/" + repository;
const publicationId = "full-repository-story";
const root = "root";
const parent = new Map(snapshot.relationships.filter(edge => edge.type === "contains").map(edge => [edge.to, edge.from]));
const containers = new Set(parent.values());
type Element = NonNullable<WorkspaceMapView["elements"]>[number];
type Relationship = NonNullable<WorkspaceMapView["relationships"]>[number];
type DisplayKind = NonNullable<Element["presentation"]>["kind"];
type Source = typeof snapshot.nodes[number]["sources"][number];

const kinds = new Map<string, DisplayKind>([
  ["browser", "client-app"], ["server", "http-server"], ["worker", "worker"],
  ["sqlite", "database"], ["github", "external-system"], ["models", "external-system"],
  ["contract", "shared-module"], ["engineering", "client-app"],
  ["setup", "http-operation"], ["view", "http-operation"],
]);
const nodeKinds = new Map<string, DisplayKind>([
  ["decision", "authorization-gate"], ["schema", "table-group"],
  ["table", "table"], ["migration", "migration"], ["transaction", "transaction"],
  ["step", "workflow-step"], ["workflow", "workflow"], ["outcome", "http-response"],
  ["contract", "shared-module"], ["component", "workflow"],
]);

const scope = (id: string) => parent.get(id) ?? root;
const elements: Element[] = snapshot.nodes.map(node => ({
  id: node.id, name: node.title, scopeId: scope(node.id), evidenceClaimId: node.id,
  presentation: { kind: kinds.get(node.id) ?? nodeKinds.get(node.type) ?? "work-item",
    technology: node.kindLabel ?? node.type },
  ...(containers.has(node.id) && { expandableScopeId: node.id }),
}));

function ancestry(id: string): string[] {
  const owner = parent.get(id);
  return owner ? [...ancestry(owner), owner] : [root];
}

const relationshipLabels: Record<string, string> = { leases: "Leases from", next: "Next" };
const observations = new Map<string, Observation & ObservationView>();

function sourceEvidence(source: Source, scopeId: string, claimId: string): SourceEvidenceView {
  const match = /^L(\d+)(?:-L(\d+))?$/.exec(source.range);
  if (!match) throw new Error("Missing range in pinned source fixture: " + source.range);
  const startLine = Number(match[1]);
  const endLine = Number(match[2] ?? match[1]);
  return {
    workspaceId, scopeId, claimId, revision: commit,
    path: source.path, startLine, endLine, excerpt: source.code,
    url: `${source.href.split("#")[0]}#L${startLine}-L${endLine}`,
    ...(source.label && { role: source.label }),
  };
}

function observe(id: string, scopeId: string, title: string, description: string, sources: readonly Source[], edge = false) {
  const [first, ...others] = sources;
  if (!first) throw new Error("Missing source for fixture claim " + id);
  const [target, ...additional] = others;
  observations.set(id, {
    id, scopeId, title, description, status: "supported",
    evidence: sourceEvidence(first, scopeId, id),
    ...(edge && target && { targetEvidence: sourceEvidence(target, scopeId, id) }),
    additionalEvidence: (edge ? additional : others).map(source => sourceEvidence(source, scopeId, id)),
  });
}

for (const node of snapshot.nodes) {
  observe(node.id, containers.has(node.id) ? node.id : scope(node.id), node.title, node.detail, node.sources);
}

const relationships: Relationship[] = snapshot.relationships.flatMap((edge, index) => {
  if (edge.type === "contains") return [];
  const left = ancestry(edge.from);
  const right = ancestry(edge.to);
  const shared = left.filter((id, depth) => right[depth] === id).length;
  const owner = left[shared - 1] ?? root;
  const id = "relation-" + index;
  const label = edge.condition ?? relationshipLabels[edge.type] ?? edge.type.charAt(0).toUpperCase() + edge.type.slice(1);
  const path = (ancestors: string[], endpoint: string) =>
    [...ancestors.slice(1), endpoint].map(elementId => ({ elementId, scopeId: scope(elementId) }));
  observe(id, owner, label, label, edge.sources, edge.type !== "next");
  return [{
    id, scopeId: owner, kind: label, evidenceClaimId: id,
    sourceElementId: edge.from, targetElementId: edge.to,
    endpointPaths: {
      sourcePath: path(left, edge.from), targetPath: path(right, edge.to),
      targetName: elements.find(element => element.id === edge.to)?.name,
    },
    ...(edge.type === "next" && { presentation: {
      kind: "flow-step" as const, condition: edge.condition,
      ...(edge.route === "side" && { route: edge.route }),
    } }),
    ...(left[shared] && { sourceGroupElementId: left[shared] }),
    ...(right[shared] && { targetGroupElementId: right[shared] }),
  }];
});

const flowOwners = new Set(snapshot.relationships.filter(edge => edge.type === "next").map(edge => scope(edge.from)));
for (const owner of flowOwners) {
  const first = snapshot.relationships.find(edge => edge.type === "contains" && edge.from === owner);
  if (!first) continue;
  const id = "entry-" + owner;
  observe(id, owner, "Enter workflow", "Enter workflow", first.sources);
  relationships.push({
    id, scopeId: owner, kind: "Enter workflow", evidenceClaimId: id,
    sourceElementId: owner, targetElementId: first.to,
    presentation: { kind: "flow-entry" },
  });
}

const files = new Map<string, RepositoryFilesPage["entries"][number]>();
function addFile(path: string, mode: "040000" | "100644") {
  if (files.has(path)) return;
  const key = String(files.size + 1).padStart(12, "0");
  files.set(path, {
    id: "00000000-0000-4000-8000-" + key, path: GitTreePath.display(path),
    sourcePath: GitTreePath.forSourceUrl(path), mode,
  });
  const dir = directoryOf(path);
  if (dir) addFile(dir, "040000");
}
function directoryOf(path: string) {
  const index = path.lastIndexOf("/");
  return index < 0 ? "" : path.slice(0, index);
}
for (const path of snapshot.paths) addFile(path, "100644");

function readFiles(parentId: string | null, search: string | null, cursor: string | null): RepositoryFilesPage {
  const dir = parentId === null ? "" : [...files].find(([, file]) => file.id === parentId)?.[0];
  const matches = [...files].filter(([path, file]) => search
    ? file.mode !== "040000" && path.toLowerCase().includes(search.toLowerCase())
    : directoryOf(path) === dir).map(([, file]) => file);
  const offset = cursor ? matches.findIndex(file => file.id === cursor) + 1 : 0;
  const entries = matches.slice(offset, offset + 100);
  return { entries, nextCursor: matches[offset + 100] ? entries.at(-1)?.id ?? null : null };
}

const analysis: RepositoryAnalysisView = {
  branch: "main", commit, sourceUrl, filesReady: true, status: "checked", coverage: [],
  firstMap: { status: "available", publicationId, scopes: [] },
};
const map: WorkspaceMapView = { status: "published", commit, projectionRoot: root };

/** Supplies the same pinned fixture at the view boundary of Storybook and the Next.js browser test. */
export const fullRepositoryFixture = {
  repository, analysis, map, root, publicationId, workspaceId,
  trackedEntries: [...files].map(([path, file]) => ({ path: GitTreePath.fromText(path), mode: file.mode })),
  startingMap: {
    workspaceId, repositoryId: repository, commit, path: "apps/narys", projectionRoot: root,
    scopes: [{ id: root, label: "Repository", parentId: null }, ...snapshot.nodes.filter(({ id }) => containers.has(id)).map(({ id, title }) => ({ id, label: title, parentId: scope(id) }))],
    elements: elements.map(element => ({ ...element, responsibility: element.name })),
    relationships,
    observations: [...observations.values()],
  } satisfies StartingMap,
  read(params: URLSearchParams): WorkspaceReadResult {
    const kind = params.get("kind");
    if (kind === "summary") return { map, repositoryAnalysis: analysis };
    if (params.get("commit") !== commit) throw new Error("The fixture only serves the pinned revision.");
    if (kind === "files") return { map, repositoryAnalysis: analysis,
      files: readFiles(params.get("parent"), params.get("search"), params.get("cursor")) };
    if (params.get("publicationId") !== publicationId) throw new Error("Wrong fixture publication.");
    if (kind === "components") return { map: { ...map,
      elements: elements.filter(element => element.scopeId === params.get("scopeId")),
      relationships: relationships.filter(edge => edge.scopeId === params.get("scopeId")),
    } };
    if (kind === "component-search") {
      const term = params.get("search")?.toLowerCase() ?? "";
      return { map, componentSearch: { commit, publicationId,
        items: elements.filter(element => element.name.toLowerCase().includes(term)).map(element => ({
          elementId: element.id, label: element.name, path: ancestry(element.id).map(scopeId => ({ scopeId })),
        })),
      } };
    }
    const observation = observations.get(params.get("claimId") ?? "");
    if (kind === "observation" && observation && "scopeId" in observation && observation.scopeId === params.get("scopeId"))
      return { map, observation };
    return { map: { status: "unavailable", commit } };
  },
};
