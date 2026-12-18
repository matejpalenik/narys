"use strict";
const { app, assert, hash } = require("./baseline/env.cjs");
const {
  ArchitectureOverview,
  DirectCallers,
  ControlStructure,
  SqlAccess,
  SirProjection,
} = app("@narys/projection/engine");
const { VerifiedStructureFacts, StructureReadBudget } = app(
  "@narys/projection/structural-projection-read",
);
const pins = app("@narys/projection/scoped-policy-pins.json");
const { ScopedProjectionWire } = app("@narys/projection/scoped-wire");
const wire = new ScopedProjectionWire();
const paging = {
  workspaceId: "isolated-experiment",
  cursorSecret: "offline-comparison-only",
};
const limits = {
  statements: 400,
  rows: 24000,
  bytes: 24 * 1024 * 1024,
  items: 48000,
  timeoutMs: 10000,
};
const context = { kind: "contextless" };
const clock = () => performance.now();
function request(snapshotId, targetId, body) {
  return wire.request({
    schemaVersion: pins.version,
    scope: {
      snapshotId,
      anchor: { kind: "record", recordId: targetId },
      lens: body ? "body" : "structure",
      perspective: body ? "behaviour" : "implementation",
      context,
      route: [],
      policyVersion: pins.version,
      policyDigest: pins.policyDigest,
    },
    detail: "implementation",
    mode: body ? "control-flow" : "architecture",
    expandedNodeIds: [],
    budget: { maxPrimary: 256, maxNodes: 512, maxEdges: 1024 },
  });
}
async function project(reader, control, q) {
  const { snapshotId, kind, targetId } = q,
    query = { snapshotId, context, targetId };
  if (kind === "page")
    return ArchitectureOverview.read(
      reader,
      {
        snapshotId,
        context,
        scope: q.scope,
        limit: q.limit,
        ...(q.cursor && { cursor: q.cursor }),
      },
      control,
      paging,
    );
  if (kind === "callers") return DirectCallers.read(reader, query, control);
  if (kind === "summary") return ControlStructure.read(reader, query, control);
  if (kind === "sql") return SqlAccess.read(reader, query, control);
  if (kind === "provenance")
    return {
      kind: "ready",
      value: reader.provenance({
        subjectIds: q.subjectIds,
        associationIds: q.associationIds,
      }),
    };
  if (kind === "contexts")
    return { kind: "ready", value: reader.contexts(q.ids) };
  if (kind === "record") return { kind: "ready", value: reader.records(q.ids) };
  if (kind === "indexes") {
    const { ids } = q;
    return {
      kind: "ready",
      value: [
        reader.roles(ids),
        reader.workflowDefinitions(),
        reader.workflowEntries(ids),
        reader.outboundRequests(ids),
        reader.receiverAssessments(ids),
        reader.authHandoffs(ids),
        reader.guardOwners(ids),
        reader.callSites(ids),
        reader.sourceBindingPolicy(),
        reader.moduleReferences(ids),
        reader.componentUses(ids),
        reader.moduleResolutions(ids),
        ...[
          "claims-by-handoff",
          "claims-by-effect",
          "effects-by-target-reference",
          "target-references-by-table",
          "paths-by-continuation",
        ].map((k) => reader.sqlWriteRecords(k, ids)),
      ],
    };
  }
  if (kind !== "body" && kind !== "architecture")
    throw Error("unknown projection");
  const req = request(snapshotId, targetId, kind === "body"),
    facts = await VerifiedStructureFacts.collect(reader, req, control);
  if (facts.kind !== "ready") return facts;
  const scene = wire.scene(
    SirProjection.forScopedRequest(facts.value, req, "admitted", paging).scene(
      req,
    ),
  );
  return { kind: "ready", value: scene };
}
// Differential pass also compares the actual public reader calls and their ordered results.
// Timed requests have no tracing proxy.
async function execute(reader, control, q, trace = false) {
  const steps = [];
  const tracked = trace
    ? new Proxy(reader, {
        get(self, k) {
          const value = self[k];
          if (typeof value !== "function") return value;
          return (...args) => {
            const v = value.apply(self, args);
            steps.push([
              k,
              hash(JSON.stringify(args)),
              hash(JSON.stringify(v)),
            ]);
            return v;
          };
        },
      })
    : reader;
  const t = clock();
  const res = await project(tracked, control, q),
    ms = clock() - t;
  const payload = JSON.stringify(res);
  const { elapsedMs, ...charges } = control.metrics();
  return {
    res,
    steps,
    ms,
    charges,
    digest: hash(payload),
    bytes: Buffer.byteLength(payload),
    status: res.kind === "ready" ? (res.value?.kind ?? "ready") : res.reason,
  };
}
const budget = (q) => new StructureReadBudget({ ...limits, ...q.limits });
module.exports = { execute, budget, limits, request, wire, paging };
