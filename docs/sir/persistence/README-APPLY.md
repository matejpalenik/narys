# Apply the SIR persistence design

Extract the archive into the root of Narys. It adds `docs/sir/persistence/` only, and assumes the draft.3 SIR federation-equivalence package has already been installed at `docs/sir/executable/`.

```text
docs/sir/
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
