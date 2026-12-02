# Isolated TypeScript indexing rehearsal

On December 2, 2026, SCIP resolved the selected TypeScript references in Narys and Zipline. No script from either fixture ran. This is feasibility evidence for [issue #11](https://github.com/matejpalenik/narys/issues/11), [ADR-0023](../adr/adr-0023-repository-index-and-semantic-extraction.md), and the [index environment check in the program design](../epics/managed-repository-extraction-program-design.md#least-confident-decisions).

## Inputs and observed results

| Fixture | Indexed documents | Verified reference and definition |
|---|---:|---|
| Narys at `f262cd016389982f9e8426c2d16a8650f1e5fce7` | 110 app and 53 Storybook | The import and JSX occurrence of `WorkspaceProjectBar` in the Storybook project have the same SCIP symbol as its definition in the app project. [Import](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/docs/design/prototypes/canvas-storybook/src/Workspace.tsx#L4) · [Definition](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/ui/workspace-project-bar.tsx#L12) |
| Zipline at `a2ac5f2ddcf9c6110f999a3a3e9ed29418ccc480` | 414 | The sign-in handler resolves its `@/server/session` import and `saveSession` call to the session helper. The helper's insert references the indexed `userSessions` declaration. [Call](https://github.com/diced/zipline/blob/a2ac5f2ddcf9c6110f999a3a3e9ed29418ccc480/src/server/routes/api/auth/login.ts#L87) · [Insert](https://github.com/diced/zipline/blob/a2ac5f2ddcf9c6110f999a3a3e9ed29418ccc480/src/server/session.ts#L100) · [Table declaration](https://github.com/diced/zipline/blob/a2ac5f2ddcf9c6110f999a3a3e9ed29418ccc480/src/lib/db/schema.ts#L301) |
| Narys app plus a project without `tsconfig.json` | 110 | SCIP reported `missing tsconfig.json` for the extra project, wrote an index for the app, and returned exit code 0. Check coverage per project before reporting the index as complete. |

The check decoded the SCIP protobuf and compared the full symbol identifiers, definition roles, and token ranges against the pinned source.

## Execution conditions

1. Extract the pinned revisions into temporary directories. Run `pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile` in each repository. The run used pnpm 10.32.1 and Node 26.10.0 for Narys, and pnpm 11.20.0 and Node 22.19.0 for Zipline. Run `npm ci --ignore-scripts` in the Narys Storybook package with npm 11.19.1.
2. Run `@sourcegraph/scip-typescript` 0.4.0 with Node 22.19.0 from a separate tool directory. Its resolved compiler was TypeScript 5.9.3. Pass explicit project roots to `index --cwd <fixture-root> --output <index-file> <project-roots...>`. Use `apps/narys` and `docs/design/prototypes/canvas-storybook` under the Narys fixture, and the Zipline fixture root. Keep the fixture TypeScript configurations unchanged. [Indexer documentation](https://github.com/sourcegraph/scip-typescript#quick-start)
3. Use a clean process environment, macOS network denial and Node's permission model. Permit reads of the tool and fixture and writes to the index output directory. The control checks confirmed rejection of subprocess launches, fixture writes, out-of-scope file reads and a loopback socket. Package downloads took place before the offline indexing phase.

The rehearsal checked selected bindings with the indexer's compiler, including Zipline's TypeScript 7 project. Build conformance and the application's coverage reporting remain implementation checks.
