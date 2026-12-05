# Narys semantic extraction architecture review bundle

Start with the [investigation report](implementation-report.md). The analysis concerns the current working tree and the failed ingestion of Git revision `84f4d3e`. The current canonical implementation and the committed software analyzed in that run differ. This distinction matters when tracing the worker.

| What to inspect | File |
|---|---|
| Current execution sequence, dependency boundaries, managed input, skill, proposal permissions and evaluations | [Runtime audit](architecture/runtime.md) |
| Exact contract, ontology, source anchors, post-extraction binding and an illustrative finding | [Contract audit](contracts/analysis.md) |
| Actual Start analysis workflow, durable queue handoff and five levels of canvas exploration | [Workflow and projection audit](workflow-analysis/analysis.md) |
| Actual extracted data with selected evidence | [Narys structural slice](artifacts/narys-structural-slice.json) · [Inventory](artifacts/repository-inventory.json) · [Failed-run diagnostics](artifacts/failed-run.json) |
| Current proposal request and response boundary | [Exact grant](artifacts/describeSoftware.task-grant.json) · [Generated schema](artifacts/describeSoftware.proposal.schema.json) · [Local acceptance and rejection probes](artifacts/proposals.probes.json) |
| Projector output for the extracted parser binding | [Local replay scene](projection-analysis/local-replay-reference.scene.json) |
| Size measurements and verification | [Structural replay](measurements/structural-replay.json) · [Verification](measurements/verification.md) · [File manifest](manifest.json) |

The ZIP includes `source/` with working-tree copies at their original repository-relative paths. The original source for the locally sampled records is under `artifacts/pinned-source/`. The current skill is under `source/.agents/skills/extract-semantic-model/`. Contract, ontology, inspector, and projection packages are under `source/docs/`. Relative links to `source/` resolve after unpacking the ZIP.

The structural slice is a review excerpt, with original canonical IDs and an index for additional referenced records. It is not a standalone admissible Snapshot. The generated grant contains the exact grant fields and the selected handles are separate. The original task JSON also contained the complete handle map. Pretty-printed JSON copies are for review, and byte counts in the measurements refer to the original encoded inputs. Locally authored proposals are explicitly labeled. Reference fixtures are identified by their original paths and do not stand in for live analysis.

The bundle is source evidence for review. A full checkout with the pinned Git object and dependencies is needed to rerun production modules. No key, token, cookie, environment file, live database or full structural snapshot is included.

## Reproduce the offline measurements

From the existing repository checkout with dependencies installed, run the following. The second argument is optional and can name a different evidence output directory.

```sh
cd apps/narys
node --max-old-space-size=8192 --import tsx \
  ../../docs/research/semantic-extraction-current-state/measurements/replay.mjs ../..
```

The replay uses `artifacts/failed-run.json` for the pinned revision, original run timestamp and expected fingerprint. It reads Git blobs, runs the production preparation and packing path with an in-process OpenAI double, and compares measured bytes and submission identity. It makes no network requests and never writes a publication. The V8 heap setting controls this local measurement process and introduces no extraction restriction.

Run the packer from the repository root to regenerate the archive and check its file digests, direct report links and source line bounds.

```sh
python3 docs/research/semantic-extraction-current-state/measurements/pack-review.py
```
