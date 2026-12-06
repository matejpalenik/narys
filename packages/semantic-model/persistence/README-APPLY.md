# Apply the SIR persistence design

The reference schema and verifier live in `packages/semantic-model/persistence/`. Run `pnpm --filter @narys/semantic-model test:persistence` from the repository root. The verifier loads the canonical fixture from the same package and runs against an isolated SQLite database.

```text
packages/semantic-model/
├── sir-record-catalogue.md
├── ontology-mapping.json
├── extension-contract.md
├── extension-registry.json
├── executable-contract.md
├── implementation-brief.md
├── federation-equivalence.md
├── executable/
└── persistence/
    ├── README.md
    ├── README-APPLY.md
    ├── schema.sql
    ├── verify-persistence.ts
    ├── package.json
    └── test-results.txt
```

Review `README.md` first. The SQL prototype is **not** to be applied to an existing application database. The test creates a stub workspace table in an isolated in-memory database. On approval, use the specification to guide a Drizzle implementation through the normal migration journal. No ontology, executable SIR, or application source file is replaced. Do not implement the projection, agent or revision matcher as part of this design step.
