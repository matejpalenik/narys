# TaskBoard responsibility drill-down

The standalone Storybook experiment was retired. The TaskBoard source, pinned SIR and projection checks remain as independent canonical validation inputs. The walkthrough below records the earlier experiment.

## Explore the canvas

- Expand **Backend** to see GET, POST, and PATCH. Expand **Database** alongside it. The four responsibility cards describe one Next.js application and its SQLite dependency.
- Open **Apply task operations · PATCH**, its handler, and **PATCH request body**. Open **Request task operations** and **Await application service**. The invocation reveals its referenced **execute** callable. Open **Task-operation service body** and **Process requested operations**.
- Open **Per-operation body**, **Missing task or invalid operation?**, and **Skip invalid operation**. Inspect **Increment skipped count** and the **Continue** arrow. The switch exposes **COMPLETE case** and **REOPEN case**. **Changes to persist?** opens the two short-circuit conditions and the awaited save branch.
- In the PATCH body, open **Resolve request identity** and inspect **Resolve session**. Its declared binding can reveal the authentication callable on the same canvas. Expand **Authentication** or inspect its dependency on **Database**.
- Collapse the referenced callable, the HTTP operation, and each responsibility. The overview keeps the same canonical identities and relationship witnesses.

## Canonical fixture and projection

[TaskBoard source](taskboard/src/) supplies Next.js page and route handlers, application services, a task entity, session and membership checks, and executable SQLite queries. [Generated SIR snapshot](src/taskboard/taskboard.sir.json) uses SIR `0.1.0-draft.3`. The [generator](scripts/generate-taskboard.mts) combines deterministic TypeScript records with explicitly authored fixture assertions. Each source span is checked against the captured UTF-8 bytes. The ontology checks cover Software, Backend, Frontend, the Frontend–Backend bridge, Authentication, and SQL Database. The model describes static software and records incomplete behaviour coverage where appropriate.

[Recursive projection](src/taskboard/recursive-projection.ts) reads the immutable snapshot using Projection `0.1.0-draft.1`. UI actions supply expanded placement IDs. The projector derives members and semantic endpoints before layout. Structural composition, operation exposure, callable implementation, executable containment, and call-target bindings use their own canonical records or associations. Visual placement of a referenced callable does not change its canonical owner. Hidden flow is accounted for in the transition inventory. Visible flow retains exact transition IDs, guard and completion qualifiers, and semantic ports. The same projector reads the bank-account capability fixture in the test suite.

The story reuses Narys `ProjectionCanvas`, its session, card and region components, React Flow layout and adapter, SVG registry, toolbar, and inspector shell. The fixture adapts the existing source occurrence component to primary-origin evidence, checks the captured file digest, and uses the inspector contract’s source result statuses. Only the Storybook experiment and its fixtures are changed.

## Contract sufficiency

| Question | Result |
| --- | --- |
| Can SIR represent TaskBoard’s architecture? | Yes. A System and common Next.js application contain logical responsibilities, and registered dependencies link the responsibilities. |
| Can SIR group software by responsibility? | Yes. The architecture comes from canonical composition and exposure. File paths identify source evidence. |
| Can SIR support recursive decomposition? | Yes. The controller, service, loop, branches, and executable occurrences use the same recursive placement mechanism. |
| Can SIR cross callable boundaries? | Yes. The fixture follows established declared bindings and keeps reference navigation separate from containment. |
| Can the Projection contract express a single-canvas view? | Yes for the tested contextless fixture. Nested primary placements, witnessed edges, and exact ports fit the existing wire contract. |
| What needs to change? | The production projector still needs responsibility-level structure and recursive inline projection if this approach is adopted. The experiment required no SIR or wire-schema changes. |

## Findings and limits

| Category | Affected interaction and remaining work |
| --- | --- |
| SIR fixture gap | The task service follows the declared repository signature. Its SQL statements and potential effects are recorded separately. A verified link from the selected save path to the concrete SQLite write would need the existing backend SQL handoff and qualified write-claim facts. The story keeps the save conditional in the CFG and does not draw an unconditional table write. |
| SIR fixture gap | PATCH and the application service have authored explicit transfers. Other bodies expose the lexical occurrences the deterministic analyser established. Implicit exceptions and rejected promises remain unestablished. No login, new credential issuance, OAuth, or observed execution is claimed. |
| Projection implementation gap | The Storybook projector covers contextless fixture scopes. Context-sensitive implementation selection, route-scoped production authorization, and production inspector responses for mixed architecture and behaviour scenes need integration work. |
| Layout gap | Fitting the complete map after several deep expansions makes labels small and exposes long crossing lines. Existing zoom and focus controls provide a readable local view while the surrounding architecture stays on the canvas. |

## Verify

Run from the repository root. The generator uses the existing Apache Jena adapter and requires the path to its bin directory.

```sh
NARYS_JENA_BIN=/path/to/jena/bin pnpm --filter @narys/app exec node --import tsx ../storybook/scripts/generate-taskboard.mts --check
pnpm --filter @narys/app exec node --import tsx ../storybook/scripts/verify-taskboard-source.mts
pnpm --filter @narys/storybook exec tsc -p taskboard/tsconfig.json
pnpm --filter @narys/storybook typecheck
pnpm --filter @narys/storybook exec vitest run --project golden-contract
pnpm --filter @narys/storybook build
```

The source smoke test exercises the actual route handlers and SQLite store. The projection tests compare the serialized snapshot digest before and after the inline journey, check deterministic output and exact continue endpoints, and exercise an explicit budget fallback. The earlier capture exercised four journeys and recorded seven states.

The verified fixture contains 1,013 records, 148 associations, and 417 source spans across six TypeScript and TSX files. The pinned SHACL and relationship-integrity checks passed. Both typechecks, all 12 contract tests, and the static Storybook build passed. Chromium completed all four journeys and restored the original overview on the same React Flow surface.
