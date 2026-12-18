"use strict";
const { app, worker, I, assert, hash } = require("./baseline/env.cjs");
const { SirProjection } = app("@narys/projection/engine");
const { VerifiedStructureFacts } = app(
  "@narys/projection/structural-projection-read",
);
const { VerifiedStructureSelection, SirInspector } = app(
  "@narys/projection/inspector",
);
const { PinnedEvidence, EvidenceRevisions } = worker(
  "@narys/semantic-model/domain/source-evidence",
);
const { request, wire, paging } = require("./requests.cjs");
// Run through the supported selection and citation checks before reading any source.
async function inspect(reader, control, q, binding) {
  const req = request(q.snapshotId, q.targetId, q.kind === "body");
  const proof = await VerifiedStructureFacts.collect(reader, req, control);
  if (proof.kind !== "ready") return [];
  const projection = SirProjection.forScopedRequest(
    proof.value,
    req,
    "admitted",
    paging,
  );
  const scene = wire.scene(projection.scene(req));
  if (scene.kind !== "graph") return [];
  const records = new Map(proof.value.facts.records.map((r) => [r.id, r]));
  const target = (kind, pointer, recordId) => ({ kind, id: pointer, recordId });
  const node = scene.nodes.find(
    (x) =>
      x.identity === "primary" && records.get(x.primaryId)?.evidenceIds?.length,
  );
  const edges = scene.edges.filter(
    (x) =>
      x.kind === "control-flow" &&
      records.get(x.transitionId)?.evidenceIds?.length,
  );
  const edge = edges.find((x) => x.qualifier?.guardId) ?? edges[0];
  const picks = [];
  if (node) picks.push(target("node", node.id, node.primaryId));
  if (edge) picks.push(target("edge", edge.id, edge.transitionId));
  const results = [];
  for (const { kind, id, recordId } of picks) {
    const evidenceId = records.get(recordId).evidenceIds[0];
    const common = {
      schemaVersion: scene.schemaVersion,
      snapshotId: q.snapshotId,
      sceneId: scene.sceneId,
      selection: { kind, id },
    };
    const answers = [];
    let status;
    for (const input of [
      { ...common, section: "overview" },
      {
        ...common,
        section: "source",
        citation: { kind: "record", recordId },
        evidenceId,
      },
    ]) {
      const selection = await VerifiedStructureSelection.collect(
        reader,
        proof.value,
        scene,
        input,
        control,
      );
      if (selection.kind !== "ready")
        throw Error("selection " + selection.reason);
      const ev = new PinnedEvidence(
        EvidenceRevisions.create(binding.origin, []),
        { read: () => undefined },
        binding.retained
          ? () => binding.retained(q.snapshotId, evidenceId)
          : undefined,
      );
      const inspector = SirInspector.forStructure(selection.value, ev, (set) =>
        projection.members(set),
      );
      const response = inspector.inspect(input);
      if (input.section === "source") {
        status = response.data.status;
        assert(["verified", "unavailable"].includes(status));
        const full = new PinnedEvidence(
          EvidenceRevisions.create(binding.origin, []),
          binding.source,
        );
        const opened = SirInspector.forStructure(selection.value, full, (set) =>
          projection.members(set),
        ).inspect(input);
        assert.equal(opened.data.status, "verified");
        if (status === "verified") assert.deepEqual(opened, response);
        answers.push(hash(JSON.stringify(opened)));
      }
      answers.push(hash(JSON.stringify(response)));
      assert.throws(() =>
        inspector.inspect({ ...input, sceneId: scene.sceneId + "!" }),
      );
    }
    results.push({ kind, status, answers });
  }
  return results;
}
module.exports = { inspect };
