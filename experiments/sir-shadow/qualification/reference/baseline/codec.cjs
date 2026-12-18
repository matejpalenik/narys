"use strict";
const { I, M, assert } = require("./env.cjs");
const { hex } = require("./store.cjs");
const policy = "static-ts-local-1";
const registry = hex(JSON.stringify(M));
const paths = new Set([
  ...M.fields.map((f) => f.path).filter((p) => /Ids?$/.test(p)),
  ...M.extensions
    .filter((f) => f.targets.length && f.datatype === null)
    .map((f) => "extensions." + f.field),
  "facets.evidenceIds",
  "supports.evidenceIds",
  "subjectId",
  "placement.parentId",
  "cleanup.boundaryId",
  "gapIds",
]);
function must(map, key) {
  const x = map.get(key);
  if (x === undefined) throw Error("unbound reference");
  return x;
}
const hint = (p) => hex(p ?? "").slice(0, 4);
const keyOf = (prefix, v) => prefix + hex(JSON.stringify(v));
function tupleRefs(r, t) {
  // Only typed identity slots may bind. Never rewrite a substring of a source literal.
  switch (r.identity.policy) {
    case "revision":
    case "source-span":
      return [];
    case "source-declaration":
      return r.kind === "backend.RouteDeclaration" ? [1] : [];
    case "logical-boundary":
      return r.kind === "Operation" ? [1] : [];
    case "source-occurrence":
      return r.kind === "WrittenCallableReference" ? [1, 2] : [0];
    case "contextual-finding":
      switch (r.kind) {
        case "backend.MountContext":
          return [1];
        case "nextjs_app_router.FrameworkRegistrationEvidence":
          return [1, 2];
        case "backend.RouteRegistration":
          return [1, 2, 3];
        case "TargetBinding":
          return t.length === 4 && t[3]?.startsWith("urn:narys:sir:record:")
            ? [1, 2, 3]
            : [0, 1];
        case "AnalysisGap":
        case "ModuleReferenceResolution":
          return [0];
        default:
          throw Error("unsupported contextual identity " + r.kind);
      }
    case "synthetic-control":
      return r.kind === "ControlFlowTransition" ? [0, 1, 2] : [0];
    default:
      throw Error("unsupported identity policy");
  }
}
// All encoded identity atoms are scalars or tagged operations. Recursive token
// structure is an explicit hash preimage, never a guess about equal strings.
function encoder(body, origin, tokens) {
  const records = new Map(body.records.map((r) => [r.id, r]));
  const entries = new Map(),
    resolving = new Set();
  const slots = (id) => ["r", local(id)];
  function token(raw) {
    const parts = must(tokens, raw);
    assert.equal(I.sha256(I.tuple(parts)), raw);
    const [a, b, c, d, e] = parts;
    return ["h", [slots(a), b, c, slots(d), e === null ? null : token(e)]];
  }
  function local(id) {
    if (entries.has(id)) return entries.get(id).key;
    if (resolving.has(id)) throw Error("cyclic identity");
    resolving.add(id);
    const r = must(records, id),
      p = r.identity.policy,
      t = JSON.parse(r.identity.key);
    assert.equal(I.tuple(t), r.identity.key);
    assert.equal(I.recordId(origin, r.identity), id);
    if (
      !t.every(
        (v) => v === null || typeof v === "string" || typeof v === "number",
      )
    )
      throw Error("unexpected tuple");
    if (p === "revision" || p === "source-span") {
      assert.equal(t[0], origin.repository);
      assert.equal(t[1], origin.revision);
      t[1] = ["v"];
    }
    for (const j of tupleRefs(r, t)) t[j] = slots(t[j]);
    if (
      p === "synthetic-control" &&
      r.kind === "ControlFlowTransition" &&
      t.length === 5
    )
      t[4] = token(t[4]);
    if (
      p === "synthetic-control" &&
      r.kind === "ControlPoint" &&
      t.length === 3
    ) {
      if (records.has(t[2])) t[2] = slots(t[2]);
      else if (tokens.has(t[2])) t[2] = token(t[2]);
      else throw Error("unsupported discriminator");
    }
    const path =
      r.kind === "SourceSpan" ? r.path : records.get(r.evidenceIds[0])?.path;
    const key = keyOf(hint(path), [p, t]);
    entries.set(id, { key, t });
    resolving.delete(id);
    return key;
  }
  function record(r) {
    const key = local(r.id),
      value = {
        ...r,
        id: null,
        identity: { ...r.identity, key: entries.get(r.id).t },
      };
    if (r.kind === "SourceRevision") {
      assert.equal(r.revisionIdentifier, origin.revision);
      value.revisionIdentifier = null;
    }
    return [key, mapBody(value, local, token)];
  }
  return { record, local };
}
function mapBody(value, ref, token, path = "") {
  if (path === "contextId" && /^app-[0-9a-f]{60}$/.test(value)) return value; // Exact opaque context key in this shadow.
  if (paths.has(path))
    return Array.isArray(value) ? value.map((x) => ref(x)) : ref(value);
  if (path === "cleanup.token") return token(value);
  if (Array.isArray(value))
    return value.map((v) => mapBody(v, ref, token, path));
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const k of Object.keys(value)) {
    if (k === "__proto__") throw Error("unsupported property");
    out[k] =
      k === "identity"
        ? value[k]
        : mapBody(value[k], ref, token, path ? path + "." + k : k);
  }
  return out;
}
function decoder(origin, lookup) {
  const memo = new Map(),
    active = new Set();
  function atom(op) {
    if (!Array.isArray(op)) return op;
    if (op[0] === "v") return origin.revision;
    if (op[0] === "r") return publicId(op[1]);
    if (op[0] === "h") return I.sha256(I.tuple(op[1].map(atom)));
    throw Error("unknown binding");
  }
  function identity(key, value) {
    if (memo.has(key)) return memo.get(key);
    if (active.has(key)) throw Error("cyclic identity");
    active.add(key);
    const { policy, key: t } = value.identity;
    assert.equal(keyOf(key.slice(0, 4), [policy, t]), key);
    const identity = { policy, key: I.tuple(t.map(atom)) };
    const pair = { identity, id: I.recordId(origin, identity) };
    memo.set(key, pair);
    active.delete(key);
    return pair;
  }
  function publicId(key) {
    return (memo.get(key) ?? identity(key, lookup(key))).id;
  }
  function record(key, value = lookup(key)) {
    const bound = identity(key, value);
    const out = mapBody(value, publicId, atom);
    out.id = bound.id;
    out.identity = bound.identity;
    if (out.kind === "SourceRevision") out.revisionIdentifier = origin.revision;
    return out;
  }
  return { record, publicId };
}
function postings(r, add) {
  if (r.ownerId) {
    add("owner", r.ownerId);
    if (r.placement?.kind === "root") add("root", r.ownerId);
    if (r.guardId) add("guard", r.guardId);
  }
  if (r.placement?.parentId) add("parent", r.placement.parentId);
  if (r.kind === "ControlFlowTransition") {
    add("source", r.sourceId);
    add("target", r.targetId);
  }
  if ((r.kind === "ControlPoint" || r.kind === "BehaviorGroup") && r.regionId)
    add("region", r.regionId);
  if (r.kind === "CallSite") add("caller", r.callerId);
}
module.exports = {
  tupleRefs,
  encoder,
  decoder,
  mapBody,
  must,
  keyOf,
  hint,
  policy,
  registry,
  postings,
};
