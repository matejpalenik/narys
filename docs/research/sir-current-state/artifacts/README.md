# Artifact provenance

| Path | Origin and trust boundary |
|---|---|
| `initial-git-status.txt` | `git status --porcelain=v1 --untracked-files=all` before report creation. The branch and SHA are in the report. |
| `ontology-catalog-digests.tsv`, `ontology-terms.tsv`, `ontology-bundle-probe.json` | SHA-256 comparison of all pinned catalog files with committed and working-tree bytes, declaration inventory of both ontology snapshots, and output of the real bundle loader against those roots. File spans in the TSV point into the preserved source trees. |
| `saved-managed-run/` | Selected historical Narys provider, verifier, index, proof, coverage and SQLite records from a saved read-only backup and content-addressed artifacts. The directory's README identifies commit/run and distinguishes copied data from replay. No DB file, unrelated rows, session/credential values or provider workspace contents are bundled. |
| `fastify/request-*.json`, `candidate-*.json`, `admitted-*.json`, `inventory.json`, `index-manifest.json` | Exact content-addressed bytes emitted in the local test `managed-extraction-protocol.test.ts`, case “follow-up clears only its checked binding.” The source adapter and managed transport are in-test recorders. `fixture-source/` preserves the exact synthetic bytes behind each digest. Some files have deliberately large comments to exercise batching. The verification, composition, migration and publication paths are real. |
| `fastify/sqlite-*.json` | Pretty-printed rows from the same test's disposable SQLite database, after seal. The publication UUID is specific to this run. The views omit authentication tables. |
| `fastify/view-*.json`, `fastify/canvas-projection.json` | The SQLite protected read adapter under a seeded local grant and session, the normal Zod read schema, then the real `publicationGraph`. Maps were converted into JSON objects for serialization. No HTTP or browser capture in this replay. |
| `full-repository/fixture-excerpt.json` | Selected original JSON objects at `docs/design/prototypes/canvas-storybook/src/narys-repository-canvas.json:1`. The two nodes and `relationships[96]` are retained with source path/index metadata. The complete minified historical graph is outside this focused excerpt. |
| `full-repository/canvas-replay.json` | Offline replay of the checked-in authored Full Repository map adapter. Real SQLite staging/seal, authorized read, response-schema and projection/layout functions. Three selected excerpts were compared byte-for-byte to pinned Narys Git source. |
| `merge-replay.json` | Executed output from `IntegrationSourceChecker.compare` against the repository's checked-in open-source Flask regression fixture. Only the selected JSON response responsibility example is copied. The upstream fixture license accompanies the bundled source. |
| `verification-summary.txt` | Test commands, observed counts and execution limits from this assessment. |

`source/` contains committed files at the study HEAD under their original relative paths. `working-tree/` contains selected files from the inspected local ontology federation, including unchanged support files where required by a local validation manifest. The same source path in each tree indicates a different evidence snapshot. `manifest.tsv` hashes the contents of both snapshots and the artifact files. The archive has no build outputs or installed dependencies.

The report uses plain technical English informed by the project's ASD-STE100 guidance. A formal controlled-language checker was not run.
