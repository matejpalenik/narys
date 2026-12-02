import type { ExpandableFlow, ExpandableState } from "./expandable-flow";
import { nextExpandableFlow } from "./next-expandable-flow";
import type { RevisionSide } from "./RevisionSwitch";

function nextRuntimeGroups(side: RevisionSide) {
  const journey = nextExpandableFlow(side);
  const browser = journey.states.flatMap((state, row) => state.id === "render" ? [] : [{ ...state, row }]);
  const server = journey.states.find(state => state.id === "render");
  const request = browser.find(state => state.id === "request");
  const cache = browser.find(state => state.id === "write");
  if (!server || !request || !cache) throw new Error("The prefetch fixture needs its request, renderer, and cache stages.");
  const browserIds = new Set(browser.map(state => state.id));
  const groups: readonly ExpandableState[] = [
    {
      id: "browser", title: "Browser", kind: "subflow", kindLabel: "Client runtime",
      detail: "Chooses a prefetch strategy, sends the request, and stores the returned Flight payload for navigation.",
      sources: [...request.sources, ...cache.sources],
      region: { kind: "runtime", label: "Browser group" },
      body: {
        states: browser,
        transitions: journey.transitions.filter(edge => browserIds.has(edge.from) && browserIds.has(edge.to)),
        exit: "nav",
      },
    },
    {
      id: "server", title: "Server", kind: "subflow", kindLabel: "Server runtime",
      detail: "Reads the prefetch request and renders the Flight response.",
      sources: server.sources,
      region: { kind: "runtime", label: "Server group" },
      body: { states: [{ ...server, row: 2 }], transitions: [], exit: "render" },
    },
  ];
  return { groups, journey };
}

export function nextRuntimeLanes(side: RevisionSide): ExpandableFlow {
  const { groups, journey } = nextRuntimeGroups(side);
  return {
    states: groups,
    transitions: journey.transitions.map(edge => {
      if (edge.handoff?.id === "http-request") return { ...edge, label: "HTTP request" };
      if (edge.handoff?.id === "flight-response") return { ...edge, label: "Flight response" };
      return edge;
    }),
    exit: journey.exit,
  };
}

export function nextSystemMap(side: RevisionSide): ExpandableFlow {
  const { groups } = nextRuntimeGroups(side);
  return {
    states: groups,
    transitions: [
      { from: "browser", to: "server", label: "HTTP request" },
      { from: "server", to: "browser", label: "Flight response" },
    ],
    exit: "browser",
  };
}

function exampleStep(id: string, title: string, kind: ExpandableState["kind"], detail: string, code: string): ExpandableState {
  return { id, title, kind, detail, sources: [{ path: "Upload service example", code }] };
}

export function uploadSystemMap(): ExpandableFlow {
  const submit = exampleStep("submit", "Send the selected file", "call", "Send an upload request to the backend.",
    'await fetch("/uploads", { method: "POST", body: form })');
  const validate = exampleStep("validate", "Validate the request", "action", "Check the uploaded file before persisting it.",
    "const file = validateUpload(request)");
  const put = exampleStep("put", "Store the file", "call", "Write the file to the object store and receive its key.",
    "const key = await objects.put(file)");
  const save = exampleStep("save", "Save upload metadata", "database", "Associate the file key with the owner.",
    "const upload = await uploads.create({ key, ownerId })");
  const complete = exampleStep("complete", "Return the upload ID", "return", "Give the browser the saved upload ID.",
    "return { id: upload.id }");
  const insert = exampleStep("insert", "Insert the upload row", "database", "Persist the object key and owner in the database.",
    "insert into uploads (object_key, owner_id) values ($1, $2);");
  const store = exampleStep("store", "Write the object", "action", "Store the object under the generated key.",
    "await bucket.putObject({ key, body: file })");
  return {
    states: [
      { ...submit, id: "frontend", title: "Frontend", kind: "subflow", kindLabel: "Browser",
        region: { kind: "runtime", label: "Frontend" },
        body: { states: [submit], transitions: [], exit: submit.id } },
      { ...validate, id: "backend", title: "Backend", kind: "subflow", kindLabel: "Application server",
        detail: "Handles the upload request and coordinates storage.",
        region: { kind: "runtime", label: "Backend" },
        body: {
          states: [validate, put, save, complete],
          transitions: [{ from: validate.id, to: put.id }, { from: put.id, to: save.id }, { from: save.id, to: complete.id }],
          exit: complete.id,
        } },
      { ...insert, id: "database", title: "Database", kindLabel: "Metadata", column: 2,
        region: { kind: "runtime", label: "Database" },
        body: { states: [insert], transitions: [], exit: insert.id } },
      { ...store, id: "bucket", title: "S3 bucket", kind: "subflow", kindLabel: "Object storage", column: 2,
        region: { kind: "runtime", label: "S3 bucket" },
        body: { states: [store], transitions: [], exit: store.id } },
    ],
    transitions: [
      { from: "frontend", to: "backend", label: "POST /uploads" },
      { from: "backend", to: "database", label: "Save metadata" },
      { from: "backend", to: "bucket", label: "Put object" },
    ],
    exit: "backend",
  };
}
