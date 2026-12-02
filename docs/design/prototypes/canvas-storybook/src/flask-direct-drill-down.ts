import type { DrillDownReview } from "./PostHogWorkflowTree";
import { drillDownDiagram, sourceAt } from "./drill-down-fixture";
import { flaskPullRequest, flaskRevisions } from "./flask-reference";

const repository = "pallets/flask";
const jsonPath = "src/flask/json/__init__.py";
const providerPath = "src/flask/json/provider.py";
const appPath = "src/flask/app.py";

const beforeEntry = sourceAt(repository, flaskRevisions.before, jsonPath, "L234", "jsonify accepts positional or keyword arguments",
  "def jsonify(*args: t.Any, **kwargs: t.Any) -> \"Response\":");
const beforeFormatting = sourceAt(repository, flaskRevisions.before, jsonPath, "L286-L291", "Legacy formatting and defaults",
  "indent = None\nseparators = (\",\", \":\")\n\nif current_app.config[\"JSONIFY_PRETTYPRINT_REGULAR\"] or current_app.debug:\n    indent = 2\n    separators = (\", \", \": \")");
const beforeInput = sourceAt(repository, flaskRevisions.before, jsonPath, "L293-L298", "Reject mixed inputs and select the value",
  "if args and kwargs:\n    raise TypeError(\"jsonify() behavior undefined when passed both args and kwargs\")\nelif len(args) == 1:  # single args are passed directly to dumps()\n    data = args[0]\nelse:\n    data = args or kwargs");
const beforeResponse = sourceAt(repository, flaskRevisions.before, jsonPath, "L300-L303", "Serialize and construct the response in jsonify",
  "return current_app.response_class(\n    f\"{dumps(data, indent=indent, separators=separators)}\\n\",\n    mimetype=current_app.config[\"JSONIFY_MIMETYPE\"],\n)");
const afterEntry = sourceAt(repository, flaskRevisions.after, jsonPath, "L309", "jsonify keeps the same input shape",
  "def jsonify(*args: t.Any, **kwargs: t.Any) -> Response:");
const delegate = sourceAt(repository, flaskRevisions.after, jsonPath, "L341", "Forward the caller’s arguments to the application provider",
  "return current_app.json.response(*args, **kwargs)");
const defaultProvider = sourceAt(repository, flaskRevisions.after, appPath, "L338", "The provider class defaults to DefaultJSONProvider",
  "json_provider_class: t.Type[JSONProvider] = DefaultJSONProvider");
const binding = sourceAt(repository, flaskRevisions.after, appPath, "L474", "Bind one provider instance to the application",
  "self.json: JSONProvider = self.json_provider_class(self)");
const prepare = sourceAt(repository, flaskRevisions.after, providerPath, "L79-L88", "Validate and normalize the response value",
  "if args and kwargs:\n    raise TypeError(\"app.json.response() takes either args or kwargs, not both\")\n\nif not args and not kwargs:\n    return None\n\nif len(args) == 1:\n    return args[0]\n\nreturn args or kwargs");
const afterFormatting = sourceAt(repository, flaskRevisions.after, providerPath, "L291-L294", "The provider chooses formatting",
  "if (compact is None and self._app.debug) or compact is False:\n    dump_args.setdefault(\"indent\", 2)\nelse:\n    dump_args.setdefault(\"separators\", (\",\", \":\"))");
const afterResponse = sourceAt(repository, flaskRevisions.after, providerPath, "L308-L310", "Call the serializer and construct the response",
  "return self._app.response_class(\n    f\"{self.dumps(obj, **dump_args)}\\n\", mimetype=mimetype\n)");
const serialize = sourceAt(repository, flaskRevisions.after, providerPath, "L228-L230", "Apply serialization defaults and call Python json.dumps",
  "kwargs.setdefault(\"ensure_ascii\", ensure_ascii)\nkwargs.setdefault(\"sort_keys\", sort_keys)\nreturn json.dumps(obj, **kwargs)");

const jsonifyBefore = drillDownDiagram("Build JSON response", "Before the merge, jsonify() owns validation, formatting, and response construction.", [
  { id: "entry", kind: "entry", x: 240, y: 0, title: "Enter", detail: "Receive positional values or keyword pairs.", sources: [beforeEntry] },
  { id: "mixed", kind: "decision", x: 240, y: 93, title: "Both args and kwargs?", detail: "The function rejects calls with both positional and keyword arguments.", sources: [beforeInput] },
  { id: "invalid", kind: "throw", x: 620, y: 93, title: "Raise TypeError", detail: "The mixed arguments are invalid.", sources: [beforeInput] },
  { id: "prepare", kind: "action", x: 240, y: 194, title: "Choose value and formatting", detail: "A single positional value is used as-is. Other inputs form a tuple or dict. Debug or the legacy setting enables indentation.", sources: [beforeInput, beforeFormatting] },
  { id: "return", kind: "return", x: 240, y: 295, title: "Return JSON response", detail: "jsonify() serializes the value and calls the application’s response class with the configured MIME type.", sources: [beforeResponse] },
], [
  { from: "entry", to: "mixed" }, { from: "mixed", to: "invalid", label: "Yes", route: "side" },
  { from: "mixed", to: "prepare", label: "No" }, { from: "prepare", to: "return" },
]);

const jsonifyAfter = drillDownDiagram("Build JSON response", "jsonify() passes its arguments through to the provider configured on this Flask app.", [
  { id: "entry", kind: "entry", x: 240, y: 0, title: "Enter", detail: "The caller still uses the same positional or keyword argument interface.", sources: [afterEntry] },
  { id: "provider", kind: "call", kindLabel: "Via app.json", x: 240, y: 109, title: "Build provider response", detail: "Flask binds a provider when it creates the app. This call uses that provider, which defaults to DefaultJSONProvider.", sources: [delegate, defaultProvider, binding] },
  { id: "return", kind: "return", x: 240, y: 218, title: "Return JSON response", detail: "jsonify() returns the response the provider builds.", sources: [delegate] },
], [{ from: "entry", to: "provider" }, { from: "provider", to: "return" }]);

const providerAfter = drillDownDiagram("Build provider response", "This graph follows Flask’s default provider. An application can supply a different implementation.", [
  { id: "entry", kind: "entry", x: 240, y: 0, title: "Enter", detail: "The app selects and instantiates the provider. The graph follows DefaultJSONProvider.", sources: [defaultProvider, binding] },
  { id: "mixed", kind: "decision", x: 240, y: 93, title: "Both args and kwargs?", detail: "The provider delegates input validation to its shared preparation method.", sources: [prepare] },
  { id: "invalid", kind: "throw", x: 620, y: 93, title: "Raise TypeError", detail: "The provider rejects a mixture of positional and keyword arguments.", sources: [prepare] },
  { id: "prepare", kind: "action", x: 240, y: 196, title: "Normalize and format", detail: "The provider derives the value and chooses indentation or compact separators.", sources: [prepare, afterFormatting] },
  { id: "serialize", kind: "call", x: 240, y: 296, title: "Serialize JSON", detail: "The response method calls this provider’s dumps implementation before constructing the response.", sources: [afterResponse, serialize] },
  { id: "return", kind: "return", x: 240, y: 397, title: "Return JSON response", detail: "The provider passes the serialized body and MIME type to the app’s response class.", sources: [afterResponse] },
], [
  { from: "entry", to: "mixed" }, { from: "mixed", to: "invalid", label: "Yes", route: "side" },
  { from: "mixed", to: "prepare", label: "No" }, { from: "prepare", to: "serialize" }, { from: "serialize", to: "return" },
]);

const serializeAfter = drillDownDiagram("Serialize JSON", "Flask’s default provider uses Python’s built-in JSON serializer.", [
  { id: "options", kind: "action", x: 240, y: 0, title: "Apply serialization defaults", detail: "Use the provider’s ensure_ascii and sort_keys settings unless the caller supplies those options.", sources: [serialize] },
  { id: "return", kind: "return", x: 240, y: 109, title: "Return JSON text", detail: "Return the result of json.dumps with the value and effective options.", sources: [serialize] },
], [{ from: "options", to: "return" }]);

export const flaskDirectReview: DrillDownReview = {
  merge: { repository, branch: "main", id: 4692, url: flaskPullRequest, commits: flaskRevisions },
  tree: { id: "jsonify", title: "Build JSON response", symbol: "jsonify", children: [
    { id: "provider", title: "Build provider response", symbol: "DefaultJSONProvider.response", afterOnly: true, children: [
      { id: "serialize", title: "Serialize JSON", symbol: "DefaultJSONProvider.dumps", afterOnly: true },
    ] },
  ] },
  initiallyExpanded: ["jsonify", "provider"],
  diagram: (id, side) => {
    if (id === "jsonify") return side === "before" ? jsonifyBefore : jsonifyAfter;
    if (side === "before") return null;
    return id === "provider" ? providerAfter : id === "serialize" ? serializeAfter : null;
  },
  target: (_id, side, state) => side === "after" && (state.id === "provider" || state.id === "serialize") ? state.id : undefined,
  before: { fallback: "jsonify", detail: "Before the merge, jsonify() serialized the value and constructed the response itself." },
};
