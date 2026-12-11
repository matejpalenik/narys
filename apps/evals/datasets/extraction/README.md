# Register an extraction evaluation case

See the [capability coverage matrix](COVERAGE.md) for registered cases and their review status. The deterministic infrastructure tests create their own temporary inputs.

## Dataset directories

| Dataset           | Location and use                                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Development       | The registered development cases live under [`development/`](development/README.md).                                                       |
| Validation        | The registered validation cases live under [`validation/`](validation/README.md). Select the partition with `--classification validation`. |
| Regression        | Use [`regression/`](regression/README.md) for approved regression cases.                                                                   |
| Protected holdout | Use separate restricted storage under the [protected holdout policy](../../docs/DATASETS.md#protected-holdout-dataset).                    |

The registry discovers manifests recursively. Keep proposals and drafts outside this tree under `apps/evals/drafts/` until approval. Place a registered case under its dataset directory and give its manifest the supported classification.

## Registration

1. Choose one evaluated capability, its tier, and its reviewed source scope. Place the approved case under its dataset directory.
2. For a local case, place the isolated source files in its `repository/` directory. Add production `narys.toml` or `.narysignore` policies inside that directory if needed. For a GitHub case, use an authorized immutable commit and list the exact source files or directories to include.
3. Put the reviewed expectations in `ground-truth.json`, alongside `manifest.json`. Check the evidence against the pinned source independently.
4. Run `pnpm eval:validate` and `pnpm eval:list --case CASE_ID`. For holdout cases, add `--classification holdout` to listing and execution commands.
5. Configure the worker model and per-session spend limit. Check the planned execution with `pnpm eval:smoke --case CASE_ID --dry-run` before authorizing a live evaluation.

## Manifest version 1

| Field                   | Value                                                                                                                                                                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`               | `1`                                                                                                                                                                                                                                                     |
| `id`                    | Unique lowercase identifier beginning with a letter                                                                                                                                                                                                     |
| `feature`               | `"extraction"`                                                                                                                                                                                                                                          |
| `description`, `intent` | Case description and the behavior under evaluation                                                                                                                                                                                                      |
| `tier`                  | Integer from 1 through 7                                                                                                                                                                                                                                |
| `capabilities`          | One or more registered capability identifiers, including `ontology-selection` when applicable                                                                                                                                                           |
| `classification`        | `development`, `validation`, `regression`, or `holdout`                                                                                                                                                                                                 |
| `profiles`              | One or more of `smoke`, `regression`, `full`, and `benchmark`                                                                                                                                                                                           |
| `input`                 | Local source with `kind: "local"` and `path: "repository"`, or GitHub source with `kind: "github"`, `repository` as `owner/name`, a 40-character lowercase commit SHA in `revision`, and an `include` array of repository-relative files or directories |
| `groundTruth`           | `"ground-truth.json"`                                                                                                                                                                                                                                   |
| `requirements.modes`    | One or both of `discovery` and `production`                                                                                                                                                                                                             |
| `assertions`            | Assertions to run. Include `contract` in every extraction case.                                                                                                                                                                                         |
| `critical`              | Optional subset of `assertions` that must pass under the default policy                                                                                                                                                                                 |
| `policy`                | Optional case quality policy with `maxCriticalViolations`, `requireConclusive`, and `minimumMetrics`                                                                                                                                                    |

The GitHub include list sets the upper source boundary. The worker applies the pinned production policies to the scoped snapshot. Only regular source blobs and the root policy files reach preparation. Local fixtures reject symlinks, file hard links, Git metadata, credential paths, and evaluator files. Keep annotation material outside source inputs, including copies embedded in code or comments. [Fixture reader](../../src/feature/extraction/infrastructure/source-fixture.ts)

The seven tiers cover extraction contract, atomic semantics, behavior, relationships, framework semantics, workflows, and repository understanding, in that order. Tier and case classification are independent of profile. Capability IDs include `grounding`, `atomic-semantics`, `behavior`, `relationships`, `framework-semantics`, `workflows`, `repository-understanding`, and the assertion IDs below.

## Ground truth version 1

| Field          | Value                                                                                                   |
| -------------- | ------------------------------------------------------------------------------------------------------- |
| `version`      | `1`                                                                                                     |
| `completeness` | `partial` or `exhaustive`                                                                               |
| `scope.paths`  | Repository-relative files or directory prefixes. `["."]` covers the source snapshot.                    |
| `expectations` | Array of finding expectations, each with a unique `id`, a `category`, and a production `finding` object |
| `ontology`     | Optional `required` and `forbidden` arrays of current federation module names                           |

Use a production finding shape in `finding`. Use locally unique aliases in its `id` and finding references. The scorer resolves aliases using the referenced finding's semantic properties. Workflow edges use their step occurrences, participants, and direction. The wire contract defines finding kinds, reference kinds, ontology roles, classifications, and source coordinates. [Production findings contract](../../../worker/src/feature/semantic-model/contract/semantic-findings-contract.ts)

| Category     | Behavior                                                                                                                                                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `required`   | One distinct matching finding must appear.                                                                                                                                                                               |
| `forbidden`  | A matching finding is prohibited.                                                                                                                                                                                        |
| `optional`   | A matching finding receives credit when present.                                                                                                                                                                         |
| `unresolved` | A definitive match fails. Set `behavior` to `omit`, `limitation`, or `either`. For `limitation` and `either`, supply a production limitation exemplar in `limitation`. A qualifying limitation is credited when present. |

The scorer compares configured semantic properties and source coordinates. It ignores producer aliases, incidental set ordering, and free-text uncertainty notes. With `matchText: false`, prose fields do not constrain the corresponding expectation. Use this option only when the remaining structure identifies the claim. An optional `reviewedEvidence` array specifies expected top-level citations, with exact path and range and an optional exact excerpt. The evidence-support check verifies these reviewed citations against the pinned bytes before crediting support. An unreviewed citation can still pass reference validation.

Use exhaustive annotation only for a scope in which the full expected finding set has been reviewed. Extra findings in partial scopes appear as unreviewed. A duplicate does not earn additional credit. Claims outside the declared annotation scope do not affect semantic scores.

## Reviewed equivalent encodings

Add an optional `reviewed-equivalents.json` next to `ground-truth.json` to record equivalent coordinates that have been checked against the frozen fixture. Use version `1` and include the approved `fixtureDigest` and `truthDigest`. The registry rejects stale digests and fingerprints this file as a scoring input.

- `anchors` lists an approved typed anchor (`kind`, `path`, and `range`) and its `alternativeRanges`. Use ranges verified to refer to the same occurrence. Matching and duplicate detection use the approved range. The anchor kind, path, and qualifiers retain their original meaning.
- `citations` maps an expectation ID to complete alternative citation sets. For example, three consecutive citations can support the same claim as one three-line citation. Evidence support requires every citation in at least one set to appear on the finding and verify against the pinned source.

Keep the equivalence file, golden answers, and case documentation outside `repository/`. Check fixture source with its own tools. The evaluator's ESLint project covers evaluator code. [Reviewed retry encodings](development/software-label-retry-role/reviewed-equivalents.json)

## Assertion IDs

| ID                                        | Checks                                                                       |
| ----------------------------------------- | ---------------------------------------------------------------------------- |
| `contract`                                | Production findings envelope, run and federation binding, and unique aliases |
| `required-findings`, `forbidden-findings` | Required and prohibited semantic findings                                    |
| `semantic-correctness`                    | Correctness of assessed findings and duplicate detection                     |
| `unresolved-findings`                     | Explicit omission or limitation behavior                                     |
| `evidence-references`                     | Citation paths, coordinates, and excerpts in the pinned source               |
| `source-anchors`                          | Referent resolution against structural records in production mode            |
| `evidence-support`                        | Explicitly reviewed citations on matched claims                              |
| `ontology-selection`                      | Required and forbidden managed applicability selections                      |
| `admission`                               | Canonical snapshot admission before publication                              |
| `admitted-findings`                       | Binding and admission of the required matched claims                         |

An assertion with insufficient applicable evidence is unassessed. A critical mask or required-conclusive policy can make this outcome fail the gate. Use the [developer guide](../../README.md) for run commands, profiles, and replay.
